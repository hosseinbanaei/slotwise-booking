import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { z } from "zod";
import { config } from "./config.js";
import { inTenant, sys, sysTransaction, type Query as Db } from "./db.js";
import { audit, createLink, Current, Documented, forbidDemo, Managers, queueMail, Roles, Valid, type TenantAuth } from "./common.js";
import { APPOINTMENT_SELECT, lockTenant, subscriptionOf, view } from "./booking.js";
import { Color, Day, Email, Name, Notes, Phone, Time, Uuid } from "./schemas.js";
import { Timezone } from "./auth.js";
import { toInstant } from "./slots.js";

const Settings = z.object({
  name: Name, description: z.string().trim().max(500), accent: Color, currency: z.string().regex(/^[A-Z]{3}$/),
  slotStepMin: z.union([5, 10, 15, 20, 30, 60].map((n) => z.literal(n))),
  minNoticeMin: z.number().int().min(0).max(20160), maxAdvanceDays: z.number().int().min(1).max(365),
  cancelCutoffMin: z.number().int().min(0).max(20160), autoConfirm: z.boolean(),
}).partial();
const Location = z.object({ name: Name, address: z.string().trim().max(200).default(""), phone: Phone, timezone: Timezone, active: z.boolean().default(true) });
const Service = z.object({
  name: Name, description: z.string().trim().max(300).default(""), durationMin: z.number().int().min(5).max(720),
  bufferBeforeMin: z.number().int().min(0).max(240).default(0), bufferAfterMin: z.number().int().min(0).max(240).default(0),
  priceCents: z.number().int().min(0).max(10_000_000), color: Color.default("#2b4bf2"), active: z.boolean().default(true),
  staffIds: z.array(Uuid).max(100).optional(),
});
const Staff = z.object({ name: Name, title: z.string().trim().max(80).default(""), color: Color.default("#2b4bf2"), active: z.boolean().default(true), serviceIds: z.array(Uuid).max(200).optional() });
const Schedules = z.object({ windows: z.array(z.object({ locationId: Uuid, weekday: z.number().int().min(1).max(7), start: Time, end: Time.or(z.literal("24:00")) })).max(60) });
const TimeOff = z.object({ staffId: Uuid, from: Day, to: Day, start: Time.default("00:00"), end: Time.or(z.literal("24:00")).default("24:00"), reason: z.string().trim().max(120).default("") });
const Invite = z.object({ name: Name, email: Email, role: z.enum(["admin", "staff"]), staffId: Uuid.optional() });
const Customer = z.object({ name: Name, email: Email.nullable().default(null), phone: Phone, notes: Notes });

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** UPDATE from validated keys only; the column names come from the schema, never from the request. */
async function patch(q: Db, table: "tenants" | "locations" | "services" | "staff" | "customers", id: string, values: Record<string, unknown>) {
  const entries = Object.entries(values).filter(([, v]) => v !== undefined);
  if (!entries.length) return;
  const set = entries.map(([k], i) => `${snake(k)} = $${i + 2}`).join(", ");
  const rows = await q(`UPDATE ${table} SET ${set} WHERE id = $1 RETURNING id`, [id, ...entries.map(([, v]) => v)]);
  if (!rows.length) throw new NotFoundException("Not found.");
}

async function assertRoom(q: Db, tenantId: string, what: "staff" | "locations") {
  await lockTenant(q, tenantId);
  const { limits } = await subscriptionOf(q, tenantId);
  const [{ count }] = await q(`SELECT count(*)::int AS count FROM ${what} WHERE active`);
  if (count >= limits[what]) throw new ForbiddenException(`The ${limits.name} plan includes ${limits[what]} active ${what === "staff" ? "team members" : "locations"}. Upgrade to add more.`);
}

async function assign(q: Db, tenantId: string, column: "staff_id" | "service_id", id: string, others: string[] | undefined) {
  if (!others) return;
  await q(`DELETE FROM staff_services WHERE ${column} = $1`, [id]);
  for (const other of new Set(others))
    await q("INSERT INTO staff_services (tenant_id, staff_id, service_id) VALUES ($1, $2, $3)",
      column === "staff_id" ? [tenantId, id, other] : [tenantId, other, id]);
}

@Roles("owner", "admin", "staff")
@Controller("app")
export class BusinessController {
  @Get("settings")
  settings(@Current() a: TenantAuth) {
    return inTenant(a.tenantId, async (q) => (await q(`SELECT name, slug, category, description, accent, currency, slot_step_min AS "slotStepMin",
      min_notice_min AS "minNoticeMin", max_advance_days AS "maxAdvanceDays", cancel_cutoff_min AS "cancelCutoffMin", auto_confirm AS "autoConfirm" FROM tenants`))[0]);
  }

  @Managers() @Patch("settings") @HttpCode(204) @Documented(Settings)
  updateSettings(@Current() a: TenantAuth, @Body(new Valid(Settings)) body: z.infer<typeof Settings>) {
    return inTenant(a.tenantId, async (q) => {
      if (body.accent) {
        const [current] = await q("SELECT accent FROM tenants");
        if (current.accent !== body.accent && !(await subscriptionOf(q, a.tenantId)).limits.branding)
          throw new ForbiddenException("Custom brand colour needs the Studio plan or higher.");
      }
      await patch(q, "tenants", a.tenantId, body);
      await audit(q, a.tenantId, a.name, "settings.updated", Object.keys(body).join(", "));
    });
  }

  @Get("locations")
  locations(@Current() a: TenantAuth) {
    return inTenant(a.tenantId, (q) => q("SELECT id, name, address, phone, timezone, active FROM locations ORDER BY name"));
  }

  @Managers() @Post("locations") @Documented(Location)
  addLocation(@Current() a: TenantAuth, @Body(new Valid(Location)) b: z.infer<typeof Location>) {
    return inTenant(a.tenantId, async (q) => {
      await assertRoom(q, a.tenantId, "locations");
      const [row] = await q("INSERT INTO locations (tenant_id, name, address, phone, timezone, active) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [a.tenantId, b.name, b.address, b.phone, b.timezone, b.active]);
      await audit(q, a.tenantId, a.name, "location.added", b.name);
      return row;
    });
  }

  @Managers() @Put("locations/:id") @HttpCode(204) @Documented(Location)
  editLocation(@Current() a: TenantAuth, @Param("id") id: string, @Body(new Valid(Location)) b: z.infer<typeof Location>) {
    return inTenant(a.tenantId, async (q) => {
      const [current] = await q("SELECT active FROM locations WHERE id = $1", [id]);
      if (b.active && current && !current.active) await assertRoom(q, a.tenantId, "locations");
      await patch(q, "locations", id, b);
      await audit(q, a.tenantId, a.name, "location.updated", b.name);
    });
  }

  @Get("services")
  services(@Current() a: TenantAuth) {
    return inTenant(a.tenantId, (q) => q(`SELECT s.id, s.name, s.description, s.duration_min AS "durationMin", s.buffer_before_min AS "bufferBeforeMin",
      s.buffer_after_min AS "bufferAfterMin", s.price_cents AS "priceCents", s.color, s.active,
      coalesce(array_agg(ss.staff_id) FILTER (WHERE ss.staff_id IS NOT NULL), '{}') AS "staffIds"
      FROM services s LEFT JOIN staff_services ss ON ss.service_id = s.id GROUP BY s.id ORDER BY s.active DESC, s.name`));
  }

  @Managers() @Post("services") @Documented(Service)
  addService(@Current() a: TenantAuth, @Body(new Valid(Service)) b: z.infer<typeof Service>) {
    return inTenant(a.tenantId, async (q) => {
      const [row] = await q(`INSERT INTO services (tenant_id, name, description, duration_min, buffer_before_min, buffer_after_min, price_cents, color, active)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [a.tenantId, b.name, b.description, b.durationMin, b.bufferBeforeMin, b.bufferAfterMin, b.priceCents, b.color, b.active]);
      await assign(q, a.tenantId, "service_id", row.id, b.staffIds);
      await audit(q, a.tenantId, a.name, "service.added", b.name);
      return row;
    });
  }

  @Managers() @Put("services/:id") @HttpCode(204) @Documented(Service)
  editService(@Current() a: TenantAuth, @Param("id") id: string, @Body(new Valid(Service)) b: z.infer<typeof Service>) {
    const { staffIds, ...fields } = b;
    return inTenant(a.tenantId, async (q) => {
      await patch(q, "services", id, fields);
      await assign(q, a.tenantId, "service_id", id, staffIds);
      await audit(q, a.tenantId, a.name, "service.updated", b.name);
    });
  }

  @Get("staff")
  staff(@Current() a: TenantAuth) {
    return inTenant(a.tenantId, async (q) => {
      const staff = await q(`SELECT s.id, s.name, s.title, s.color, s.active, coalesce(array_agg(ss.service_id) FILTER (WHERE ss.service_id IS NOT NULL), '{}') AS "serviceIds"
        FROM staff s LEFT JOIN staff_services ss ON ss.staff_id = s.id GROUP BY s.id ORDER BY s.active DESC, s.name`);
      const windows = await q(`SELECT staff_id, location_id AS "locationId", weekday, start_min, end_min FROM schedules ORDER BY weekday, start_min`);
      const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      return staff.map((s) => ({ ...s, schedules: windows.filter((w) => w.staff_id === s.id)
        .map((w) => ({ locationId: w.locationId, weekday: w.weekday, start: hhmm(w.start_min), end: hhmm(w.end_min) })) }));
    });
  }

  @Managers() @Post("staff") @Documented(Staff)
  addStaff(@Current() a: TenantAuth, @Body(new Valid(Staff)) b: z.infer<typeof Staff>) {
    return inTenant(a.tenantId, async (q) => {
      if (b.active) await assertRoom(q, a.tenantId, "staff");
      const [row] = await q("INSERT INTO staff (tenant_id, name, title, color, active) VALUES ($1,$2,$3,$4,$5) RETURNING id", [a.tenantId, b.name, b.title, b.color, b.active]);
      await assign(q, a.tenantId, "staff_id", row.id, b.serviceIds);
      await audit(q, a.tenantId, a.name, "staff.added", b.name);
      return row;
    });
  }

  @Managers() @Put("staff/:id") @HttpCode(204) @Documented(Staff)
  editStaff(@Current() a: TenantAuth, @Param("id") id: string, @Body(new Valid(Staff)) b: z.infer<typeof Staff>) {
    const { serviceIds, ...fields } = b;
    return inTenant(a.tenantId, async (q) => {
      const [current] = await q("SELECT active FROM staff WHERE id = $1", [id]);
      if (b.active && current && !current.active) await assertRoom(q, a.tenantId, "staff");
      await patch(q, "staff", id, fields);
      await assign(q, a.tenantId, "staff_id", id, serviceIds);
      await audit(q, a.tenantId, a.name, "staff.updated", b.name);
    });
  }

  @Managers() @Put("staff/:id/schedules") @HttpCode(204) @Documented(Schedules)
  setSchedules(@Current() a: TenantAuth, @Param("id") id: string, @Body(new Valid(Schedules)) b: z.infer<typeof Schedules>) {
    if (b.windows.some((w) => minutes(w.end) <= minutes(w.start))) throw new BadRequestException("Each day must end after it starts.");
    return inTenant(a.tenantId, async (q) => {
      const [staff] = await q("SELECT name FROM staff WHERE id = $1 FOR UPDATE", [id]);
      if (!staff) throw new NotFoundException("Team member not found.");
      await q("DELETE FROM schedules WHERE staff_id = $1", [id]);
      for (const w of b.windows)
        await q("INSERT INTO schedules (tenant_id, staff_id, location_id, weekday, start_min, end_min) VALUES ($1,$2,$3,$4,$5,$6)",
          [a.tenantId, id, w.locationId, w.weekday, minutes(w.start), minutes(w.end)]);
      await audit(q, a.tenantId, a.name, "hours.updated", staff.name);
    });
  }

  @Get("time-off")
  timeOff(@Current() a: TenantAuth) {
    return inTenant(a.tenantId, (q) => q(`SELECT t.id, t.staff_id AS "staffId", s.name AS "staffName", t.starts_at AS "startsAt", t.ends_at AS "endsAt", t.reason,
      (SELECT timezone FROM locations ORDER BY name LIMIT 1) AS timezone
      FROM time_off t JOIN staff s ON s.id = t.staff_id WHERE t.ends_at > now() AND ($1::uuid IS NULL OR t.staff_id = $1) ORDER BY t.starts_at`,
      [a.role === "staff" ? a.staffId : null]));
  }

  @Post("time-off") @Documented(TimeOff)
  addTimeOff(@Current() a: TenantAuth, @Body(new Valid(TimeOff)) b: z.infer<typeof TimeOff>) {
    if (a.role === "staff" && b.staffId !== a.staffId) throw new ForbiddenException("You can only add your own time off.");
    return inTenant(a.tenantId, async (q) => {
      const [staff] = await q("SELECT name FROM staff WHERE id = $1 FOR UPDATE", [b.staffId]);
      if (!staff) throw new NotFoundException("Team member not found.");
      const [{ timezone }] = await q(`SELECT coalesce(
        (SELECT l.timezone FROM schedules s JOIN locations l ON l.id = s.location_id WHERE s.staff_id = $1 LIMIT 1),
        (SELECT timezone FROM locations ORDER BY name LIMIT 1)) AS timezone`, [b.staffId]);
      const at = (date: string, time: string) => {
        const next = time === "24:00";
        const day = next ? Temporal.PlainDate.from(date).add({ days: 1 }).toString() : date;
        const instant = toInstant(day, next ? 0 : minutes(time), timezone);
        if (instant === null) throw new BadRequestException("That time does not exist because the clocks change.");
        return new Date(instant);
      };
      const start = at(b.from, b.start), end = at(b.to, b.end);
      if (end <= start) throw new BadRequestException("Time off must end after it starts.");
      const [clash] = await q("SELECT count(*)::int AS count FROM appointments WHERE staff_id = $1 AND status IN ('pending','confirmed') AND starts_at < $3 AND ends_at > $2", [b.staffId, start, end]);
      if (clash.count) throw new ConflictException(`Move or cancel ${clash.count} booked visit(s) in that period first.`);
      const [row] = await q("INSERT INTO time_off (tenant_id, staff_id, starts_at, ends_at, reason) VALUES ($1,$2,$3,$4,$5) RETURNING id", [a.tenantId, b.staffId, start, end, b.reason]);
      await audit(q, a.tenantId, a.name, "timeoff.added", `${staff.name}, ${b.from} to ${b.to}`);
      return row;
    });
  }

  @Delete("time-off/:id") @HttpCode(204)
  removeTimeOff(@Current() a: TenantAuth, @Param("id") id: string) {
    return inTenant(a.tenantId, async (q) => {
      const rows = await q("DELETE FROM time_off WHERE id = $1 AND ($2::uuid IS NULL OR staff_id = $2) RETURNING id", [id, a.role === "staff" ? a.staffId : null]);
      if (!rows.length) throw new NotFoundException("Time off not found.");
      await audit(q, a.tenantId, a.name, "timeoff.removed");
    });
  }

  @Get("customers")
  customers(@Current() a: TenantAuth, @Query(new Valid(z.object({ q: z.string().trim().max(80).default("") }))) f: { q: string }) {
    return inTenant(a.tenantId, (q) => q(
      `SELECT c.id, c.name, c.email, c.phone, count(x.id) FILTER (WHERE x.status <> 'cancelled')::int AS visits,
              coalesce(sum(x.price_cents) FILTER (WHERE x.status = 'completed'), 0)::int AS "spentCents",
              max(x.starts_at) FILTER (WHERE x.status <> 'cancelled' AND x.starts_at <= now()) AS "lastVisit",
              min(x.starts_at) FILTER (WHERE x.status IN ('pending','confirmed') AND x.starts_at > now()) AS "nextVisit"
         FROM customers c LEFT JOIN appointments x ON x.customer_id = c.id AND ($2::uuid IS NULL OR x.staff_id = $2)
        WHERE strpos(lower(c.name || ' ' || coalesce(c.email, '') || ' ' || c.phone), lower($1)) > 0
          AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM appointments y WHERE y.customer_id = c.id AND y.staff_id = $2))
        GROUP BY c.id ORDER BY c.name LIMIT 500`,
      [f.q, a.role === "staff" ? (a.staffId ?? "00000000-0000-0000-0000-000000000000") : null]));
  }

  @Get("customers/:id")
  customer(@Current() a: TenantAuth, @Param("id") id: string) {
    const own = a.role === "staff" ? (a.staffId ?? "00000000-0000-0000-0000-000000000000") : null;
    return inTenant(a.tenantId, async (q) => {
      const rows = await q(`${APPOINTMENT_SELECT} WHERE a.customer_id = $1 AND ($2::uuid IS NULL OR a.staff_id = $2) ORDER BY a.starts_at DESC LIMIT 100`, [id, own]);
      const [customer] = await q("SELECT id, name, email, phone, notes FROM customers WHERE id = $1", [id]);
      if (!customer || (own && !rows.length)) throw new NotFoundException("Customer not found.");
      return { ...customer, appointments: rows.map(view) };
    });
  }

  @Managers() @Post("customers") @Documented(Customer)
  addCustomer(@Current() a: TenantAuth, @Body(new Valid(Customer)) b: z.infer<typeof Customer>) {
    return inTenant(a.tenantId, async (q) => (await q("INSERT INTO customers (tenant_id, name, email, phone, notes) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [a.tenantId, b.name, b.email, b.phone, b.notes]))[0]);
  }

  @Managers() @Put("customers/:id") @HttpCode(204) @Documented(Customer)
  editCustomer(@Current() a: TenantAuth, @Param("id") id: string, @Body(new Valid(Customer)) b: z.infer<typeof Customer>) {
    return inTenant(a.tenantId, async (q) => {
      await patch(q, "customers", id, b);
      await audit(q, a.tenantId, a.name, "customer.updated", b.name);
    });
  }

  @Get("overview")
  overview(@Current() a: TenantAuth) {
    const own = a.role === "staff" ? (a.staffId ?? "00000000-0000-0000-0000-000000000000") : null;
    return inTenant(a.tenantId, async (q) => {
      const sub = await subscriptionOf(q, a.tenantId);
      const local = "(a.starts_at AT TIME ZONE l.timezone)::date";
      const base = "FROM appointments a JOIN locations l ON l.id = a.location_id";
      const today = "(now() AT TIME ZONE l.timezone)::date";
      const [totals] = await q(`SELECT
          count(*) FILTER (WHERE ${local} = ${today} AND a.status <> 'cancelled')::int AS "today",
          count(*) FILTER (WHERE a.status = 'pending' AND a.starts_at > now())::int AS "pending",
          count(*) FILTER (WHERE a.status IN ('pending','confirmed') AND a.starts_at > now())::int AS "upcoming",
          coalesce(sum(a.price_cents) FILTER (WHERE a.status = 'completed' AND ${local} > ${today} - 30), 0)::int AS "revenueCents",
          coalesce(sum(a.price_cents) FILTER (WHERE a.status = 'completed' AND ${local} > ${today} - 60 AND ${local} <= ${today} - 30), 0)::int AS "previousRevenueCents",
          count(*) FILTER (WHERE ${local} BETWEEN ${today} - 29 AND ${today})::int AS "recent",
          count(*) FILTER (WHERE a.status = 'cancelled' AND ${local} BETWEEN ${today} - 29 AND ${today})::int AS "cancelled",
          count(*) FILTER (WHERE a.status = 'no_show' AND ${local} BETWEEN ${today} - 29 AND ${today})::int AS "noShow"
        ${base} WHERE ($1::uuid IS NULL OR a.staff_id = $1)`, [own]);
      const next = await q(`${APPOINTMENT_SELECT} WHERE a.ends_at > now() AND a.status IN ('pending','confirmed') AND ($1::uuid IS NULL OR a.staff_id = $1) ORDER BY a.starts_at LIMIT 8`, [own]);
      const result = { ...totals, next: next.map(view), analytics: sub.limits.analytics, daily: [] as any[], services: [] as any[], team: [] as any[] };
      if (own) return { ...result, revenueCents: 0, previousRevenueCents: 0 };
      result.daily = await q(`SELECT to_char(d, 'YYYY-MM-DD') AS date, coalesce(sum(x.price_cents) FILTER (WHERE x.status = 'completed'), 0)::int AS "revenueCents",
          count(x.id) FILTER (WHERE x.status <> 'cancelled')::int AS bookings
        FROM generate_series(current_date - 29, current_date, interval '1 day') d
        LEFT JOIN (SELECT a.id, a.status, a.price_cents, ${local} AS day ${base}) x ON x.day = d::date GROUP BY d ORDER BY d`);
      if (!sub.limits.analytics) return result;
      result.services = await q(`SELECT s.name, s.color, count(*)::int AS bookings, coalesce(sum(a.price_cents) FILTER (WHERE a.status = 'completed'), 0)::int AS "revenueCents"
        FROM appointments a JOIN services s ON s.id = a.service_id WHERE a.status <> 'cancelled' AND a.starts_at > now() - interval '30 days' AND a.starts_at <= now()
        GROUP BY s.id ORDER BY bookings DESC LIMIT 5`);
      // Booked share of scheduled hours across the next seven days.
      result.team = await q(`SELECT s.name, s.color,
          coalesce((SELECT sum(extract(epoch FROM a.ends_at - a.starts_at)) / 60 FROM appointments a
             WHERE a.staff_id = s.id AND a.status <> 'cancelled' AND a.starts_at >= now() AND a.starts_at < now() + interval '7 days'), 0)::int AS "bookedMin",
          coalesce((SELECT sum(end_min - start_min) FROM schedules WHERE staff_id = s.id), 0)::int AS "scheduledMin"
        FROM staff s WHERE s.active ORDER BY s.name`);
      return result;
    });
  }

  @Managers() @Get("activity")
  activity(@Current() a: TenantAuth) {
    return inTenant(a.tenantId, (q) => q(`SELECT id, actor, action, detail, created_at AS "createdAt" FROM audit_log ORDER BY created_at DESC, id DESC LIMIT 200`));
  }

  @Roles("owner") @Get("team")
  team(@Current() a: TenantAuth) {
    return sys(`SELECT u.id, u.name, u.email, m.role, u.password_hash IS NULL AS pending, s.id AS "staffId"
      FROM memberships m JOIN users u ON u.id = m.user_id LEFT JOIN staff s ON s.user_id = u.id AND s.tenant_id = m.tenant_id
      WHERE m.tenant_id = $1 ORDER BY m.role, u.name`, [a.tenantId]);
  }

  @Roles("owner") @Post("team") @Documented(Invite)
  async invite(@Current() a: TenantAuth, @Body(new Valid(Invite)) b: z.infer<typeof Invite>) {
    forbidDemo(a);
    const userId = await sysTransaction(async (q) => {
      // Joining a second workspace with an existing account would need that person's consent flow.
      if ((await q("SELECT 1 FROM users WHERE email = $1", [b.email])).length) throw new ConflictException("That email already has a Slotwise account.");
      const [user] = await q("INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id", [b.email, b.name]);
      await q("INSERT INTO memberships VALUES ($1, $2, $3)", [a.tenantId, user.id, b.role]);
      if (b.staffId) {
        const linked = await q("UPDATE staff SET user_id = $1 WHERE id = $2 AND tenant_id = $3 AND user_id IS NULL RETURNING id", [user.id, b.staffId, a.tenantId]);
        if (!linked.length) throw new BadRequestException("That team member already has a login or does not exist.");
      }
      await audit(q, a.tenantId, a.name, "team.invited", `${b.name} as ${b.role}`);
      return user.id;
    });
    const link = `${config.APP_URL}/reset/${await createLink("invite", { userId, tenantId: a.tenantId }, 7 * 1440)}`;
    await queueMail(sys, a.tenantId, b.email, "You have been invited to Slotwise", `${a.name} invited you. Set your password: ${link}`);
    return { link };
  }

  @Roles("owner") @Delete("team/:userId") @HttpCode(204)
  async removeMember(@Current() a: TenantAuth, @Param("userId") userId: string) {
    forbidDemo(a);
    await sysTransaction(async (q) => {
      const rows = await q("DELETE FROM memberships WHERE tenant_id = $1 AND user_id = $2 AND role <> 'owner' RETURNING user_id", [a.tenantId, userId]);
      if (!rows.length) throw new NotFoundException("Member not found. The owner cannot be removed.");
      await q("UPDATE staff SET user_id = NULL WHERE tenant_id = $1 AND user_id = $2", [a.tenantId, userId]);
      await q("DELETE FROM sessions WHERE user_id = $1 AND tenant_id = $2", [userId, a.tenantId]);
      await q("DELETE FROM users u WHERE id = $1 AND NOT is_platform_admin AND NOT EXISTS (SELECT 1 FROM memberships WHERE user_id = u.id)", [userId]);
      await audit(q, a.tenantId, a.name, "team.removed");
    });
  }
}
