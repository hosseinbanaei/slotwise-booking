"use client";
import { useState } from "react";
import { useMe } from "@/components/Shell";
import { Empty, Field, Form, Loading, Modal, PageHead } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { day, instant, label, money } from "@/lib/format";

function Fields({ value }: { value?: any }) {
  return (
    <>
      <Field label="Name"><input className="input" name="name" required minLength={2} defaultValue={value?.name} /></Field>
      <Field label="Email"><input className="input" name="email" type="email" defaultValue={value?.email ?? ""} /></Field>
      <Field label="Phone"><input className="input" name="phone" type="tel" defaultValue={value?.phone} /></Field>
      <Field label="Notes" hint="Only your team sees these."><textarea className="input" name="notes" rows={3} maxLength={1000} defaultValue={value?.notes} /></Field>
    </>
  );
}
const body = (form: FormData) => ({ ...Object.fromEntries(form), email: form.get("email") || null });

function Detail({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const { me } = useMe();
  const { data, error } = useApi<any>(`/app/customers/${id}`);
  return (
    <Modal title={data?.name ?? "Customer"} onClose={onClose}>
      {!data ? <Loading error={error} /> : (
        <>
          {me.role === "staff"
            ? <p className="text-sm">{[data.email, data.phone, data.notes].filter(Boolean).join(", ")}</p>
            : <Form submit="Save customer" onSubmit={async (f) => { await api(`/app/customers/${id}`, "PUT", body(f)); onSaved(); onClose(); }}><Fields value={data} /></Form>}
          <h3 className="mb-2 mt-6">Visit history</h3>
          <ul className="divide-y divide-line text-sm">
            {data.appointments.map((a: any) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                <span>{day(a.date, { day: "numeric", month: "short", year: "numeric" })}, {a.service.name} with {a.staff.name}</span>
                <span className={`tag tag-${a.status}`}>{label(a.status)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}

export default function Customers() {
  const { me } = useMe();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string>();
  const [adding, setAdding] = useState(false);
  const { data, error, reload } = useApi<any[]>(`/app/customers?q=${encodeURIComponent(search)}`);
  return (
    <>
      <PageHead title="Customers">{me.role !== "staff" && <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add customer</button>}</PageHead>
      <input aria-label="Search customers" type="search" className="input mb-3 !w-72 max-w-full" placeholder="Name, email or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
      {!data ? <Loading error={error} /> : data.length === 0 ? <Empty title="No customers found">People appear here after their first booking.</Empty> : (
        <div className="panel overflow-x-auto !p-0">
          <table className="table">
            <thead><tr><th>Name</th><th>Contact</th><th>Visits</th><th>Spent</th><th>Last visit</th><th>Next visit</th></tr></thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id}>
                  <td><button type="button" className="cursor-pointer font-semibold text-cobalt underline" onClick={() => setOpen(c.id)}>{c.name}</button></td>
                  <td>{c.email ?? c.phone}</td><td>{c.visits}</td><td>{money(c.spentCents, me.tenant!.currency)}</td>
                  <td>{c.lastVisit ? instant(c.lastVisit) : "None yet"}</td><td>{c.nextVisit ? instant(c.nextVisit) : "None"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <Detail id={open} onClose={() => setOpen(undefined)} onSaved={reload} />}
      {adding && (
        <Modal title="Add customer" onClose={() => setAdding(false)}>
          <Form submit="Add customer" onSubmit={async (f) => { await api("/app/customers", "POST", body(f)); reload(); setAdding(false); }}><Fields /></Form>
        </Modal>
      )}
    </>
  );
}
