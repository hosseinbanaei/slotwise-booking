"use client";
import { useState } from "react";

const HOUR = 64;
const START = 9;
const top = (hour: number) => (hour - START) * HOUR;
const COLUMNS = [
  { name: "Nadia", visits: [{ from: 9, to: 9.75, buffer: 0.25, name: "Cut and finish", color: "#2b4bf2" }, { from: 10.5, to: 12.5, buffer: 0.25, name: "Full colour", color: "#b4386a" }] },
  { name: "Priya", visits: [{ from: 9.5, to: 10, buffer: 0.25, name: "Express facial", color: "#0b7a57" }, { from: 11.5, to: 11.85, buffer: 0.15, name: "Brow tint", color: "#8a5200" }] },
];

/** A working slice of the day: try to take a time that is already sold. */
export function DayBoard() {
  const [attempt, setAttempt] = useState<"idle" | "refused" | "booked">("idle");
  return (
    <figure className="panel overflow-hidden p-4 sm:p-5">
      <div className="grid grid-cols-[2.75rem_1fr_1fr] gap-x-2">
        <span />
        {COLUMNS.map((c) => <span key={c.name} className="pb-2 text-sm font-semibold">{c.name}</span>)}
        <div aria-hidden="true" className="relative" style={{ height: top(14) }}>
          {[9, 10, 11, 12, 13].map((h) => <time key={h} className="absolute -translate-y-1/2 text-xs text-muted" style={{ top: Math.max(top(h), 7) }}>{h}:00</time>)}
        </div>
        {COLUMNS.map((column, index) => (
          <div key={column.name} className="relative overflow-hidden" style={{ height: top(14), backgroundImage: `repeating-linear-gradient(#dde0eb 0 1px, transparent 1px ${HOUR}px)` }}>
            {column.visits.map((v) => (
              <div key={v.name} className="absolute inset-x-0" style={{ top: top(v.from), height: (v.to - v.from + v.buffer) * HOUR }}>
                <div className="overflow-hidden rounded-md px-2 py-1 text-xs font-semibold text-white" style={{ height: (v.to - v.from) * HOUR, background: v.color }}>{v.name}</div>
                <div className="hatch rounded-b-md" style={{ height: v.buffer * HOUR }} />
              </div>
            ))}
            {index === 0 && attempt === "refused" && (
              <div onAnimationEnd={() => setAttempt("booked")} className="absolute inset-x-0 rounded-md border-2 border-dashed border-rose bg-[#fde5e7] px-2 py-1 text-xs font-semibold text-rose"
                style={{ top: top(11), height: 0.75 * HOUR, animation: "refuse 1.6s ease-in-out both" }}>Sam, 11:00</div>
            )}
            {index === 0 && attempt === "booked" && (
              <div className="absolute inset-x-0 rounded-md bg-marigold px-2 py-1 text-xs font-semibold" style={{ top: top(12.75), height: 0.75 * HOUR, animation: "settle .35s ease-out" }}>Sam, 12:45</div>
            )}
          </div>
        ))}
      </div>
      <figcaption className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p aria-live="polite" className="max-w-[26ch] text-sm text-muted">
          {attempt === "booked" ? "11:00 was taken, so Sam got the next free time: 12:45." : "Sam wants 11:00 with Nadia, who is mid-colour. Hatched strips are clean-up time."}
        </p>
        <button type="button" className="btn btn-sm" disabled={attempt === "refused"} onClick={() => setAttempt(attempt === "idle" ? "refused" : "idle")}>
          {attempt === "booked" ? "Reset the day" : "Try to book 11:00"}
        </button>
      </figcaption>
    </figure>
  );
}
