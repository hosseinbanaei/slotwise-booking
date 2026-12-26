import { z } from "zod";

export const Uuid = z.uuid();
export const Day = z.iso.date();
export const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM");
export const Name = z.string().trim().min(2).max(80);
export const Email = z.email().max(200).transform((v) => v.toLowerCase());
export const Phone = z.string().trim().max(30).regex(/^[0-9+() .-]*$/, "digits and + ( ) - only").default("");
export const Notes = z.string().trim().max(1000).default("");
export const Color = z.string().regex(/^#[0-9a-fA-F]{6}$/).transform((v) => v.toLowerCase());
export const SlotsQuery = z.object({ serviceId: Uuid, locationId: Uuid, staffId: Uuid.optional(), from: Day, days: z.coerce.number().int().min(1).max(31).default(7) });
export const Move = z.object({ date: Day, time: Time, staffId: Uuid.optional() });
