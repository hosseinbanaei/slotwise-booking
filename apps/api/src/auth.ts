import { scrypt, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, Post, Req, Res, UnauthorizedException, ConflictException } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { z } from "zod";
import { config, demoMode } from "./config.js";
import { sys, sysTransaction } from "./db.js";
import { audit, createLink, Current, Documented, forbidDemo, hashToken, newToken, Public, queueMail, Valid, type Auth, type Role } from "./common.js";
import { TRIAL_DAYS, TRIAL_PLAN } from "./plans.js";
import { rate } from "./rate.js";

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}:${(await derive(password, salt, 64)).toString("base64")}`;
}
export async function verifyPassword(password: string, stored: string | null) {
  // Unknown accounts cost the same time as wrong passwords.
  const [salt, hash] = (stored ?? `${"A".repeat(22)}==:${"A".repeat(86)}==`).split(":");
  const expected = Buffer.from(hash!, "base64");
  const actual = await derive(password, Buffer.from(salt!, "base64"), expected.length);
  return timingSafeEqual(actual, expected) && stored !== null;
}

const COOKIE = "sw_session";
const SESSION_DAYS = 7;
const cookieOptions = () => ({ httpOnly: true, sameSite: "lax" as const, secure: config.APP_URL.startsWith("https:"), path: "/" });

async function startSession(res: Response, userId: string, tenantId: string | null) {
  const token = newToken();
  await sys("INSERT INTO sessions (token_hash, user_id, tenant_id, expires_at) VALUES ($1, $2, $3, now() + make_interval(days => $4))",
    [hashToken(token), userId, tenantId, SESSION_DAYS]);
  res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: SESSION_DAYS * 86_400_000 });
}
const firstTenant = async (userId: string) =>
  (await sys("SELECT m.tenant_id FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = $1 ORDER BY t.created_at, t.name LIMIT 1", [userId]))[0]?.tenant_id ?? null;

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request & { auth?: Auth }>();
    const meta = <T>(key: string) => this.reflector.getAllAndOverride<T>(key, [context.getHandler(), context.getClass()]);
    // A custom header cannot be sent cross-site without a CORS preflight, which this API never grants.
    if (!["GET", "HEAD"].includes(req.method) && req.headers["x-slotwise"] !== "1" && req.path !== "/api/billing/webhook")
      throw new ForbiddenException("Missing request header.");
    if (meta<boolean>("public")) return true;

    const token = req.cookies?.[COOKIE];
    if (!token) throw new UnauthorizedException("Sign in to continue.");
    const [row] = await sys(
      `SELECT u.id, u.name, u.email, u.is_demo, u.is_platform_admin, s.tenant_id, m.role, st.id AS staff_id, t.suspended
         FROM sessions s JOIN users u ON u.id = s.user_id
         LEFT JOIN memberships m ON m.user_id = u.id AND m.tenant_id = s.tenant_id
         LEFT JOIN staff st ON st.user_id = u.id AND st.tenant_id = s.tenant_id
         LEFT JOIN tenants t ON t.id = s.tenant_id
        WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [hashToken(token)],
    );
    if (!row || (row.is_demo && !demoMode)) throw new UnauthorizedException("Your session has ended. Sign in again.");
    req.auth = { userId: row.id, name: row.name, email: row.email, isDemo: row.is_demo, isPlatformAdmin: row.is_platform_admin,
      tenantId: row.role ? row.tenant_id : null, role: row.role, staffId: row.staff_id };

    if (meta<boolean>("platform")) {
      if (!row.is_platform_admin) throw new ForbiddenException("Platform administrators only.");
      return true;
    }
    const roles = meta<Role[] | undefined>("roles");
    if (roles) {
      if (!row.role || !roles.includes(row.role)) throw new ForbiddenException("Your role does not allow this.");
      if (row.suspended) throw new ForbiddenException("This workspace is suspended.");
    }
    return true;
  }
}

const Email = z.email().max(200).transform((v) => v.toLowerCase());
const Password = z.string().min(10, "use at least 10 characters").max(200);
export const Timezone = z.string().refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz) || tz === "UTC", "unknown time zone");
const Signup = z.object({
  businessName: z.string().trim().min(2).max(80),
  category: z.enum(["clinic", "salon", "wellness", "other"]),
  timezone: Timezone,
  name: z.string().trim().min(2).max(80),
  email: Email,
  password: Password,
});
const Login = z.object({ email: Email, password: z.string().max(200) });
const Forgot = z.object({ email: Email });
const Accept = z.object({ password: Password });
const Persona = z.object({ persona: z.enum(["owner", "admin", "staff", "platform"]) });

export const DEMO_PERSONAS = {
  owner: { email: "owner@demo.slotwise.test", label: "Business owner", detail: "Everything, including billing and team access." },
  admin: { email: "admin@demo.slotwise.test", label: "Administrator", detail: "Calendar, services, staff, customers and settings. No billing." },
  staff: { email: "staff@demo.slotwise.test", label: "Staff member", detail: "Only their own calendar, clients and time off." },
  platform: { email: "platform@demo.slotwise.test", label: "Platform admin", detail: "Read-only view across the demo businesses." },
} as const;

const slugify = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "business";

@Controller("auth")
export class AuthController {
  @Public() @Throttle(rate(10)) @Post("signup") @Documented(Signup)
  async signup(@Body(new Valid(Signup)) body: z.infer<typeof Signup>, @Res({ passthrough: true }) res: Response) {
    const passwordHash = await hashPassword(body.password);
    const ids = await sysTransaction(async (q) => {
      if ((await q("SELECT 1 FROM users WHERE email = $1", [body.email])).length)
        throw new ConflictException("An account with this email already exists. Sign in instead.");
      const base = slugify(body.businessName);
      const taken = (await q("SELECT 1 FROM tenants WHERE slug = $1", [base])).length || base.length < 3;
      const slug = taken ? `${base}-${randomBytes(3).toString("hex")}` : base;
      const [tenant] = await q("INSERT INTO tenants (slug, name, category) VALUES ($1, $2, $3) RETURNING id", [slug, body.businessName, body.category]);
      const [user] = await q("INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id", [body.email, body.name, passwordHash]);
      await q("INSERT INTO memberships VALUES ($1, $2, 'owner')", [tenant.id, user.id]);
      await q("INSERT INTO locations (tenant_id, name, timezone) VALUES ($1, 'Main location', $2)", [tenant.id, body.timezone]);
      await q("INSERT INTO subscriptions (tenant_id, plan, status, trial_ends_at) VALUES ($1, $2, 'trialing', now() + make_interval(days => $3))",
        [tenant.id, TRIAL_PLAN, TRIAL_DAYS]);
      await audit(q, tenant.id, body.name, "workspace.created", body.businessName);
      return { userId: user.id, tenantId: tenant.id, slug };
    });
    await startSession(res, ids.userId, ids.tenantId);
    return { slug: ids.slug };
  }

  @Public() @Throttle(rate(10)) @Post("login") @HttpCode(200) @Documented(Login)
  async login(@Body(new Valid(Login)) body: z.infer<typeof Login>, @Res({ passthrough: true }) res: Response) {
    const [user] = await sys("SELECT id, password_hash, is_platform_admin FROM users WHERE email = $1 AND NOT is_demo", [body.email]);
    if (!(await verifyPassword(body.password, user?.password_hash ?? null))) throw new UnauthorizedException("Email or password is incorrect.");
    await startSession(res, user.id, await firstTenant(user.id));
    return { platform: user.is_platform_admin };
  }

  @Public() @Post("logout") @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (req.cookies?.[COOKIE]) await sys("DELETE FROM sessions WHERE token_hash = $1", [hashToken(req.cookies[COOKIE])]);
    res.clearCookie(COOKIE, cookieOptions());
  }

  @Get("me")
  async me(@Current() auth: Auth) {
    const [tenant] = auth.tenantId
      ? await sys(`SELECT t.id, t.name, t.slug, t.currency, t.is_demo, t.accent, s.plan, s.status, s.trial_ends_at
                     FROM tenants t JOIN subscriptions s ON s.tenant_id = t.id WHERE t.id = $1`, [auth.tenantId])
      : [];
    const workspaces = await sys("SELECT t.id, t.name FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = $1 ORDER BY t.name", [auth.userId]);
    return { ...auth, tenant: tenant ?? null, workspaces };
  }

  @Post("switch") @HttpCode(204)
  async switch(@Current() auth: Auth, @Body(new Valid(z.object({ tenantId: z.uuid() }))) body: { tenantId: string }, @Req() req: Request) {
    if (!(await sys("SELECT 1 FROM memberships WHERE user_id = $1 AND tenant_id = $2", [auth.userId, body.tenantId])).length)
      throw new NotFoundException("Workspace not found.");
    await sys("UPDATE sessions SET tenant_id = $1 WHERE token_hash = $2", [body.tenantId, hashToken(req.cookies[COOKIE])]);
  }

  @Public() @Throttle(rate(5)) @Post("forgot") @HttpCode(202) @Documented(Forgot)
  async forgot(@Body(new Valid(Forgot)) body: z.infer<typeof Forgot>) {
    const [user] = await sys("SELECT id FROM users WHERE email = $1 AND NOT is_demo", [body.email]);
    if (user) {
      const token = await createLink("reset", { userId: user.id }, 60);
      await queueMail(sys, null, body.email, "Reset your Slotwise password", `Choose a new password: ${config.APP_URL}/reset/${token}\nThe link works once and expires in one hour.`);
    }
    // The answer is the same either way, so it does not reveal which emails have accounts.
    return { message: "If that email has an account, a reset link is on its way." };
  }

  /** Completes an invitation or a password reset. */
  @Public() @Throttle(rate(10)) @Post("password/:token") @HttpCode(200) @Documented(Accept)
  async setPassword(@Param("token") token: string, @Body(new Valid(Accept)) body: z.infer<typeof Accept>, @Res({ passthrough: true }) res: Response) {
    const passwordHash = await hashPassword(body.password);
    const link = await sysTransaction(async (q) => {
      const [row] = await q("DELETE FROM one_time_tokens WHERE token_hash = $1 AND kind IN ('invite','reset') AND expires_at > now() RETURNING user_id, tenant_id", [hashToken(token)]);
      if (!row) throw new BadRequestException("This link has expired or was already used.");
      await q("UPDATE users SET password_hash = $1 WHERE id = $2", [passwordHash, row.user_id]);
      await q("DELETE FROM sessions WHERE user_id = $1", [row.user_id]);
      return row;
    });
    await startSession(res, link.user_id, link.tenant_id ?? (await firstTenant(link.user_id)));
    return {};
  }

  @Post("password") @HttpCode(204)
  async changePassword(@Current() auth: Auth, @Req() req: Request,
    @Body(new Valid(z.object({ current: z.string().max(200), password: Password }))) body: { current: string; password: string }) {
    forbidDemo(auth);
    const [user] = await sys("SELECT password_hash FROM users WHERE id = $1", [auth.userId]);
    if (!(await verifyPassword(body.current, user.password_hash))) throw new BadRequestException("The current password is incorrect.");
    await sys("UPDATE users SET password_hash = $1 WHERE id = $2", [await hashPassword(body.password), auth.userId]);
    await sys("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2", [auth.userId, hashToken(req.cookies[COOKIE])]);
  }

  @Public() @Get("demo")
  personas() {
    return demoMode ? Object.entries(DEMO_PERSONAS).map(([id, { label, detail }]) => ({ id, label, detail })) : [];
  }

  @Public() @Throttle(rate(30)) @Post("demo") @HttpCode(200) @Documented(Persona)
  async demoLogin(@Body(new Valid(Persona)) body: z.infer<typeof Persona>, @Res({ passthrough: true }) res: Response) {
    if (!demoMode) throw new NotFoundException();
    // Only accounts flagged as demo can be entered without a password.
    const [user] = await sys("SELECT id FROM users WHERE email = $1 AND is_demo", [DEMO_PERSONAS[body.persona].email]);
    if (!user) throw new NotFoundException("Demo data has not been seeded.");
    await startSession(res, user.id, await firstTenant(user.id));
    return { platform: body.persona === "platform" };
  }
}
