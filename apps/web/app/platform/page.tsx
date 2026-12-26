"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert, Loading, Logo, PageHead } from "@/components/ui";
import { api, errorText, useApi } from "@/lib/api";
import { instant, label, money } from "@/lib/format";

export default function Platform() {
  const router = useRouter();
  const { data, error, reload } = useApi<any>("/platform/tenants");
  const [failure, setFailure] = useState<string>();
  useEffect(() => { if (error?.status === 401) router.replace("/login"); }, [error, router]);
  return (
    <main className="mx-auto max-w-6xl p-5">
      <div className="mb-6 flex items-center justify-between"><Logo />
        <button type="button" className="btn btn-sm" onClick={async () => { await api("/auth/logout", "POST"); router.push("/"); }}>Sign out</button></div>
      <PageHead title="Businesses on Slotwise" />
      {!data ? <Loading error={error} /> : (
        <>
          {data.readOnly && <div className="mb-3"><Alert tone="info" message="Demo view: read-only and limited to the sample businesses." /></div>}
          <p className="num mb-3">{data.tenants.length} businesses, {money(data.mrrCents)} monthly recurring revenue from active plans.</p>
          <Alert message={failure} />
          <div className="panel overflow-x-auto !p-0">
            <table className="table">
              <thead><tr><th>Business</th><th>Plan</th><th>Status</th><th>Team</th><th>Bookings, 30 days</th><th>Joined</th><th /></tr></thead>
              <tbody>
                {data.tenants.map((t: any) => (
                  <tr key={t.id}>
                    <td><Link className="font-semibold text-cobalt underline" href={`/b/${t.slug}`}>{t.name}</Link>{t.suspended && <span className="tag tag-failed ml-2">Suspended</span>}</td>
                    <td className="capitalize">{t.plan}</td><td><span className={`tag tag-${t.status}`}>{label(t.status)}</span></td>
                    <td>{t.staff}</td><td>{t.bookings}</td><td>{instant(t.createdAt)}</td>
                    <td>{!data.readOnly && <button type="button" className="btn btn-sm" onClick={async () => {
                      if (!confirm(`${t.suspended ? "Restore" : "Suspend"} ${t.name}?`)) return;
                      try { await api(`/platform/tenants/${t.id}/suspend`, "POST", { suspended: !t.suspended }); reload(); } catch (e) { setFailure(errorText(e)); }
                    }}>{t.suspended ? "Restore" : "Suspend"}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}
