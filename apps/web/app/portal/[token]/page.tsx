"use client";
import Link from "next/link";
import { use } from "react";
import { CustomerShell } from "@/components/CustomerShell";
import { Loading } from "@/components/ui";
import { useApi } from "@/lib/api";
import { day, label } from "@/lib/format";

export default function Portal({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const { data, error } = useApi<any>(`/portal/${token}`);
  if (!data) return <main className="p-6"><Loading error={error} /></main>;
  return (
    <CustomerShell name={data.business.name} accent={data.business.accent}>
      <h2 className="mb-3">Appointments for {data.customer.name}</h2>
      <ul className="panel divide-y divide-line !py-1">
        {data.appointments.map((a: any) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <span><span className="block font-semibold">{day(a.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })} at {a.time}</span><span className="text-sm text-muted">{a.service.name} with {a.staff.name}</span></span>
            <span className="flex items-center gap-2"><span className={`tag tag-${a.status}`}>{label(a.status)}</span>
              {["pending", "confirmed"].includes(a.status) && <Link className="btn btn-sm" href={`/manage/${a.token}`}>Manage</Link>}</span>
          </li>
        ))}
      </ul>
      <Link href={`/b/${data.business.slug}`} className="btn btn-primary mt-4">Book another visit</Link>
    </CustomerShell>
  );
}
