/**
 * The slice of the NestJS decorators the controllers use. They only record what they are told;
 * router.ts reads the records and calls the controllers.
 */
export interface Param { kind: "body" | "query" | "param" | "req" | "res" | "custom"; name?: string; pipe?: { transform(value: unknown): unknown }; factory?: (data: unknown, context: any) => unknown }
export interface Route { method: string; path: string }

export const routes = new WeakMap<object, Route>();
export const prefixes = new WeakMap<object, string>();
export const statuses = new WeakMap<object, number>();
export const params = new WeakMap<object, Map<string, Param[]>>();
const metadata = new WeakMap<object, Map<string, unknown>>();

export const SetMetadata = (key: string, value: unknown) => (target: any, _name?: string, descriptor?: PropertyDescriptor) => {
  const holder = descriptor?.value ?? target;
  metadata.set(holder, (metadata.get(holder) ?? new Map()).set(key, value));
};
export class Reflector {
  getAllAndOverride<T>(key: string, targets: object[]) {
    return targets.map((t) => metadata.get(t)?.get(key)).find((value) => value !== undefined) as T;
  }
}

export const Controller = (prefix = "") => (target: object) => { prefixes.set(target, prefix); };
const route = (method: string) => (path = "") => (_: unknown, __: string, descriptor: PropertyDescriptor) => { routes.set(descriptor.value, { method, path }); };
export const Get = route("GET"), Post = route("POST"), Put = route("PUT"), Patch = route("PATCH"), Delete = route("DELETE");
export const HttpCode = (status: number) => (_: unknown, __: string, descriptor: PropertyDescriptor) => { statuses.set(descriptor.value, status); };

const param = (value: Param) => (target: any, name: string, index: number) => {
  const byMethod = params.get(target.constructor) ?? new Map<string, Param[]>();
  const list = byMethod.get(name) ?? [];
  list[index] = value;
  params.set(target.constructor, byMethod.set(name, list));
};
export const Body = (pipe?: Param["pipe"]) => param({ kind: "body", pipe });
export const Query = (pipe?: Param["pipe"]) => param({ kind: "query", pipe });
export const Param = (name: string) => param({ kind: "param", name });
export const Req = () => param({ kind: "req" });
export const Res = (_options?: unknown) => param({ kind: "res" });
export const createParamDecorator = (factory: Param["factory"]) => () => param({ kind: "custom", factory });

export const applyDecorators = (...decorators: any[]) => (...args: any[]) => decorators.forEach((d) => d(...args));
const none = () => () => {};
export const Injectable = none, Catch = none, Sse = none;
// Documentation and rate limits have no meaning inside one visitor's browser.
export const ApiBody = none, Throttle = none, SkipThrottle = none;

export class Logger {
  constructor(private readonly context = "") {}
  log(message: unknown) { console.log(this.context, message); }
  warn(message: unknown) { console.warn(this.context, message); }
  error(message: unknown) { console.error(this.context, message); }
}

export class HttpException extends Error {
  constructor(private readonly response: string | { message: string }, private readonly status: number) {
    super(typeof response === "string" ? response : response.message);
  }
  getStatus() { return this.status; }
  getResponse() { return this.response; }
}
const failure = (status: number, fallback: string) => class extends HttpException {
  constructor(message = fallback) { super({ message }, status); }
};
export const BadRequestException = failure(400, "Bad Request"), UnauthorizedException = failure(401, "Unauthorized"),
  ForbiddenException = failure(403, "Forbidden"), NotFoundException = failure(404, "Not Found"),
  ConflictException = failure(409, "Conflict"), ServiceUnavailableException = failure(503, "Service Unavailable");
