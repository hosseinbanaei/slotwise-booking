"use client";
import { useState } from "react";
import { useMe } from "@/components/Shell";
import { WeeklyHours } from "@/components/WeeklyHours";
import { Alert, Field, Form, Loading, PageHead } from "@/components/ui";
import { api, errorText, useApi } from "@/lib/api";
import { today } from "@/lib/format";
import type { Location, Staff } from "@/lib/types";

const when = (value: string, timeZone: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(value));

export default function Availability() {
  const { me } = useMe();
  const staff = useApi<Staff[]>("/app/staff");
  const locations = useApi<Location[]>("/app/locations").data?.filter((l) => l.active);
  const off = useApi<any[]>("/app/time-off");
  const [selected, setSelected] = useState("");
  const [failure, setFailure] = useState<string>();
  if (!staff.data || !locations) return <Loading error={staff.error} />;
  const people = staff.data.filter((s) => s.active && (me.role !== "staff" || s.id === me.staffId));
  const person = people.find((p) => p.id === selected) ?? people[0];
  if (!person) return <p>Add a team member first.</p>;
  return (
    <>
      <PageHead title="Hours and time off">
        {people.length > 1 && <select aria-label="Team member" className="input !w-auto" value={person.id} onChange={(e) => setSelected(e.target.value)}>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
      </PageHead>
      <div className="grid items-start gap-5 xl:grid-cols-[1.4fr_1fr]">
        <section className="panel">
          <h2 className="mb-2">Weekly hours</h2>
          <WeeklyHours key={person.id} staff={person} locations={locations} readOnly={me.role === "staff"} onSaved={staff.reload} />
        </section>
        <section className="panel">
          <h2 className="mb-3">Time off</h2>
          <ul className="mb-4 divide-y divide-line text-sm">
            {off.data?.filter((o) => o.staffId === person.id).map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 py-2">
                <span><span className="font-semibold">{o.reason || "Away"}</span><br />{when(o.startsAt, o.timezone)} to {when(o.endsAt, o.timezone)}</span>
                <button type="button" className="btn btn-sm" onClick={async () => { try { await api(`/app/time-off/${o.id}`, "DELETE"); off.reload(); } catch (e) { setFailure(errorText(e)); } }}>Remove</button>
              </li>
            ))}
          </ul>
          <Alert message={failure} />
          <Form submit="Add time off" onSubmit={async (f) => {
            await api("/app/time-off", "POST", { staffId: person.id, from: f.get("from"), to: f.get("to") || f.get("from"), start: f.get("start") || undefined, end: f.get("end") || undefined, reason: f.get("reason") });
            off.reload();
          }}>
            <div className="grid grid-cols-2 gap-3">
              <Field label="First day"><input className="input" type="date" name="from" min={today()} required /></Field>
              <Field label="Last day"><input className="input" type="date" name="to" min={today()} /></Field>
              <Field label="From (optional)"><input className="input" type="time" name="start" /></Field>
              <Field label="Until (optional)"><input className="input" type="time" name="end" /></Field>
            </div>
            <Field label="Reason"><input className="input" name="reason" maxLength={120} /></Field>
          </Form>
        </section>
      </div>
    </>
  );
}
