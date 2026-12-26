"use client";
import Link from "next/link";
import { useState } from "react";
import { AppointmentDialog, NewBookingDialog } from "@/components/AppointmentDialogs";
import { useMe } from "@/components/Shell";
import { Empty, Loading, PageHead } from "@/components/ui";
import { useApi } from "@/lib/api";
import { day, money } from "@/lib/format";
import type { Appointment } from "@/lib/types";

export default function Overview() {
  const { me } = useMe();
  const { data, error, reload } = useApi<any>("/app/overview");
  const [open, setOpen] = useState<Appointment>();
  const [creating, setCreating] = useState(false);
  if (!data) return <Loading error={error} />;
  const manager = me.role !== "staff";
  const currency = me.tenant!.currency;
  const change = data.previousRevenueCents ? Math.round((data.revenueCents / data.previousRevenueCents - 1) * 100) : null;
  const share = (part: number) => (data.recent ? `${Math.round((part / data.recent) * 100)}%` : "0%");
  const peak = Math.max(1, ...data.daily.map((d: any) => d.bookings));
  const stats = [
    ["Visits today", data.today, `${data.upcoming} booked ahead`],
    ...(manager ? [["Revenue, 30 days", money(data.revenueCents, currency), change === null ? "Completed visits" : `${change >= 0 ? "Up" : "Down"} ${Math.abs(change)}% on the 30 days before`]] : []),
    ["Waiting to be confirmed", data.pending, "Requests from your page"],
    ["Cancelled, 30 days", share(data.cancelled), `${share(data.noShow)} did not show up`],
  ];
  return (
    <>
      <PageHead title={`Good to see you, ${me.name.split(" ")[0]}`}>
        <Link href={`/b/${me.tenant!.slug}`} className="btn">View booking page</Link>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>New booking</button>
      </PageHead>
      <dl className="grid gap-x-8 gap-y-5 rounded-xl bg-ink p-5 text-white sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(([name, value, note]) => (
          <div key={name as string}>
            <dt className="text-sm text-white/75">{name}</dt>
            <dd className="num font-display text-3xl font-bold">{value}</dd>
            <dd className="text-sm text-white/75">{note}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <section className="panel" aria-labelledby="next">
          <h2 id="next" className="mb-3">Coming up</h2>
          {data.next.length === 0 ? <p className="text-muted">Nothing booked yet. Share your booking page or add a visit.</p> : (
            <ul className="divide-y divide-line">
              {data.next.map((a: Appointment) => (
                <li key={a.id}>
                  <button type="button" onClick={() => setOpen(a)} className="flex w-full cursor-pointer items-center gap-3 py-2.5 text-left hover:bg-paper">
                    <span className="num w-20 flex-none text-sm font-semibold"><span className="block">{a.time}</span><span className="font-normal text-muted">{day(a.date, { day: "numeric", month: "short" })}</span></span>
                    <span className="h-9 w-1 flex-none rounded" style={{ background: a.service.color }} />
                    <span className="min-w-0"><span className="block truncate font-semibold">{a.customer.name}</span><span className="block truncate text-sm text-muted">{a.service.name} with {a.staff.name}</span></span>
                    {a.status === "pending" && <span className="tag tag-pending ml-auto">Pending</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {manager && (
          <section className="panel" aria-labelledby="daily">
            <h2 id="daily">Bookings per day</h2>
            <p className="text-sm text-muted">Last 30 days, busiest day {peak}.</p>
            <div className="mt-4 flex h-40 items-end gap-[3px]" role="img" aria-label={`Bookings per day for the last 30 days, ${data.daily.reduce((s: number, d: any) => s + d.bookings, 0)} in total.`}>
              {data.daily.map((d: any) => <span key={d.date} title={`${day(d.date)}: ${d.bookings} bookings, ${money(d.revenueCents, currency)}`} className="flex-1 rounded-t bg-cobalt hover:bg-ink" style={{ height: `${Math.max(2, (d.bookings / peak) * 100)}%` }} />)}
            </div>
            <div className="mt-1 flex justify-between text-xs text-muted"><span>{day(data.daily[0].date)}</span><span>Today</span></div>
          </section>
        )}
        {manager && !data.analytics && <Empty title="Service and team analytics">Available on Studio and Clinic. <Link href="/app/billing" className="font-semibold text-cobalt">See plans</Link></Empty>}
        {manager && data.analytics && (
          <>
            <section className="panel" aria-labelledby="top">
              <h2 id="top" className="mb-2">Most booked, 30 days</h2>
              <table className="table">
                <thead><tr><th>Service</th><th>Visits</th><th>Revenue</th></tr></thead>
                <tbody>{data.services.map((s: any) => <tr key={s.name}><td><span className="swatch mr-2" style={{ background: s.color }} />{s.name}</td><td>{s.bookings}</td><td>{money(s.revenueCents, currency)}</td></tr>)}</tbody>
              </table>
            </section>
            <section className="panel" aria-labelledby="load">
              <h2 id="load">How full the next week is</h2>
              <ul className="mt-3 grid gap-3">
                {data.team.map((t: any) => {
                  const full = t.scheduledMin ? Math.min(100, Math.round((t.bookedMin / t.scheduledMin) * 100)) : 0;
                  return (
                    <li key={t.name}>
                      <div className="flex justify-between text-sm font-semibold"><span>{t.name}</span><span className="num">{full}%</span></div>
                      <div className="mt-1 h-2 rounded bg-[#eceef5]"><div className="h-2 rounded" style={{ width: `${full}%`, background: t.color }} /></div>
                    </li>
                  );
                })}
              </ul>
            </section>
          </>
        )}
      </div>
      {open && <AppointmentDialog appointment={open} onClose={() => setOpen(undefined)} onChanged={reload} />}
      {creating && <NewBookingDialog onClose={() => setCreating(false)} onCreated={reload} />}
    </>
  );
}
