/** Runs one request through the real guard, pipes, controller and error filter. */
import { AuthController, AuthGuard } from "../../../api/dist/src/auth.js";
import { AppointmentsController } from "../../../api/dist/src/appointments.js";
import { BillingController } from "../../../api/dist/src/billing.js";
import { BusinessController } from "../../../api/dist/src/business.js";
import { PublicController } from "../../../api/dist/src/public.js";
import { PlatformController } from "../../../api/dist/src/platform.js";
import { Errors } from "../../../api/dist/src/common.js";
import { params, prefixes, Reflector, routes, statuses, type Param } from "./nest";

const COOKIE = "sw_session";
const table = [AuthController, AppointmentsController, BillingController, BusinessController, PublicController, PlatformController]
  .flatMap((type: any) => {
    const controller = new type();
    return Object.getOwnPropertyNames(type.prototype).flatMap((name) => {
      const handler = type.prototype[name];
      const route = routes.get(handler);
      if (!route) return [];
      const parts = `${prefixes.get(type)}/${route.path}`.split("/").filter(Boolean);
      return [{ ...route, parts, type, handler, controller, params: params.get(type)?.get(name) ?? [] }];
    });
  })
  // A fixed segment wins over a parameter.
  .sort((a, b) => a.parts.filter((p) => p.startsWith(":")).length - b.parts.filter((p) => p.startsWith(":")).length);

const guard = new (AuthGuard as any)(new Reflector());
const errors = new (Errors as any)();

export interface Request { method: string; path: string; headers: Record<string, string>; body?: string; token: string | null }
export interface Response { status: number; body: unknown; token: string | null }

export async function handle(request: Request): Promise<Response> {
  const url = new URL(request.path, "http://demo");
  const parts = url.pathname.split("/").filter(Boolean).slice(1); // drop "api"
  const found = table.find((r) => r.method === request.method && r.parts.length === parts.length &&
    r.parts.every((p, i) => p.startsWith(":") || p === parts[i]));
  let token = request.token;
  if (!found) return { status: 404, body: { message: "Not found." }, token };

  const req: any = {
    method: request.method, path: url.pathname, headers: request.headers, cookies: token ? { [COOKIE]: token } : {},
    params: Object.fromEntries(found.parts.flatMap((p, i) => (p.startsWith(":") ? [[p.slice(1), decodeURIComponent(parts[i]!)]] : []))),
    query: Object.fromEntries(url.searchParams),
  };
  const res = {
    cookie: (_: string, value: string) => { token = value; },
    clearCookie: () => { token = null; },
  };
  const context = { getHandler: () => found.handler, getClass: () => found.type, switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }) };
  try {
    req.body = request.body === undefined ? undefined : JSON.parse(request.body);
    await guard.canActivate(context);
    const args = found.params.map((p: Param) => {
      const value = p.kind === "custom" ? p.factory!(undefined, context)
        : p.kind === "req" ? req : p.kind === "res" ? res : p.kind === "param" ? req.params[p.name!] : req[p.kind];
      return p.pipe ? p.pipe.transform(value) : value;
    });
    const body = await found.handler.apply(found.controller, args);
    const status = statuses.get(found.handler) ?? (request.method === "POST" ? 201 : 200);
    return { status, body: status === 204 ? undefined : body, token };
  } catch (error) {
    let status = 500;
    let body: unknown;
    const response = { status(code: number) { status = code; return response; }, json(value: unknown) { body = value; return response; } };
    errors.catch(error, { switchToHttp: () => ({ getRequest: () => req, getResponse: () => response }) });
    return { status, body, token };
  }
}
