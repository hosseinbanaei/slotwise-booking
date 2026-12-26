"use client";
import { useState } from "react";
import { AppointmentDialog, NewBookingDialog } from "@/components/AppointmentDialogs";
import { useMe } from "@/components/Shell";
import { Empty, Loading, PageHead } from "@/components/ui";
import { useApi } from "@/lib/api";
import { addDays, day, label, money, today } from "@/lib/format";
import type { Appointment } from "@/lib/types";

export default function Bookings() {
  const { me } = useMe();
  const [range, setRange] = useState<"upcoming" | "past">("upcoming");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Appointment>();
  const [creating, setCreating] = useState(false);
  const window = range === "upcoming" ? `from=${today()}` : `to=${addDays(today(), -1)}&order=desc`;
  const { data, error, reload } = useApi<Appointment[]>(`/app/appointments?${window}&limit=200${status ? `&status=${status}` : ""}${search ? `&q=${encodeURIComponent(search)}` : ""}`);
  return (
    <>
      <PageHead title="Bookings"><button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>New booking</button></PageHead>
      <div className="mb-3 flex flex-wrap gap-2">
        <select aria-label="Period" className="input !w-auto" value={range} onChange={(e) => setRange(e.target.value as "upcoming" | "past")}><option value="upcoming">Today and later</option><option value="past">Past</option></select>
        <select aria-label="Status" className="input !w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>{["pending", "confirmed", "completed", "no_show", "cancelled"].map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
        <input aria-label="Search bookings" type="search" className="input !w-64" placeholder="Customer or service" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {!data ? <Loading error={error} /> : data.length === 0 ? <Empty title="No bookings match">Try another period or clear the search.</Empty> : (
        <div className="panel overflow-x-auto !p-0">
          <table className="table">
            <thead><tr><th>When</th><th>Customer</th><th>Service</th><th>With</th><th>Price</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap">{day(a.date)}, {a.time}</td>
                  <td>{a.customer.name}</td><td>{a.service.name}</td><td>{a.staff.name}</td>
                  <td>{money(a.priceCents, me.tenant!.currency)}</td>
                  <td><span className={`tag tag-${a.status}`}>{label(a.status)}</span></td>
                  <td><button type="button" className="btn btn-sm" onClick={() => setOpen(a)} aria-label={`Open ${a.customer.name}, ${day(a.date)} ${a.time}`}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <AppointmentDialog appointment={open} onClose={() => setOpen(undefined)} onChanged={reload} />}
      {creating && <NewBookingDialog onClose={() => setCreating(false)} onCreated={reload} />}
    </>
  );
}
