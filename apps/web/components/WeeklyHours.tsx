"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import type { Location, Staff, Window } from "@/lib/types";
import { Alert, Form } from "./ui";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Edits one person's week. Several rows on a day make a split shift. */
export function WeeklyHours({ staff, locations, readOnly, onSaved }: { staff: Staff; locations: Location[]; readOnly?: boolean; onSaved?: () => void }) {
  const [rows, setRows] = useState<Window[]>(staff.schedules);
  const [saved, setSaved] = useState(false);
  const change = (next: Window[]) => { setRows(next); setSaved(false); };
  const update = (row: Window, patch: Partial<Window>) => change(rows.map((r) => (r === row ? { ...r, ...patch } : r)));
  return (
    <Form submit={`Save ${staff.name}'s hours`} className={readOnly ? "grid gap-2 [&>button]:hidden" : "grid gap-2"}
      onSubmit={async () => { await api(`/app/staff/${staff.id}/schedules`, "PUT", { windows: rows }); setSaved(true); onSaved?.(); }}>
      <fieldset disabled={readOnly} className="divide-y divide-line">
        <legend className="sr-only">Weekly hours for {staff.name}</legend>
        {DAYS.map((name, index) => {
          const day = rows.filter((r) => r.weekday === index + 1);
          return (
            <div key={name} className="grid gap-2 py-2 sm:grid-cols-[7rem_1fr]">
              <span className="self-center text-sm font-semibold">{name}</span>
              <div className="grid gap-2">
                {day.map((row, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <input aria-label={`${name} start`} type="time" className="input !w-auto" required value={row.start} onChange={(e) => update(row, { start: e.target.value })} />
                    <span className="text-sm">to</span>
                    <input aria-label={`${name} end`} type="time" className="input !w-auto" required value={row.end === "24:00" ? "23:59" : row.end} onChange={(e) => update(row, { end: e.target.value })} />
                    {locations.length > 1 && (
                      <select aria-label={`${name} location`} className="input !w-auto" value={row.locationId} onChange={(e) => update(row, { locationId: e.target.value })}>
                        {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                      </select>
                    )}
                    {!readOnly && <button type="button" className="btn btn-sm" onClick={() => change(rows.filter((r) => r !== row))} aria-label={`Remove ${name} shift`}>Remove</button>}
                  </div>
                ))}
                <div className="flex items-center gap-3">
                  {!day.length && <span className="text-sm text-muted">Not working</span>}
                  {!readOnly && <button type="button" className="btn btn-sm" aria-label={`Add ${name} shift`}
                    onClick={() => change([...rows, { locationId: locations[0]!.id, weekday: index + 1, start: day.length ? "18:00" : "09:00", end: day.length ? "20:00" : "17:00" }])}>Add shift</button>}
                </div>
              </div>
            </div>
          );
        })}
      </fieldset>
      {saved && <Alert tone="good" message="Hours saved." />}
    </Form>
  );
}
