"use client";
import Link from "next/link";
import { useState } from "react";
import { useMe } from "@/components/Shell";
import { WeeklyHours } from "@/components/WeeklyHours";
import { Field, Form, Loading } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import type { Location, Staff } from "@/lib/types";

/** Three steps, a real sequence: who takes bookings, what they offer, when they work. */
export default function Welcome() {
  const { me } = useMe();
  const [step, setStep] = useState(1);
  const staff = useApi<Staff[]>("/app/staff");
  const locations = useApi<Location[]>("/app/locations").data;
  return (
    <div className="max-w-2xl">
      <h1>Get ready for your first booking</h1>
      <ol className="my-4 flex gap-2 text-sm font-semibold" aria-label="Setup steps">
        {["Your first service", "Working hours", "Share your page"].map((name, i) => (
          <li key={name} aria-current={step === i + 1 ? "step" : undefined} className={`flex-1 border-t-4 pt-2 ${step > i ? "border-cobalt" : "border-line text-muted"}`}>{i + 1}. {name}</li>
        ))}
      </ol>
      <div className="panel">
        {step === 1 && (
          <Form submit="Save and continue" onSubmit={async (f) => {
            const existing = staff.data?.[0];
            const person = existing ?? (await api<{ id: string }>("/app/staff", "POST", { name: f.get("person") }));
            await api("/app/services", "POST", { name: f.get("name"), durationMin: Number(f.get("duration")), priceCents: Math.round(Number(f.get("price")) * 100), bufferAfterMin: Number(f.get("buffer")), staffIds: [person.id] });
            staff.reload(); setStep(2);
          }}>
            {!staff.data?.length && <Field label="Who takes appointments?" hint="Add the rest of the team later."><input className="input" name="person" required minLength={2} defaultValue={me.name} /></Field>}
            <Field label="Service name"><input className="input" name="name" required minLength={2} placeholder="Consultation" /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Minutes"><input className="input" name="duration" type="number" min={5} max={720} defaultValue={45} required /></Field>
              <Field label="Buffer after"><input className="input" name="buffer" type="number" min={0} max={240} defaultValue={10} required /></Field>
              <Field label="Price"><input className="input" name="price" type="number" min={0} step="0.01" defaultValue={50} required /></Field>
            </div>
          </Form>
        )}
        {step === 2 && (!staff.data?.[0] || !locations ? <Loading /> : (
          <>
            <p className="mb-2 text-sm text-muted">Add the days {staff.data[0].name} works, then save.</p>
            <WeeklyHours staff={staff.data[0]} locations={locations} onSaved={() => setStep(3)} />
          </>
        ))}
        {step === 3 && (
          <div className="grid gap-3">
            <h2>Your booking page is live</h2>
            <p>Send this address to customers, or put it on your website.</p>
            <input className="input" readOnly aria-label="Booking page address" value={`${location.origin}/b/${me.tenant!.slug}`} onFocus={(e) => e.target.select()} />
            <div className="flex flex-wrap gap-2"><Link className="btn btn-primary" href={`/b/${me.tenant!.slug}`}>Open my booking page</Link><Link className="btn" href="/app">Go to the dashboard</Link></div>
          </div>
        )}
      </div>
      {step < 3 && <Link href="/app" className="mt-3 inline-block text-sm font-semibold text-cobalt">Skip setup for now</Link>}
    </div>
  );
}
