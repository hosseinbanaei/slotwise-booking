import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { config } from "./config.js";
import type { Query } from "./db.js";
import { audit, newToken, queueMail } from "./common.js";
import { effectiveStatus, isOperational, PLANS } from "./plans.js";
import { openSlots, toLocal, toTime, type Range } from "./slots.js";

const DAY = 86_400_000;
export type AppointmentStatus = "pending" | "confirmed" | "completed" | "no_show" | "cancelled";
const TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["completed", "no_show", "cancelled"],
  completed: ["no_show"],
  no_show: ["completed"],
  cancelled: [],
};

export async function subscriptionOf(q: Query, tenantId: string) {
  const [row] = await q("SELECT plan, status, trial_ends_at, period_end, cancel_at_period_end FROM subscriptions WHERE tenant_id = $1", [tenantId]);
  return { ...row, plan: row.plan as keyof typeof PLANS, status: effectiveStatus(row.status, row.trial_ends_at), limits: PLANS[row.plan as keyof typeof PLANS] };
}

/** Serialises changes that are checked against a per-tenant plan limit. */
export const lockTenant = (q: Query, tenantId: string) => q("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [tenantId]);

async function loadRules(q: Query, tenantId: string, serviceId: string, locationId: string) {
  const [tenant] = await q("SELECT * FROM tenants WHERE id = $1", [tenantId]);
  const [service] = await q("SELECT * FROM services WHERE id = $1 AND active", [serviceId]);
  const [location] = await q("SELECT * FROM locations WHERE id = $1 AND active", [locationId]);
  if (!service || !location) throw new NotFoundException("That service or location is not available.");
  return { tenant, service, location };
}

const candidates = (q: Query, serviceId: string, staffId: string | null, lock = false) =>
  q(`SELECT s.id FROM staff s JOIN staff_services ss ON ss.staff_id = s.id
      WHERE ss.service_id = $1 AND s.active AND ($2::uuid IS NULL OR s.id = $2) ORDER BY s.id${lock ? " FOR UPDATE OF s" : ""}`,
    [serviceId, staffId]);

export interface AvailabilityInput {
  serviceId: string;
  locationId: string;
  staffId: string | null;
  from: string;
  days: number;
  /** Ignored when checking the slot an appointment already occupies. */
  excludeAppointment?: string;
  /** Online booking applies the notice period and booking horizon; the front desk does not. */
  online: boolean;
}

/** Open start times per date, each with the staff who can take it. */
export async function availability(q: Query, tenantId: string, input: AvailabilityInput, now = Date.now()) {
  const { tenant, service, location } = await loadRules(q, tenantId, input.serviceId, input.locationId);
  const staff = await candidates(q, service.id, input.staffId);
  const ids = staff.map((s) => s.id);
  const first = Temporal.PlainDate.from(input.from);
  const dates = Array.from({ length: input.days }, (_, i) => first.add({ days: i }));
  const spanStart = new Date(Date.parse(`${input.from}T00:00:00Z`) - 2 * DAY);
  const spanEnd = new Date(spanStart.getTime() + (input.days + 4) * DAY);
  const schedules = await q("SELECT staff_id, weekday, start_min, end_min FROM schedules WHERE staff_id = ANY($1) AND location_id = $2", [ids, location.id]);
  const busy = await q(
    `SELECT staff_id, block_start AS s, block_end AS e FROM appointments
       WHERE staff_id = ANY($1) AND status <> 'cancelled' AND block_end > $2 AND block_start < $3 AND id IS DISTINCT FROM $4
     UNION ALL SELECT staff_id, starts_at, ends_at FROM time_off WHERE staff_id = ANY($1) AND ends_at > $2 AND starts_at < $3`,
    [ids, spanStart, spanEnd, input.excludeAppointment ?? null],
  );
  const busyBy = new Map<string, Range[]>(ids.map((id) => [id, []]));
  for (const b of busy) busyBy.get(b.staff_id)!.push({ start: b.s.getTime(), end: b.e.getTime() });

  const result: Record<string, { time: string; staffIds: string[] }[]> = {};
  for (const date of dates) {
    const times = new Map<string, string[]>();
    for (const staffId of ids) {
      const slots = openSlots({
        date: date.toString(), timezone: location.timezone,
        windows: schedules.filter((s) => s.staff_id === staffId && s.weekday === date.dayOfWeek).map((s) => ({ startMin: s.start_min, endMin: s.end_min })),
        busy: busyBy.get(staffId)!,
        durationMin: service.duration_min, bufferBeforeMin: service.buffer_before_min, bufferAfterMin: service.buffer_after_min,
        stepMin: tenant.slot_step_min,
        earliest: now + (input.online ? tenant.min_notice_min * 60_000 : 0),
        latest: now + (input.online ? tenant.max_advance_days : 366) * DAY,
      });
      for (const slot of slots) times.set(slot.time, [...(times.get(slot.time) ?? []), staffId]);
    }
    result[date.toString()] = [...times].sort(([a], [b]) => a.localeCompare(b)).map(([time, staffIds]) => ({ time, staffIds }));
  }
  return result;
}

export const APPOINTMENT_SELECT = `
  SELECT a.id, a.status, a.starts_at, a.ends_at, a.block_start, a.block_end, a.price_cents, a.notes, a.source, a.manage_token,
         a.service_id, sv.name AS service_name, sv.color AS service_color,
         a.staff_id, st.name AS staff_name, st.color AS staff_color,
         a.location_id, l.name AS location_name, l.timezone, l.address AS location_address,
         a.customer_id, c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone
    FROM appointments a
    JOIN services sv ON sv.id = a.service_id JOIN staff st ON st.id = a.staff_id
    JOIN locations l ON l.id = a.location_id JOIN customers c ON c.id = a.customer_id`;

export function view(row: any) {
  const start = toLocal(row.starts_at, row.timezone);
  const minutes = Math.round((row.ends_at - row.starts_at) / 60_000);
  return {
    id: row.id, status: row.status as AppointmentStatus, source: row.source,
    startsAt: row.starts_at, endsAt: row.ends_at, timezone: row.timezone,
    date: start.date, time: toTime(start.min), startMin: start.min, durationMin: minutes,
    bufferBeforeMin: Math.round((row.starts_at - row.block_start) / 60_000),
    bufferAfterMin: Math.round((row.block_end - row.ends_at) / 60_000),
    priceCents: row.price_cents, notes: row.notes,
    service: { id: row.service_id, name: row.service_name, color: row.service_color },
    staff: { id: row.staff_id, name: row.staff_name, color: row.staff_color },
    location: { id: row.location_id, name: row.location_name, address: row.location_address },
    customer: { id: row.customer_id, name: row.customer_name, email: row.customer_email, phone: row.customer_phone },
  };
}
export type AppointmentView = ReturnType<typeof view>;

export async function findAppointment(q: Query, id: string) {
  const [row] = await q(`${APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  if (!row) throw new NotFoundException("Appointment not found.");
  return row;
}

async function notify(q: Query, tenantId: string, id: string, what: "confirmed" | "requested" | "moved" | "cancelled") {
  const row = await findAppointment(q, id);
  if (!row.customer_email) return;
  const [{ name }] = await q("SELECT name FROM tenants WHERE id = $1", [tenantId]);
  const a = view(row);
  await queueMail(q, tenantId, row.customer_email, `Your appointment at ${name} is ${what}`,
    `${a.service.name} with ${a.staff.name}\n${a.date} at ${a.time} (${a.timezone})\n${a.location.name}\n\nView, move or cancel it: ${config.APP_URL}/manage/${row.manage_token}`);
}

export interface BookingInput {
  serviceId: string;
  locationId: string;
  staffId: string | null;
  date: string;
  time: string;
  notes: string;
  customer: { id: string } | { name: string; email: string | null; phone: string };
  source: "online" | "staff";
  idempotencyKey?: string;
}

const instantOf = (date: string, time: string, timezone: string) => {
  const zoned = Temporal.PlainDate.from(date).toPlainDateTime(Temporal.PlainTime.from(time)).toZonedDateTime(timezone);
  return zoned.epochMilliseconds;
};

/** Returns the new appointment's id. Must run inside one transaction. */
export async function book(q: Query, tenantId: string, input: BookingInput, actor: string): Promise<string> {
  const sub = await subscriptionOf(q, tenantId);
  if (!isOperational(sub.status)) throw new ForbiddenException("This business is not taking bookings right now.");
  if (sub.limits.monthlyBookings !== null) await lockTenant(q, tenantId);

  const { tenant, service, location } = await loadRules(q, tenantId, input.serviceId, input.locationId);
  // Locking the staff rows in id order makes bookings and time off for one person take turns.
  const staff = await candidates(q, service.id, input.staffId, true);
  if (!staff.length) throw new BadRequestException("Nobody offers this service.");

  if (input.idempotencyKey) {
    const [seen] = await q("SELECT a.id, c.email FROM appointments a JOIN customers c ON c.id = a.customer_id WHERE idempotency_key = $1", [input.idempotencyKey]);
    if (seen) {
      if ("email" in input.customer && seen.email === input.customer.email) return seen.id;
      throw new ConflictException("This booking request was already used.");
    }
  }
  if (sub.limits.monthlyBookings !== null) {
    const [{ count }] = await q("SELECT count(*)::int AS count FROM appointments WHERE created_at >= date_trunc('month', now()) AND status <> 'cancelled'");
    if (count >= sub.limits.monthlyBookings)
      throw new ForbiddenException(input.source === "online" ? "This business is not taking bookings right now." : `The ${sub.limits.name} plan allows ${sub.limits.monthlyBookings} bookings a month.`);
  }

  let staffIds: string[] = staff.map((s) => s.id);
  if (input.source === "online") {
    const open = await availability(q, tenantId, { serviceId: service.id, locationId: location.id, staffId: input.staffId, from: input.date, days: 1, online: true });
    staffIds = open[input.date]!.find((s) => s.time === input.time)?.staffIds ?? [];
    if (!staffIds.length) throw new ConflictException("That time is no longer available.");
  }

  const start = instantOf(input.date, input.time, location.timezone);
  const end = start + service.duration_min * 60_000;

  let customerId: string;
  let notes = input.notes;
  if ("id" in input.customer) {
    const [found] = await q("SELECT id FROM customers WHERE id = $1", [input.customer.id]);
    if (!found) throw new NotFoundException("Customer not found.");
    customerId = found.id;
  } else {
    const { name, email, phone } = input.customer;
    // An existing record is never overwritten by a booking: anyone can type anyone's email.
    const [existing] = email ? await q("SELECT id, name FROM customers WHERE email = $1", [email]) : [];
    if (existing) {
      customerId = existing.id;
      if (existing.name !== name) notes = `Booked as ${name}. ${notes}`.trim();
    } else {
      const [created] = await q(
        `INSERT INTO customers (tenant_id, name, email, phone) VALUES ($1, $2, $3, $4)
           ON CONFLICT (tenant_id, email) DO UPDATE SET email = excluded.email RETURNING id`,
        [tenantId, name, email, phone]);
      customerId = created.id;
    }
  }

  const status = input.source === "staff" || tenant.auto_confirm ? "confirmed" : "pending";
  for (const staffId of staffIds) {
    await q("SAVEPOINT slot");
    try {
      const [row] = await q(
        `INSERT INTO appointments (tenant_id, location_id, staff_id, service_id, customer_id, starts_at, ends_at, block_start, block_end,
           status, price_cents, notes, source, manage_token, idempotency_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [tenantId, location.id, staffId, service.id, customerId, new Date(start), new Date(end),
          new Date(start - service.buffer_before_min * 60_000), new Date(end + service.buffer_after_min * 60_000),
          status, service.price_cents, notes, input.source, newToken(), input.idempotencyKey ?? null]);
      await audit(q, tenantId, actor, "appointment.created", `${service.name} on ${input.date} at ${input.time}`);
      await notify(q, tenantId, row.id, status === "confirmed" ? "confirmed" : "requested");
      return row.id;
    } catch (error: any) {
      if (error.code !== "23P01") throw error;
      await q("ROLLBACK TO SAVEPOINT slot");
    }
  }
  throw new ConflictException("That time is no longer available.");
}

export interface MoveInput { date: string; time: string; staffId?: string }

export async function reschedule(q: Query, tenantId: string, id: string, input: MoveInput, actor: string, online: boolean) {
  const current = await findAppointment(q, id);
  if (!["pending", "confirmed"].includes(current.status)) throw new ConflictException("Only upcoming appointments can be moved.");
  const staffId = input.staffId ?? current.staff_id;
  const offers = await candidates(q, current.service_id, staffId, true);
  if (!offers.length) throw new BadRequestException("That person does not offer this service.");
  if (online) {
    const open = await availability(q, tenantId, { serviceId: current.service_id, locationId: current.location_id, staffId,
      from: input.date, days: 1, excludeAppointment: id, online: true });
    if (!open[input.date]!.some((s) => s.time === input.time)) throw new ConflictException("That time is no longer available.");
  }
  // The visit keeps the length and buffers it was booked with.
  const delta = instantOf(input.date, input.time, current.timezone) - current.starts_at.getTime();
  const shift = (d: Date) => new Date(d.getTime() + delta);
  await q("UPDATE appointments SET staff_id = $2, starts_at = $3, ends_at = $4, block_start = $5, block_end = $6 WHERE id = $1",
    [id, staffId, shift(current.starts_at), shift(current.ends_at), shift(current.block_start), shift(current.block_end)]);
  await audit(q, tenantId, actor, "appointment.moved", `${current.service_name} to ${input.date} at ${input.time}`);
  await notify(q, tenantId, id, "moved");
}

export async function setStatus(q: Query, tenantId: string, id: string, status: AppointmentStatus, actor: string) {
  const [row] = await q("SELECT status FROM appointments WHERE id = $1 FOR UPDATE", [id]);
  if (!row) throw new NotFoundException("Appointment not found.");
  if (!TRANSITIONS[row.status as AppointmentStatus].includes(status))
    throw new ConflictException(`A ${row.status.replace("_", "-")} appointment cannot become ${status.replace("_", "-")}.`);
  await q("UPDATE appointments SET status = $2 WHERE id = $1", [id, status]);
  await audit(q, tenantId, actor, `appointment.${status}`);
  if (status === "cancelled" || status === "confirmed") await notify(q, tenantId, id, status);
}
