"use client";
import { useState } from "react";
import { useMe } from "@/components/Shell";
import { Alert, Field, Form, Loading, Modal, PageHead } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import type { Location } from "@/lib/types";

export default function Settings() {
  const { me, reload: reloadMe } = useMe();
  const settings = useApi<any>("/app/settings");
  const locations = useApi<Location[]>("/app/locations");
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState<Partial<Location>>();
  const s = settings.data;
  if (!s || !locations.data) return <Loading error={settings.error} />;
  const num = (name: string, text: string, hint: string) => (
    <Field label={text} hint={hint}><input className="input" type="number" name={name} min={0} required defaultValue={s[name]} /></Field>
  );
  return (
    <>
      <PageHead title="Settings" />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <section className="panel">
          <h2 className="mb-3">Business and booking rules</h2>
          <Form submit="Save settings" onSubmit={async (f) => {
            const v = Object.fromEntries(f);
            await api("/app/settings", "PATCH", { name: v.name, description: v.description, accent: v.accent, currency: v.currency, autoConfirm: v.autoConfirm === "on",
              slotStepMin: Number(v.slotStepMin), minNoticeMin: Number(v.minNoticeMin), maxAdvanceDays: Number(v.maxAdvanceDays), cancelCutoffMin: Number(v.cancelCutoffMin) });
            setSaved(true); reloadMe();
          }}>
            <Field label="Business name"><input className="input" name="name" required defaultValue={s.name} /></Field>
            <Field label="Short description" hint="Shown on your booking page."><textarea className="input" name="description" rows={2} maxLength={500} defaultValue={s.description} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Brand colour" hint="Studio plan and above."><input className="input" type="color" name="accent" defaultValue={s.accent} /></Field>
              <Field label="Currency"><select className="input" name="currency" defaultValue={s.currency}>{["USD", "EUR", "GBP", "CAD", "AUD", "CHF", "SEK", "AED"].map((c) => <option key={c}>{c}</option>)}</select></Field>
              <Field label="Offer times every"><select className="input" name="slotStepMin" defaultValue={s.slotStepMin}>{[5, 10, 15, 20, 30, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></Field>
              {num("minNoticeMin", "Minimum notice (minutes)", "How late someone can book.")}
              {num("maxAdvanceDays", "Book ahead (days)", "How far the calendar is open.")}
              {num("cancelCutoffMin", "Change cut-off (minutes)", "Online changes stop this long before a visit.")}
            </div>
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="autoConfirm" defaultChecked={s.autoConfirm} />Confirm online bookings automatically</label>
          </Form>
          {saved && <div className="mt-3"><Alert tone="good" message="Settings saved." /></div>}
          <p className="mt-4 text-sm">Your booking page: <a className="font-semibold text-cobalt underline" href={`/b/${me.tenant!.slug}`}>/b/{me.tenant!.slug}</a></p>
        </section>
        <section className="panel">
          <div className="mb-3 flex items-center justify-between"><h2>Locations</h2><button type="button" className="btn btn-sm" onClick={() => setEditing({})}>Add location</button></div>
          <ul className="divide-y divide-line">
            {locations.data.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 py-3">
                <span><span className="font-semibold">{l.name}</span>{!l.active && <span className="tag ml-2">Closed</span>}<span className="block text-sm text-muted">{l.address || "No address"}, {l.timezone}</span></span>
                <button type="button" className="btn btn-sm" aria-label={`Edit ${l.name}`} onClick={() => setEditing(l)}>Edit</button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {editing && (
        <Modal title={editing.id ? "Edit location" : "Add location"} onClose={() => setEditing(undefined)}>
          <Form submit="Save location" onSubmit={async (f) => {
            await api(editing.id ? `/app/locations/${editing.id}` : "/app/locations", editing.id ? "PUT" : "POST", { ...Object.fromEntries(f), active: f.get("active") === "on" });
            locations.reload(); setEditing(undefined);
          }}>
            <Field label="Name"><input className="input" name="name" required minLength={2} defaultValue={editing.name} /></Field>
            <Field label="Address"><input className="input" name="address" maxLength={200} defaultValue={editing.address} /></Field>
            <Field label="Phone"><input className="input" name="phone" type="tel" defaultValue={editing.phone} /></Field>
            <Field label="Time zone"><select className="input" name="timezone" defaultValue={editing.timezone ?? locations.data![0]?.timezone}>{Intl.supportedValuesOf("timeZone").concat("UTC").map((z) => <option key={z}>{z}</option>)}</select></Field>
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="active" defaultChecked={editing.active ?? true} />Open for bookings</label>
          </Form>
        </Modal>
      )}
    </>
  );
}
