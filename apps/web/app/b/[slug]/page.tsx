"use client";
import Link from "next/link";
import { use, useState } from "react";
import { CustomerShell } from "@/components/CustomerShell";
import { SlotPicker } from "@/components/SlotPicker";
import { Alert, Field, Form, Loading } from "@/components/ui";
import { api, ApiError, useApi } from "@/lib/api";
import { addDays, day, duration, money, today } from "@/lib/format";

export default function BookingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { data: business, error } = useApi<any>(`/public/${slug}`);
  const [locationId, setLocationId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [slot, setSlot] = useState<{ date: string; time: string } | null>(null);
  const [done, setDone] = useState<{ token: string; status: string }>();
  const [portal, setPortal] = useState<{ message: string; demoLink?: string }>();
  // One key per attempt, so a retried request cannot book twice.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [round, setRound] = useState(0);
  const [taken, setTaken] = useState<string>();

  if (!business) return <main className="p-6"><Loading error={error} /></main>;
  const location = business.locations.find((l: any) => l.id === locationId) ?? business.locations[0];
  const service = business.services.find((s: any) => s.id === serviceId);
  const here = business.staff.filter((s: any) => s.locationIds.includes(location?.id));
  const available = business.services.filter((s: any) => here.some((p: any) => s.staffIds.includes(p.id)));
  const people = service ? here.filter((p: any) => service.staffIds.includes(p.id)) : [];
  const reset = () => { setSlot(null); setKey(crypto.randomUUID()); setTaken(undefined); };

  return (
    <CustomerShell name={business.name} accent={business.accent} note={business.description}>
      {business.isDemo && <div className="mb-4"><Alert tone="info" message="This is a sample business. Use made-up details; nothing is sent." /></div>}
      {!business.accepting || !available.length ? (
        <div className="panel"><h2>Online booking is not open right now</h2><p className="mt-2 text-muted">Please contact {business.name} directly.</p></div>
      ) : done ? (
        <div className="panel" role="status">
          <h2>{done.status === "pending" ? "Request sent" : "You are booked"}</h2>
          <p className="mt-2 text-lg">{service.name} on {day(slot!.date, { weekday: "long", day: "numeric", month: "long" })} at {slot!.time}, {location.name}.</p>
          {done.status === "pending" && <p className="mt-1">The business confirms requests by email.</p>}
          <p className="mt-3 text-sm text-muted">Keep your private link to move or cancel this visit.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link className="btn btn-primary" href={`/manage/${done.token}`}>Manage this booking</Link>
            <button type="button" className="btn" onClick={() => { setDone(undefined); setServiceId(""); reset(); }}>Book something else</button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4">
          {business.locations.length > 1 && (
            <section className="panel"><Field label="Location">
              <select className="input" value={location.id} onChange={(e) => { setLocationId(e.target.value); setServiceId(""); setStaffId(""); reset(); }}>
                {business.locations.map((l: any) => <option key={l.id} value={l.id}>{l.name}, {l.address}</option>)}
              </select>
            </Field></section>
          )}
          <section className="panel" aria-labelledby="choose-service">
            <h2 id="choose-service" className="mb-3">Choose a service</h2>
            <ul className="grid gap-2">
              {available.map((s: any) => (
                <li key={s.id}>
                  <button type="button" aria-pressed={s.id === serviceId} onClick={() => { setServiceId(s.id); setStaffId(""); reset(); }}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border-2 border-line p-3 text-left hover:border-ink aria-pressed:border-ink aria-pressed:bg-paper">
                    <span><span className="block font-semibold">{s.name}</span><span className="block text-sm text-muted">{s.description} {duration(s.durationMin)}.</span></span>
                    <span className="num font-semibold">{money(s.priceCents, business.currency)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          {service && (
            <section className="panel grid gap-4" aria-labelledby="choose-time">
              <h2 id="choose-time">Pick a time</h2>
              <Field label="With">
                <select className="input" value={staffId} onChange={(e) => { setStaffId(e.target.value); reset(); }}>
                  <option value="">Anyone available</option>{people.map((p: any) => <option key={p.id} value={p.id}>{p.name}{p.title && `, ${p.title}`}</option>)}
                </select>
              </Field>
              <Alert message={taken} />
              <SlotPicker key={`${serviceId}-${staffId}-${location.id}-${round}`} min={today(location.timezone)} max={addDays(today(location.timezone), business.maxAdvanceDays)} value={slot}
                onPick={(v) => { setSlot({ date: v.date, time: v.time }); setKey(crypto.randomUUID()); setTaken(undefined); }}
                url={(from) => `/public/${slug}/slots?serviceId=${serviceId}&locationId=${location.id}&from=${from}&days=7${staffId ? `&staffId=${staffId}` : ""}`} />
              <p className="text-sm text-muted">Times are shown in {location.timezone.replace("_", " ")}.</p>
            </section>
          )}
          {service && slot && (
            <section className="panel" aria-labelledby="details">
              <h2 id="details" className="mb-1">Your details</h2>
              <p className="mb-3 text-muted">{service.name}, {day(slot.date)} at {slot.time}. No account needed.</p>
              <Form submit="Confirm booking" onSubmit={async (f) => {
                try {
                  setDone(await api(`/public/${slug}/bookings`, "POST", { ...Object.fromEntries(f), serviceId, locationId: location.id, staffId: staffId || null, date: slot.date, time: slot.time, idempotencyKey: key }));
                } catch (e) {
                  if (!(e instanceof ApiError) || e.status !== 409) throw e;
                  // Someone else got there first: show the up-to-date times.
                  setTaken("That time has just been taken. Pick another one."); setSlot(null); setRound(round + 1);
                }
              }}>
                <Field label="Full name"><input className="input" name="name" required minLength={2} autoComplete="name" /></Field>
                <Field label="Email"><input className="input" name="email" type="email" required autoComplete="email" /></Field>
                <Field label="Phone (optional)"><input className="input" name="phone" type="tel" autoComplete="tel" /></Field>
                <Field label="Anything we should know? (optional)"><textarea className="input" name="notes" rows={2} maxLength={1000} /></Field>
              </Form>
            </section>
          )}
        </div>
      )}
      <details className="mt-5">
        <summary className="cursor-pointer font-semibold">Already booked with us? See your appointments</summary>
        <div className="panel mt-3">
          {portal ? (
            <div className="grid gap-2"><p role="status">{portal.message}</p>{portal.demoLink && <Link className="btn" href={portal.demoLink}>Open the link (demo only)</Link>}</div>
          ) : (
            <Form submit="Email me a link" onSubmit={async (f) => setPortal(await api(`/public/${slug}/portal`, "POST", Object.fromEntries(f)))}>
              <Field label="Email used for booking"><input className="input" name="email" type="email" required /></Field>
            </Form>
          )}
        </div>
      </details>
    </CustomerShell>
  );
}
