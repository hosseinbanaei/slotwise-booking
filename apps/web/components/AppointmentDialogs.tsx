"use client";
import { useState } from "react";
import { api, errorText, useApi } from "@/lib/api";
import { day, duration, label, money, today } from "@/lib/format";
import type { Appointment, Location, Service, Staff } from "@/lib/types";
import { useMe } from "./Shell";
import { SlotPicker } from "./SlotPicker";
import { Alert, Field, Form, Loading, Modal } from "./ui";

export function AppointmentDialog({ appointment: a, onClose, onChanged }: { appointment: Appointment; onClose: () => void; onChanged: () => void }) {
  const { me } = useMe();
  const [error, setError] = useState<string>();
  const [moving, setMoving] = useState(false);
  const [target, setTarget] = useState<{ date: string; time: string } | null>(null);
  const open = a.status === "pending" || a.status === "confirmed";
  const started = new Date(a.startsAt) <= new Date();
  const patch = async (body: unknown) => {
    setError(undefined);
    try { await api(`/app/appointments/${a.id}`, "PATCH", body); onChanged(); onClose(); } catch (e) { setError(errorText(e)); }
  };
  const rows = [
    ["When", `${day(a.date, { weekday: "long", day: "numeric", month: "long" })} at ${a.time}, ${duration(a.durationMin)}`],
    ["With", a.staff.name], ["Where", `${a.location.name} (${a.timezone})`],
    ["Customer", [a.customer.name, a.customer.email, a.customer.phone].filter(Boolean).join(", ")],
    ["Price", money(a.priceCents, me.tenant!.currency)], ["Booked", a.source === "online" ? "Online" : "By the team"],
  ];
  return (
    <Modal title={a.service.name} onClose={onClose}>
      <p className="mb-3"><span className={`tag tag-${a.status}`}>{label(a.status)}</span></p>
      <dl className="grid grid-cols-[5.5rem_1fr] gap-y-1.5 text-sm">
        {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-words">{v}</dd></div>)}
      </dl>
      {moving ? (
        <div className="mt-5 grid gap-3">
          <h3>New time</h3>
          <SlotPicker min={today(a.timezone)} value={target} onPick={setTarget}
            url={(from) => `/app/slots?serviceId=${a.service.id}&locationId=${a.location.id}&staffId=${a.staff.id}&from=${from}&days=7`} />
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary" disabled={!target} onClick={() => patch({ move: { date: target!.date, time: target!.time } })}>Move appointment</button>
            <button type="button" className="btn" onClick={() => setMoving(false)}>Keep current time</button>
          </div>
        </div>
      ) : (
        <>
          <Form className="mt-5 grid gap-2" submit="Save note" onSubmit={async (f) => { await api(`/app/appointments/${a.id}`, "PATCH", { notes: f.get("notes") }); onChanged(); onClose(); }}>
            <Field label="Internal note"><textarea className="input" name="notes" rows={2} maxLength={1000} defaultValue={a.notes} /></Field>
          </Form>
          <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
            {a.status === "pending" && <button type="button" className="btn btn-sm btn-primary" onClick={() => patch({ status: "confirmed" })}>Confirm</button>}
            {open && <button type="button" className="btn btn-sm" onClick={() => setMoving(true)}>Reschedule</button>}
            {started && (a.status === "confirmed" || a.status === "no_show") && <button type="button" className="btn btn-sm" onClick={() => patch({ status: "completed" })}>Mark completed</button>}
            {started && (a.status === "confirmed" || a.status === "completed") && <button type="button" className="btn btn-sm" onClick={() => patch({ status: "no_show" })}>Mark no-show</button>}
            {open && <button type="button" className="btn btn-sm btn-danger" onClick={() => confirm("Cancel this appointment? The customer is told by email.") && patch({ status: "cancelled" })}>Cancel appointment</button>}
          </div>
        </>
      )}
      <div className="mt-3"><Alert message={error} /></div>
    </Modal>
  );
}

export function NewBookingDialog({ preset, onClose, onCreated }: {
  preset?: { date?: string; time?: string; staffId?: string }; onClose: () => void; onCreated: () => void;
}) {
  const { me } = useMe();
  const services = useApi<Service[]>("/app/services").data?.filter((s) => s.active);
  const staff = useApi<Staff[]>("/app/staff").data?.filter((s) => s.active && (me.role !== "staff" || s.id === me.staffId));
  const locations = useApi<Location[]>("/app/locations").data?.filter((l) => l.active);
  const [choice, setChoice] = useState({ serviceId: "", staffId: preset?.staffId ?? "", locationId: "" });
  const [when, setWhen] = useState({ date: preset?.date ?? "", time: preset?.time ?? "" });

  if (!services || !staff || !locations) return <Modal title="New booking" onClose={onClose}><Loading /></Modal>;
  const preferred = staff.find((s) => s.id === choice.staffId);
  const serviceId = choice.serviceId || (services.find((s) => !preferred || preferred.serviceIds.includes(s.id))?.id ?? "");
  const eligible = staff.filter((s) => s.serviceIds.includes(serviceId));
  const staffId = eligible.some((s) => s.id === choice.staffId) ? choice.staffId : (eligible[0]?.id ?? "");
  const locationId = choice.locationId || (eligible.find((s) => s.id === staffId)?.schedules[0]?.locationId ?? locations[0]?.id ?? "");
  const set = (key: keyof typeof choice) => (e: React.ChangeEvent<HTMLSelectElement>) => setChoice({ serviceId, staffId, locationId, [key]: e.target.value });
  const date = when.date || today(locations.find((l) => l.id === locationId)?.timezone);

  return (
    <Modal title="New booking" onClose={onClose}>
      {!services.length || !eligible.length && !serviceId ? <p>Add a service and assign it to a team member first.</p> : (
        <Form submit="Book appointment" onSubmit={async (f) => {
          await api("/app/appointments", "POST", { serviceId, staffId, locationId, date, time: when.time, notes: f.get("notes"),
            customer: { name: f.get("name"), email: f.get("email") || null, phone: f.get("phone") } });
          onCreated(); onClose();
        }}>
          <Field label="Service"><select className="input" value={serviceId} onChange={set("serviceId")}>{services.map((s) => <option key={s.id} value={s.id}>{s.name} ({duration(s.durationMin)})</option>)}</select></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Team member"><select className="input" value={staffId} onChange={set("staffId")} required>{eligible.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="Location"><select className="input" value={locationId} onChange={set("locationId")}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
            <Field label="Date"><input className="input" type="date" required value={date} onChange={(e) => setWhen({ ...when, date: e.target.value })} /></Field>
            <Field label="Start time" hint="The team may book outside opening hours."><input className="input" type="time" required value={when.time} onChange={(e) => setWhen({ ...when, time: e.target.value })} /></Field>
          </div>
          <Field label="Customer name"><input className="input" name="name" required minLength={2} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Email (optional)"><input className="input" name="email" type="email" /></Field>
            <Field label="Phone (optional)"><input className="input" name="phone" type="tel" /></Field>
          </div>
          <Field label="Note (optional)"><input className="input" name="notes" maxLength={1000} /></Field>
        </Form>
      )}
    </Modal>
  );
}
