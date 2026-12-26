import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { inTenant } from "./db.js";
import { Current, Documented, Roles, Valid, type TenantAuth } from "./common.js";
import { APPOINTMENT_SELECT, availability, book, findAppointment, reschedule, setStatus, view } from "./booking.js";
import { Day, Email, Move, Name, Notes, Phone, SlotsQuery, Time, Uuid } from "./schemas.js";

const List = z.object({
  from: Day.optional(), to: Day.optional(), staffId: Uuid.optional(), locationId: Uuid.optional(),
  status: z.enum(["pending", "confirmed", "completed", "no_show", "cancelled"]).optional(),
  q: z.string().trim().max(80).optional(), order: z.enum(["asc", "desc"]).default("asc"),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
});
const Create = z.object({
  serviceId: Uuid, locationId: Uuid, staffId: Uuid, date: Day, time: Time, notes: Notes,
  customerId: Uuid.optional(),
  customer: z.object({ name: Name, email: Email.nullable().default(null), phone: Phone }).optional(),
});
const Update = z.object({
  status: z.enum(["confirmed", "completed", "no_show", "cancelled"]).optional(),
  move: Move.optional(),
  notes: z.string().trim().max(1000).optional(),
});

@Roles("owner", "admin", "staff")
@Controller("app")
export class AppointmentsController {
  @Get("appointments")
  list(@Current() auth: TenantAuth, @Query(new Valid(List)) f: z.infer<typeof List>) {
    // Staff see only their own calendar, whatever the request asks for.
    const staffId = auth.role === "staff" ? (auth.staffId ?? "00000000-0000-0000-0000-000000000000") : f.staffId;
    return inTenant(auth.tenantId, async (q) => {
      const rows = await q(
        `${APPOINTMENT_SELECT}
          WHERE ($1::date IS NULL OR (a.starts_at AT TIME ZONE l.timezone)::date >= $1)
            AND ($2::date IS NULL OR (a.starts_at AT TIME ZONE l.timezone)::date <= $2)
            AND ($3::uuid IS NULL OR a.staff_id = $3) AND ($4::uuid IS NULL OR a.location_id = $4)
            AND ($5::text IS NULL OR a.status = $5)
            AND ($6::text IS NULL OR strpos(lower(c.name || ' ' || coalesce(c.email, '') || ' ' || sv.name), lower($6)) > 0)
          ORDER BY a.starts_at ${f.order === "desc" ? "DESC" : "ASC"} LIMIT $7`,
        [f.from ?? null, f.to ?? null, staffId ?? null, f.locationId ?? null, f.status ?? null, f.q ?? null, f.limit]);
      return rows.map(view);
    });
  }

  @Get("slots")
  slots(@Current() auth: TenantAuth, @Query(new Valid(SlotsQuery)) s: z.infer<typeof SlotsQuery>) {
    return inTenant(auth.tenantId, (q) => availability(q, auth.tenantId, { ...s, staffId: s.staffId ?? null, online: false }));
  }

  @Post("appointments") @Documented(Create)
  create(@Current() auth: TenantAuth, @Body(new Valid(Create)) body: z.infer<typeof Create>) {
    if (auth.role === "staff" && body.staffId !== auth.staffId) throw new ForbiddenException("You can only book into your own calendar.");
    const customer = body.customerId ? { id: body.customerId } : body.customer;
    if (!customer) throw new BadRequestException("Choose a customer or enter their details.");
    // Staff may not attach an appointment to a customer they cannot see.
    if (auth.role === "staff" && body.customerId) throw new ForbiddenException("Enter the customer's details instead.");
    return inTenant(auth.tenantId, async (q) => {
      const id = await book(q, auth.tenantId, { ...body, customer, source: "staff" }, auth.name);
      return view(await findAppointment(q, id));
    });
  }

  @Patch("appointments/:id") @HttpCode(200) @Documented(Update)
  update(@Current() auth: TenantAuth, @Param("id") id: string, @Body(new Valid(Update)) body: z.infer<typeof Update>) {
    return inTenant(auth.tenantId, async (q) => {
      const current = await findAppointment(q, id);
      if (auth.role === "staff") {
        if (current.staff_id !== auth.staffId) throw new NotFoundException("Appointment not found.");
        if (body.move?.staffId && body.move.staffId !== auth.staffId) throw new ForbiddenException("Ask a manager to reassign this visit.");
      }
      if (body.move) await reschedule(q, auth.tenantId, id, body.move, auth.name, false);
      // Checked after a move: the new time decides whether the visit has started.
      if ((body.status === "completed" || body.status === "no_show") && (await findAppointment(q, id)).starts_at > new Date())
        throw new BadRequestException("This visit has not started yet.");
      if (body.status) await setStatus(q, auth.tenantId, id, body.status, auth.name);
      if (body.notes !== undefined) await q("UPDATE appointments SET notes = $2 WHERE id = $1", [id, body.notes]);
      return view(await findAppointment(q, id));
    });
  }
}
