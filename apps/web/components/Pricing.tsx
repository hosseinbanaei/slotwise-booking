"use client";
import Link from "next/link";
import { useApi } from "@/lib/api";
import { money } from "@/lib/format";
import { Loading } from "./ui";

export function Pricing() {
  const { data, error } = useApi<any[]>("/plans");
  if (!data) return <Loading error={error} />;
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-white">
      <table className="table min-w-[36rem]">
        <caption className="sr-only">Plans compared</caption>
        <thead>
          <tr>
            <td />
            {data.map((p) => (
              <th key={p.id} scope="col" className="!text-ink">
                <span className="block font-display text-lg">{p.name}</span>
                <span className="num block text-2xl">{money(p.priceCents)}</span>
                <span className="text-xs font-normal text-muted">per month</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {([["Bookable team members", (p: any) => p.staff], ["Locations", (p: any) => p.locations],
            ["Bookings a month", (p: any) => p.monthlyBookings ?? "Unlimited"], ["Your brand colour", (p: any) => (p.branding ? "Yes" : "No")],
            ["Service and team analytics", (p: any) => (p.analytics ? "Yes" : "No")]] as const).map(([name, value]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {data.map((p) => <td key={p.id}>{value(p)}</td>)}
            </tr>
          ))}
          <tr>
            <td />
            {data.map((p) => <td key={p.id}><Link href="/signup" className="btn btn-sm">Try {p.name}</Link></td>)}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
