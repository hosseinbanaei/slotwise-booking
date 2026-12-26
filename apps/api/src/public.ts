import { Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";
import { config, demoMode } from "./config.js";
import { inTenant, sys } from "./db.js";
import { createLink, Documented, hashToken, Public, queueMail, Valid } from "./common.js";
import { APPOINTMENT_SELECT, availability, book, findAppointment, reschedule, setStatus, subscriptionOf, view } from "./booking.js";
import { Day, Email, Move, Name, Notes, Phone, SlotsQuery, Time, Uuid } from "./schemas.js";
import { isOperational, PLANS } from "./plans.js";
import { rate } from "./rate.js";

const Booking = z.object({ serviceId: Uuid, locationId: Uuid, staffId: Uuid.nullable().default(null), date: Day, time: Time,
  name: Name, email: Email, phone: Phone, notes: Notes, idempotencyKey: Uuid });
const Range = z.object({ from: Day, days: z.coerce.number().int().min(1).max(31).default(7) });

async function businessBySlug(slug: string) {
  const [tenant] = await sys("SELECT * FROM tenants WHERE slug = $1 AND NOT suspended AND (NOT is_demo OR $2)", [slug, demoMode]);
  if (!tenant) throw new NotFoundException("This booking page does not exist.");
  return tenant;
}

/** The secret link is the credential: it opens exactly one appointment. */
async function byToken(token: string) {
  const [row] = await sys(
    "SELECT a.id, a.tenant_id FROM appointments a JOIN tenants t ON t.id = a.tenant_id WHERE a.manage_token = $1 AND NOT t.suspended", [token]);
  if (!row) throw new NotFoundException("This link does not match an appointment.");
  return row as { id: string; tenant_id: string };
}

async function managed(token: string) {
  const { id, tenant_id } = await byToken(token);
  return inTenant(tenant_id, async (q) => {
    const row = await findAppointment(q, id);
    const [t] = await q("SELECT name, slug, accent, currency, cancel_cutoff_min FROM tenants WHERE id = $1", [tenant_id]);
    const upcoming = ["pending", "confirmed"].includes(row.status);
    return {
      appointment: view(row),
      business: { name: t.name, slug: t.slug, accent: t.accent, currency: t.currency },
      canChange: upcoming && row.starts_at.getTime() - Date.now() >= t.cancel_cutoff_min * 60_000,
      cutoffMin: t.cancel_cutoff_min,
    };
  });
}

async function assertCanChange(token: string) {
  const current = await managed(token);
  if (!current.canChange) throw new ForbiddenException("It is too late to change this online. Contact the business.");
}

@Public()
@Controller()
export class PublicController {
  @Get("plans")
  plans() {
    return Object.entries(PLANS).map(([id, plan]) => ({ id, ...plan }));
  }

  @Get("public/:slug")
  async business(@Param("slug") slug: string) {
    const t = await businessBySlug(slug);
    return inTenant(t.id, async (q) => {
      const sub = await subscriptionOf(q, t.id);
      return {
        name: t.name, slug: t.slug, category: t.category, description: t.description, currency: t.currency, isDemo: t.is_demo,
        accent: t.accent, maxAdvanceDays: t.max_advance_days, cancelCutoffMin: t.cancel_cutoff_min,
        accepting: isOperational(sub.status),
        locations: await q("SELECT id, name, address, phone, timezone FROM locations WHERE active ORDER BY name"),
        services: await q(`SELECT s.id, s.name, s.description, s.duration_min AS "durationMin", s.price_cents AS "priceCents", s.color,
            coalesce(array_agg(st.id) FILTER (WHERE st.id IS NOT NULL), '{}') AS "staffIds"
          FROM services s LEFT JOIN staff_services ss ON ss.service_id = s.id LEFT JOIN staff st ON st.id = ss.staff_id AND st.active
          WHERE s.active GROUP BY s.id ORDER BY s.price_cents, s.name`),
        staff: await q(`SELECT s.id, s.name, s.title, s.color, coalesce(array_agg(DISTINCT sc.location_id) FILTER (WHERE sc.location_id IS NOT NULL), '{}') AS "locationIds"
          FROM staff s LEFT JOIN schedules sc ON sc.staff_id = s.id WHERE s.active GROUP BY s.id ORDER BY s.name`),
      };
    });
  }

  @Get("public/:slug/slots")
  async slots(@Param("slug") slug: string, @Query(new Valid(SlotsQuery)) s: z.infer<typeof SlotsQuery>) {
    const t = await businessBySlug(slug);
    return inTenant(t.id, (q) => availability(q, t.id, { ...s, staffId: s.staffId ?? null, online: true }));
  }

  @Throttle(rate(10)) @Post("public/:slug/bookings") @Documented(Booking)
  async create(@Param("slug") slug: string, @Body(new Valid(Booking)) body: z.infer<typeof Booking>) {
    const t = await businessBySlug(slug);
    return inTenant(t.id, async (q) => {
      const { name, email, phone, ...rest } = body;
      const id = await book(q, t.id, { ...rest, customer: { name, email, phone }, source: "online" }, "Online booking");
      const row = await findAppointment(q, id);
      return { token: row.manage_token, status: row.status };
    });
  }

  /** Emails a sign-in link to a returning customer. */
  @Throttle(rate(5)) @Post("public/:slug/portal") @HttpCode(202)
  async requestPortal(@Param("slug") slug: string, @Body(new Valid(z.object({ email: Email }))) body: { email: string }) {
    const t = await businessBySlug(slug);
    const [customer] = await sys("SELECT id FROM customers WHERE tenant_id = $1 AND email = $2", [t.id, body.email]);
    let demoLink: string | undefined;
    if (customer) {
      const link = `/portal/${await createLink("portal", { tenantId: t.id, customerId: customer.id }, 60)}`;
      // Demo businesses send no email, so the link is shown instead. Their data is public by design.
      if (t.is_demo) demoLink = link;
      else await queueMail(sys, t.id, body.email, `Your appointments at ${t.name}`, `${config.APP_URL}${link}\nThe link expires in one hour.`);
    }
    return { message: "If we know that email, a link to your appointments is on its way.", demoLink };
  }

  @Get("portal/:token")
  async portal(@Param("token") token: string) {
    const [link] = await sys(`SELECT o.tenant_id, o.customer_id FROM one_time_tokens o JOIN tenants t ON t.id = o.tenant_id
      WHERE o.token_hash = $1 AND o.kind = 'portal' AND o.expires_at > now() AND NOT t.suspended`, [hashToken(token)]);
    if (!link) throw new NotFoundException("This link has expired. Ask for a new one.");
    return inTenant(link.tenant_id, async (q) => {
      const [t] = await q("SELECT name, slug, accent, currency FROM tenants WHERE id = $1", [link.tenant_id]);
      const [customer] = await q("SELECT name, email FROM customers WHERE id = $1", [link.customer_id]);
      const rows = await q(`${APPOINTMENT_SELECT} WHERE a.customer_id = $1 ORDER BY a.starts_at DESC LIMIT 100`, [link.customer_id]);
      return { business: t, customer, appointments: rows.map((r) => ({ ...view(r), notes: "", token: r.manage_token })) };
    });
  }

  @Get("manage/:token")
  async show(@Param("token") token: string) {
    const result = await managed(token);
    // Notes belong to the business. Contact details are left out because a booking made with someone
    // else's email is filed under their record, and its link must not reveal it.
    const { customer: _customer, notes: _notes, ...appointment } = result.appointment;
    return { ...result, appointment };
  }

  @Get("manage/:token/slots")
  async manageSlots(@Param("token") token: string, @Query(new Valid(Range)) range: z.infer<typeof Range>) {
    const { id, tenant_id } = await byToken(token);
    return inTenant(tenant_id, async (q) => {
      const row = await findAppointment(q, id);
      return availability(q, tenant_id, { serviceId: row.service_id, locationId: row.location_id, staffId: row.staff_id, ...range, excludeAppointment: id, online: true });
    });
  }

  @Throttle(rate(10)) @Post("manage/:token/cancel") @HttpCode(204)
  async cancel(@Param("token") token: string) {
    await assertCanChange(token);
    const { id, tenant_id } = await byToken(token);
    await inTenant(tenant_id, (q) => setStatus(q, tenant_id, id, "cancelled", "Customer"));
  }

  @Throttle(rate(10)) @Post("manage/:token/reschedule") @HttpCode(204)
  async move(@Param("token") token: string, @Body(new Valid(Move.omit({ staffId: true }))) body: { date: string; time: string }) {
    await assertCanChange(token);
    const { id, tenant_id } = await byToken(token);
    await inTenant(tenant_id, (q) => reschedule(q, tenant_id, id, body, "Customer", true));
  }
}
