"use client";
import { useState } from "react";
import { useMe } from "@/components/Shell";
import { Alert, Loading, PageHead } from "@/components/ui";
import { api, errorText, useApi } from "@/lib/api";
import { instant, label, money } from "@/lib/format";

export default function Billing() {
  const { reload: reloadMe } = useMe();
  const { data, error, reload } = useApi<any>("/app/billing");
  const [failure, setFailure] = useState<string>();
  if (!data) return <Loading error={error} />;
  const running = !["canceled", "expired"].includes(data.status);
  const run = async (path: string, body?: unknown) => {
    setFailure(undefined);
    try {
      const result = await api(`/app/billing/${path}`, "POST", body);
      if (result?.url) return location.assign(result.url);
    } catch (e) { setFailure(errorText(e)); }
    reload(); reloadMe();
  };
  const current = data.plans.find((p: any) => p.id === data.plan);
  const note = data.status === "trialing" ? `Trial ends ${instant(data.trialEndsAt)}.`
    : data.status === "past_due" ? "The last payment failed. Booking still works while it is retried."
    : !running ? "Online booking is paused. Choose a plan to start again."
    : data.cancelAtPeriodEnd ? `Cancels on ${instant(data.periodEnd)}.`
    : data.periodEnd ? `Renews on ${instant(data.periodEnd)}.` : "";
  return (
    <>
      <PageHead title="Subscription">
        {!data.simulated && <button type="button" className="btn" onClick={() => run("portal")}>Manage payment details</button>}
      </PageHead>
      <Alert message={failure} />
      <section className="panel mt-3 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2>{current.name} plan <span className={`tag tag-${data.status} ml-1 align-middle`}>{label(data.status)}</span></h2>
          <p className="text-muted">{note}</p>
          <p className="num mt-2 text-sm">{data.usage.staff} of {current.staff} team members, {data.usage.locations} of {current.locations} locations, {data.usage.monthlyBookings}{current.monthlyBookings ? ` of ${current.monthlyBookings}` : ""} bookings this month</p>
        </div>
        {running && (data.cancelAtPeriodEnd
          ? <button type="button" className="btn" onClick={() => run("resume")}>Keep subscription</button>
          : <button type="button" className="btn btn-danger" onClick={() => confirm("Cancel the subscription?") && run("cancel")}>Cancel subscription</button>)}
      </section>
      <ul className="mt-5 grid gap-3 md:grid-cols-3">
        {data.plans.map((p: any) => {
          const isCurrent = p.id === data.plan && data.status !== "trialing" && running;
          return (
            <li key={p.id} className={`panel ${p.id === data.plan ? "!border-ink !border-2" : ""}`}>
              <h3>{p.name}</h3>
              <p className="num font-display text-3xl font-bold">{money(p.priceCents)}<span className="font-sans text-sm font-normal text-muted"> per month</span></p>
              <p className="my-3 text-sm">{p.staff} team members, {p.locations} location{p.locations > 1 ? "s" : ""}, {p.monthlyBookings ?? "unlimited"} bookings a month{p.analytics ? ", analytics and brand colour" : ""}.</p>
              <button type="button" className={`btn w-full ${isCurrent ? "" : "btn-primary"}`} disabled={isCurrent} onClick={() => run("checkout", { plan: p.id })}>{isCurrent ? "Your plan" : `Choose ${p.name}`}</button>
            </li>
          );
        })}
      </ul>
      {data.simulated && (
        <section className="mt-5 rounded-xl border-2 border-dashed border-marigold bg-[#fff8e8] p-4" aria-labelledby="sim">
          <h2 id="sim">Try the billing lifecycle</h2>
          <p className="mb-3 text-sm">Payments here are simulated. No card is asked for and nothing is charged.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm" onClick={() => run("simulate", { event: "payment_failed" })}>Make a payment fail</button>
            <button type="button" className="btn btn-sm" onClick={() => run("simulate", { event: "payment_succeeded" })}>Take a successful payment</button>
            <button type="button" className="btn btn-sm" onClick={() => run("simulate", { event: "trial_ended" })}>End the subscription as expired</button>
          </div>
        </section>
      )}
      <h2 className="mb-2 mt-7">Billing history</h2>
      <div className="panel overflow-x-auto !p-0">
        <table className="table">
          <thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>
            {data.invoices.map((i: any) => <tr key={i.id}><td>{instant(i.createdAt)}</td><td>{i.description}</td><td>{money(i.amountCents)}</td><td><span className={`tag tag-${i.status}`}>{label(i.status)}</span></td></tr>)}
            {!data.invoices.length && <tr><td colSpan={4} className="text-muted">No charges yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
