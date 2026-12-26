"use client";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { addDays, day } from "@/lib/format";
import type { Slots } from "@/lib/types";
import { Loading } from "./ui";

/** A week of open days and the free times on the chosen one. `url` returns the query for a given first date. */
export function SlotPicker({ url, min, max, value, onPick }: {
  url: (from: string) => string; min: string; max?: string; value: { date: string; time: string } | null; onPick: (v: { date: string; time: string; staffIds: string[] }) => void;
}) {
  const [from, setFrom] = useState(value?.date && value.date > min ? value.date : min);
  const [chosen, setChosen] = useState<string | null>(value?.date ?? null);
  const { data, error } = useApi<Slots>(url(from));
  const dates = data ? Object.keys(data) : [];
  const date = chosen && dates.includes(chosen) ? chosen : dates.find((d) => data![d]!.length);

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="btn btn-sm" disabled={from <= min} onClick={() => { setFrom(addDays(from, -7) < min ? min : addDays(from, -7)); setChosen(null); }}>Earlier</button>
        <span className="text-sm font-semibold">{day(from, { day: "numeric", month: "short" })} to {day(addDays(from, 6), { day: "numeric", month: "short" })}</span>
        <button type="button" className="btn btn-sm" disabled={!!max && addDays(from, 7) > max} onClick={() => { setFrom(addDays(from, 7)); setChosen(null); }}>Later</button>
      </div>
      {!data ? <Loading error={error} /> : (
        <>
          <div role="group" aria-label="Day" className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
            {dates.map((d) => (
              <button key={d} type="button" className="slot py-1 text-sm disabled:cursor-not-allowed disabled:opacity-35" aria-pressed={d === date} disabled={!data[d]!.length} onClick={() => setChosen(d)}>
                <span className="block text-xs font-medium">{day(d, { weekday: "short" })}</span>{day(d, { day: "numeric" })}
              </button>
            ))}
          </div>
          {date ? (
            <div role="group" aria-label="Time" className="grid max-h-56 grid-cols-3 gap-1.5 overflow-y-auto p-0.5 sm:grid-cols-4">
              {data[date]!.map((s) => (
                <button key={s.time} type="button" className="slot" aria-pressed={value?.date === date && value.time === s.time} onClick={() => onPick({ date, ...s })}>{s.time}</button>
              ))}
            </div>
          ) : <p className="text-sm text-muted">No free times this week. Try a later one.</p>}
        </>
      )}
    </div>
  );
}
