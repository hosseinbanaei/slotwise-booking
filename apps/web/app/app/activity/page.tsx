"use client";
import { Loading, PageHead } from "@/components/ui";
import { useApi } from "@/lib/api";

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

export default function Activity() {
  const { data, error } = useApi<any[]>("/app/activity");
  return (
    <>
      <PageHead title="Activity" />
      {!data ? <Loading error={error} /> : (
        <div className="panel overflow-x-auto !p-0">
          <table className="table">
            <thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead>
            <tbody>{data.map((e) => <tr key={e.id}><td className="whitespace-nowrap">{when.format(new Date(e.createdAt))}</td><td>{e.actor}</td><td>{e.action.replace(/[._]/g, " ")}</td><td>{e.detail}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
