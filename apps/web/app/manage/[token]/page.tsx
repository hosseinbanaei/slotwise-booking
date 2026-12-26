"use client";
import Link from "next/link";
import { use, useState } from "react";
import { CustomerShell } from "@/components/CustomerShell";
import { SlotPicker } from "@/components/SlotPicker";
import { Alert, Loading } from "@/components/ui";
import { api, errorText, useApi } from "@/lib/api";
import { day, duration, label, money, today } from "@/lib/format";

export default function Manage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const { data, error, reload } = useApi<any>(`/manage/${token}`);
  const [moving, setMoving] = useState(false);
  const [target, setTarget] = useState<{ date: string; time: string } | null>(null);
  const [message, setMessage] = useState<{ tone: "good" | "error"; text: string }>();
  if (!data) return <main className="p-6"><Loading error={error} /></main>;
  const { appointment: a, business, canChange, cutoffMin } = data;
  const run = async (path: string, body: unknown, done: string) => {
    try {
      await api(`/manage/${token}/${path}`, "POST", body);
      setMessage({ tone: "good", text: done }); setMoving(false); setTarget(null);
    } catch (e) { setMessage({ tone: "error", text: errorText(e) }); }
    reload();
  };
  return (
    <CustomerShell name={business.name} accent={business.accent}>
      <Alert tone={message?.tone} message={message?.text} />
      <div className="panel mt-3">
        <h2>Your appointment <span className={`tag tag-${a.status} ml-1 align-middle`}>{label(a.status)}</span></h2>
        <p className="mt-3 text-lg font-semibold">{day(a.date, { weekday: "long", day: "numeric", month: "long" })} at <time>{a.time}</time></p>
        <p>{a.service.name} with {a.staff.name}, {duration(a.durationMin)}, {money(a.priceCents, business.currency)}</p>
        <p className="text-muted">{a.location.name}, {a.location.address} ({a.timezone})</p>
        {canChange && !moving && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" onClick={() => setMoving(true)}>Reschedule</button>
            <button type="button" className="btn btn-danger" onClick={() => confirm("Cancel this appointment?") && run("cancel", undefined, "Your appointment is cancelled.")}>Cancel appointment</button>
          </div>
        )}
        {!canChange && ["pending", "confirmed"].includes(a.status) && (
          <p className="mt-4 text-sm">Online changes close {duration(cutoffMin)} before a visit. Contact {business.name} to change this one.</p>
        )}
        {moving && (
          <div className="mt-5 grid gap-3 border-t border-line pt-4">
            <SlotPicker min={today(a.timezone)} value={target} onPick={setTarget} url={(from) => `/manage/${token}/slots?from=${from}&days=7`} />
            <div className="flex gap-2">
              <button type="button" className="btn btn-primary" disabled={!target} onClick={() => run("reschedule", { date: target!.date, time: target!.time }, "Your appointment has moved.")}>Move appointment</button>
              <button type="button" className="btn" onClick={() => setMoving(false)}>Keep current time</button>
            </div>
          </div>
        )}
      </div>
      <Link href={`/b/${business.slug}`} className="btn mt-4">Book another visit</Link>
    </CustomerShell>
  );
}
