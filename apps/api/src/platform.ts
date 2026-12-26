import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post, ServiceUnavailableException, Sse, Logger } from "@nestjs/common";
import type { MessageEvent, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import type pg from "pg";
import { filter, interval, map, merge, Subject } from "rxjs";
import { z } from "zod";
import { sys, systemPool } from "./db.js";
import { audit, Current, forbidDemo, Platform, Public, Roles, Valid, type Auth, type TenantAuth } from "./common.js";
import { PLANS, type PlanId } from "./plans.js";

@Platform()
@Controller("platform")
export class PlatformController {
  @Get("tenants")
  async tenants(@Current() a: Auth) {
    const tenants = await sys(`SELECT t.id, t.name, t.slug, t.category, t.suspended, t.created_at AS "createdAt", s.plan, s.status,
        (SELECT count(*) FROM staff x WHERE x.tenant_id = t.id AND x.active)::int AS staff,
        (SELECT count(*) FROM appointments x WHERE x.tenant_id = t.id AND x.created_at > now() - interval '30 days')::int AS bookings
      FROM tenants t JOIN subscriptions s ON s.tenant_id = t.id WHERE NOT $1 OR t.is_demo ORDER BY t.created_at DESC LIMIT 500`, [a.isDemo]);
    const mrrCents = tenants.filter((t) => t.status === "active").reduce((sum, t) => sum + PLANS[t.plan as PlanId].priceCents, 0);
    return { readOnly: a.isDemo, mrrCents, tenants };
  }

  @Post("tenants/:id/suspend") @HttpCode(204)
  async suspend(@Current() a: Auth, @Param("id") id: string, @Body(new Valid(z.object({ suspended: z.boolean() }))) body: { suspended: boolean }) {
    forbidDemo(a);
    const rows = await sys("UPDATE tenants SET suspended = $2 WHERE id = $1 RETURNING id", [id, body.suspended]);
    if (!rows.length) throw new NotFoundException("Business not found.");
    await audit(sys, id, "Platform", body.suspended ? "workspace.suspended" : "workspace.restored");
  }
}

/** One LISTEN connection per process feeds every open calendar. */
@Roles("owner", "admin", "staff")
@Controller("app")
export class EventsController implements OnModuleInit, OnModuleDestroy {
  private readonly changes = new Subject<string>();
  private client?: pg.PoolClient;
  private closed = false;

  onModuleInit() { return this.listen(); }

  private async listen() {
    try {
      const client = await systemPool.connect();
      this.client = client;
      client.on("notification", (n) => this.changes.next(n.payload!));
      client.once("error", () => {
        client.release(true);
        this.client = undefined;
        if (!this.closed) setTimeout(() => void this.listen(), 2000);
      });
      await client.query("LISTEN appointments");
    } catch (error) {
      new Logger("Events").warn(`Live updates unavailable, retrying: ${error}`);
      if (!this.closed) setTimeout(() => void this.listen(), 2000);
    }
  }

  onModuleDestroy() {
    this.closed = true;
    this.changes.complete();
    this.client?.release(true);
  }

  @SkipThrottle() @Sse("events")
  events(@Current() a: TenantAuth) {
    return merge(
      this.changes.pipe(filter((id) => id === a.tenantId), map((): MessageEvent => ({ type: "appointments", data: "changed" }))),
      interval(25_000).pipe(map((): MessageEvent => ({ type: "ping", data: "" }))),
    );
  }
}

@Public()
@SkipThrottle()
@Controller("health")
export class HealthController {
  @Get("live")
  live() { return { status: "ok" }; }

  @Get("ready")
  async ready() {
    try {
      await sys("SELECT 1");
    } catch {
      throw new ServiceUnavailableException("Database unavailable.");
    }
    return { status: "ok" };
  }
}
