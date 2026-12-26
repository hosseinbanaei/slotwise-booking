import { randomBytes, createHash } from "node:crypto";
import { Catch, HttpException, Logger, BadRequestException, ForbiddenException, SetMetadata, createParamDecorator, applyDecorators } from "@nestjs/common";
import type { ArgumentsHost, ExceptionFilter, ExecutionContext, PipeTransform } from "@nestjs/common";
import { ApiBody } from "@nestjs/swagger";
import { z } from "zod";
import type { Query } from "./db.js";
import { sys } from "./db.js";

export type Role = "owner" | "admin" | "staff";
export interface Auth {
  userId: string;
  name: string;
  email: string;
  isDemo: boolean;
  isPlatformAdmin: boolean;
  tenantId: string | null;
  role: Role | null;
  staffId: string | null;
}
export interface TenantAuth extends Auth {
  tenantId: string;
  role: Role;
}

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export class Valid implements PipeTransform {
  constructor(private readonly schema: z.ZodType) {}
  transform(value: unknown) {
    const result = this.schema.safeParse(value ?? {});
    if (result.success) return result.data;
    throw new BadRequestException(result.error.issues.map((i) => `${i.path.join(".") || "request"}: ${i.message}`).join("; "));
  }
}
/** Documents the request body in OpenAPI from the same schema that validates it. */
export const Documented = (schema: z.ZodType) =>
  applyDecorators(ApiBody({ schema: z.toJSONSchema(schema, { io: "input", target: "openapi-3.0", unrepresentable: "any" }) as any }));

export const Public = () => SetMetadata("public", true);
export const Roles = (...roles: Role[]) => SetMetadata("roles", roles);
export const Managers = () => Roles("owner", "admin");
export const Platform = () => SetMetadata("platform", true);
export const Current = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().auth);

export function forbidDemo(auth: { isDemo: boolean }) {
  if (auth.isDemo) throw new ForbiddenException("This action is turned off for demo accounts.");
}

export const audit = (q: Query, tenantId: string, actor: string, action: string, detail = "") =>
  q("INSERT INTO audit_log (tenant_id, actor, action, detail) VALUES ($1, $2, $3, $4)", [tenantId, actor, action, detail]);

export const queueMail = (q: Query, tenantId: string | null, to: string, subject: string, body: string) =>
  q("INSERT INTO outbox (tenant_id, to_email, subject, body) VALUES ($1, $2, $3, $4)", [tenantId, to, subject, body]);

/** A link that works once, for invitations, password resets and customer sign-in. */
export async function createLink(kind: "invite" | "reset" | "portal", ids: { tenantId?: string; userId?: string; customerId?: string }, minutes: number) {
  const token = newToken();
  await sys("INSERT INTO one_time_tokens (token_hash, kind, tenant_id, user_id, customer_id, expires_at) VALUES ($1,$2,$3,$4,$5, now() + make_interval(mins => $6))",
    [hashToken(token), kind, ids.tenantId ?? null, ids.userId ?? null, ids.customerId ?? null, minutes]);
  return token;
}

const PG_ERRORS: Record<string, [number, string]> = {
  "23P01": [409, "That time is no longer available."],
  "23505": [409, "That already exists."],
  "23503": [409, "This item is linked to other records and cannot be changed that way."],
  "23514": [400, "A value is outside the allowed range."],
  "22P02": [400, "A value has the wrong format."],
  "22021": [400, "Text contains characters that cannot be stored."],
  "22008": [400, "A date is outside the allowed range."],
};

/** Paths can carry secret link tokens, which must not reach the logs. */
export const redact = (path: string) => path.replace(/\/(manage|portal|password)\/[^/]+/i, "/$1/:token");

@Catch()
export class Errors implements ExceptionFilter {
  private readonly logger = new Logger("Errors");
  catch(error: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const req = host.switchToHttp().getRequest();
    if (error instanceof HttpException) {
      const body = error.getResponse() as any;
      return res.status(error.getStatus()).json({ message: typeof body === "string" ? body : body.message });
    }
    const known = error?.constraint === "schedules_staff_id_weekday_int4range_excl" ? [409, "Working hours overlap each other."] as const : PG_ERRORS[error?.code];
    if (known) return res.status(known[0]).json({ message: known[1] });
    if (error?.type === "entity.parse.failed") return res.status(400).json({ message: "The request body is not valid JSON." });
    // Other body parser refusals (too large, unsupported encoding) carry their own client status.
    if (error?.expose && error.status >= 400 && error.status < 500) return res.status(error.status).json({ message: "The request could not be read." });
    this.logger.error({ requestId: req.id, path: redact(req.path), error: String(error?.stack ?? error) });
    res.status(500).json({ message: "Something went wrong on our side. Try again.", requestId: req.id });
  }
}
