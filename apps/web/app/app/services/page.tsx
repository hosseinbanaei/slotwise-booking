"use client";
import { useState } from "react";
import { useMe } from "@/components/Shell";
import { Empty, Field, Form, Loading, Modal, PageHead } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { duration, money } from "@/lib/format";
import type { Service, Staff } from "@/lib/types";

export default function Services() {
  const { me } = useMe();
  const { data, error, reload } = useApi<Service[]>("/app/services");
  const staff = useApi<Staff[]>("/app/staff").data;
  const [editing, setEditing] = useState<Partial<Service>>();
  const currency = me.tenant!.currency;
  return (
    <>
      <PageHead title="Services and prices"><button type="button" className="btn btn-primary" onClick={() => setEditing({})}>Add service</button></PageHead>
      {!data ? <Loading error={error} /> : data.length === 0 ? <Empty title="No services yet">Add what customers can book, with its length and price.</Empty> : (
        <div className="panel overflow-x-auto !p-0">
          <table className="table">
            <thead><tr><th>Service</th><th>Length</th><th>Buffer before and after</th><th>Price</th><th>Offered by</th><th /></tr></thead>
            <tbody>
              {data.map((s) => (
                <tr key={s.id} className={s.active ? "" : "text-muted"}>
                  <td><span className="swatch mr-2" style={{ background: s.color }} /><span className="font-semibold">{s.name}</span>{!s.active && <span className="tag ml-2">Hidden</span>}</td>
                  <td>{duration(s.durationMin)}</td><td>{s.bufferBeforeMin} and {s.bufferAfterMin} min</td><td>{money(s.priceCents, currency)}</td>
                  <td>{staff?.filter((p) => s.staffIds.includes(p.id)).map((p) => p.name).join(", ") || "Nobody yet"}</td>
                  <td><button type="button" className="btn btn-sm" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && staff && (
        <Modal title={editing.id ? "Edit service" : "Add service"} onClose={() => setEditing(undefined)}>
          <Form submit="Save service" onSubmit={async (f) => {
            await api(editing.id ? `/app/services/${editing.id}` : "/app/services", editing.id ? "PUT" : "POST", {
              name: f.get("name"), description: f.get("description"), color: f.get("color"), active: f.get("active") === "on",
              durationMin: Number(f.get("durationMin")), bufferBeforeMin: Number(f.get("bufferBeforeMin")), bufferAfterMin: Number(f.get("bufferAfterMin")),
              priceCents: Math.round(Number(f.get("price")) * 100), staffIds: f.getAll("staffIds"),
            });
            reload(); setEditing(undefined);
          }}>
            <Field label="Name"><input className="input" name="name" required minLength={2} defaultValue={editing.name} /></Field>
            <Field label="Description"><input className="input" name="description" maxLength={300} defaultValue={editing.description} /></Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Length (minutes)"><input className="input" name="durationMin" type="number" min={5} max={720} step={5} required defaultValue={editing.durationMin ?? 45} /></Field>
              <Field label={`Price (${currency})`}><input className="input" name="price" type="number" min={0} step="0.01" required defaultValue={(editing.priceCents ?? 0) / 100} /></Field>
              <Field label="Buffer before (min)"><input className="input" name="bufferBeforeMin" type="number" min={0} max={240} defaultValue={editing.bufferBeforeMin ?? 0} /></Field>
              <Field label="Buffer after (min)"><input className="input" name="bufferAfterMin" type="number" min={0} max={240} defaultValue={editing.bufferAfterMin ?? 0} /></Field>
            </div>
            <Field label="Calendar colour"><input className="input" name="color" type="color" defaultValue={editing.color ?? "#2b4bf2"} /></Field>
            <fieldset className="grid gap-1 text-sm">
              <legend className="mb-1 font-semibold">Offered by</legend>
              {staff.filter((p) => p.active).map((p) => <label key={p.id} className="flex items-center gap-2"><input type="checkbox" name="staffIds" value={p.id} defaultChecked={editing.staffIds?.includes(p.id) ?? true} />{p.name}</label>)}
            </fieldset>
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="active" defaultChecked={editing.active ?? true} />Customers can book this</label>
          </Form>
        </Modal>
      )}
    </>
  );
}
