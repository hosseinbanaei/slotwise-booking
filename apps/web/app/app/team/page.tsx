"use client";
import { useState } from "react";
import { useMe } from "@/components/Shell";
import { Alert, Field, Form, Loading, Modal, PageHead } from "@/components/ui";
import { api, errorText, useApi } from "@/lib/api";
import { label, onColor } from "@/lib/format";
import type { Service, Staff } from "@/lib/types";

function Access({ staff }: { staff: Staff[] }) {
  const { data, error, reload } = useApi<any[]>("/app/team");
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState<string>();
  const [failure, setFailure] = useState<string>();
  return (
    <section className="mt-8" aria-labelledby="access">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="access">Who can sign in</h2>
        <button type="button" className="btn" onClick={() => { setLink(undefined); setInviting(true); }}>Invite someone</button>
      </div>
      <Alert message={failure} />
      {!data ? <Loading error={error} /> : (
        <div className="panel overflow-x-auto !p-0">
          <table className="table">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th /></tr></thead>
            <tbody>
              {data.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}{u.pending && <span className="tag ml-2">Invited</span>}</td><td>{u.email}</td><td>{label(u.role)}</td>
                  <td>{u.role !== "owner" && <button type="button" className="btn btn-sm btn-danger" onClick={async () => {
                    if (!confirm(`Remove ${u.name}'s access?`)) return;
                    try { await api(`/app/team/${u.id}`, "DELETE"); reload(); } catch (e) { setFailure(errorText(e)); }
                  }}>Remove access</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {inviting && (
        <Modal title="Invite someone" onClose={() => setInviting(false)}>
          {link ? (
            <div className="grid gap-3"><p>Invitation ready. It is emailed to them; you can also share this link, which works once for seven days.</p><input className="input" readOnly value={link} aria-label="Invitation link" onFocus={(e) => e.target.select()} /></div>
          ) : (
            <Form submit="Send invitation" onSubmit={async (f) => {
              const result = await api("/app/team", "POST", { name: f.get("name"), email: f.get("email"), role: f.get("role"), staffId: f.get("staffId") || undefined });
              setLink(result.link); reload();
            }}>
              <Field label="Name"><input className="input" name="name" required minLength={2} /></Field>
              <Field label="Email"><input className="input" name="email" type="email" required /></Field>
              <Field label="Role" hint="Administrators run everything except billing and access. Staff see their own diary."><select className="input" name="role"><option value="staff">Staff</option><option value="admin">Administrator</option></select></Field>
              <Field label="Their bookable profile (optional)"><select className="input" name="staffId"><option value="">None</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            </Form>
          )}
        </Modal>
      )}
    </section>
  );
}

export default function Team() {
  const { me } = useMe();
  const { data, error, reload } = useApi<Staff[]>("/app/staff");
  const services = useApi<Service[]>("/app/services").data?.filter((s) => s.active);
  const [editing, setEditing] = useState<Partial<Staff>>();
  return (
    <>
      <PageHead title="Team"><button type="button" className="btn btn-primary" onClick={() => setEditing({})}>Add team member</button></PageHead>
      {!data ? <Loading error={error} /> : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.map((s) => (
            <li key={s.id} className="panel flex items-start gap-3">
              <span aria-hidden="true" className="grid size-11 flex-none place-items-center rounded-lg font-display font-bold" style={{ background: s.color, color: onColor(s.color) }}>{s.name.split(" ").map((p) => p[0]).slice(-2).join("")}</span>
              <div className="min-w-0 flex-1">
                <h3>{s.name}</h3>
                <p className="text-sm text-muted">{s.title || "Team member"}{!s.active && ", not bookable"}</p>
                <p className="mt-1 text-sm">{services?.filter((x) => s.serviceIds.includes(x.id)).map((x) => x.name).join(", ") || "No services yet"}</p>
              </div>
              <button type="button" className="btn btn-sm" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}>Edit</button>
            </li>
          ))}
        </ul>
      )}
      {me.role === "owner" && data && <Access staff={data} />}
      {editing && services && (
        <Modal title={editing.id ? "Edit team member" : "Add team member"} onClose={() => setEditing(undefined)}>
          <Form submit="Save team member" onSubmit={async (f) => {
            await api(editing.id ? `/app/staff/${editing.id}` : "/app/staff", editing.id ? "PUT" : "POST",
              { name: f.get("name"), title: f.get("title"), color: f.get("color"), active: f.get("active") === "on", serviceIds: f.getAll("serviceIds") });
            reload(); setEditing(undefined);
          }}>
            <Field label="Name"><input className="input" name="name" required minLength={2} defaultValue={editing.name} /></Field>
            <Field label="Job title"><input className="input" name="title" maxLength={80} defaultValue={editing.title} /></Field>
            <Field label="Calendar colour"><input className="input" name="color" type="color" defaultValue={editing.color ?? "#2b4bf2"} /></Field>
            <fieldset className="grid gap-1 text-sm">
              <legend className="mb-1 font-semibold">Services they offer</legend>
              {services.map((x) => <label key={x.id} className="flex items-center gap-2"><input type="checkbox" name="serviceIds" value={x.id} defaultChecked={editing.serviceIds?.includes(x.id) ?? true} />{x.name}</label>)}
            </fieldset>
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="active" defaultChecked={editing.active ?? true} />Bookable</label>
          </Form>
        </Modal>
      )}
    </>
  );
}
