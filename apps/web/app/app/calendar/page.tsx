"use client";
import { useEffect, useState } from "react";
import { AppointmentDialog, NewBookingDialog } from "@/components/AppointmentDialogs";
import { useMe } from "@/components/Shell";
import { Alert, Loading, PageHead } from "@/components/ui";
import { api, errorText, useApi } from "@/lib/api";
import { addDays, addMonths, clock, day, today, weekStart } from "@/lib/format";
import type { Appointment, Location, Staff } from "@/lib/types";

const PX = 1.2; // pixels per minute
type View = "day" | "week" | "month";
interface Column { key: string; title: string; date: string; staffId?: string; items: Appointment[] }

/** Splits overlapping visits (different people in one day column) into side-by-side lanes. */
function lanes(items: Appointment[]) {
  const ends: number[] = [];
  const placed = [...items].sort((a, b) => a.startMin - b.startMin).map((a) => {
    let lane = ends.findIndex((end) => end <= a.startMin - a.bufferBeforeMin);
    if (lane < 0) lane = ends.length;
    ends[lane] = a.startMin + a.durationMin + a.bufferAfterMin;
    return { a, lane };
  });
  return { placed, count: Math.max(1, ends.length) };
}

export default function Calendar() {
  const { me } = useMe();
  const [view, setView] = useState<View>("day");
  const [date, setDate] = useState(today);
  const [locationId, setLocationId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [open, setOpen] = useState<Appointment>();
  const [creating, setCreating] = useState<{ date: string; time?: string; staffId?: string }>();
  const [failure, setFailure] = useState<string>();

  const monthStart = `${date.slice(0, 7)}-01`;
  const from = view === "day" ? date : view === "week" ? weekStart(date) : weekStart(monthStart);
  const to = view === "day" ? date : view === "week" ? addDays(from, 6) : addDays(from, 41);
  const staff = useApi<Staff[]>("/app/staff").data?.filter((s) => s.active && (me.role !== "staff" || s.id === me.staffId));
  const locations = useApi<Location[]>("/app/locations").data?.filter((l) => l.active);
  const { data, error, reload } = useApi<Appointment[]>(`/app/appointments?from=${from}&to=${to}&limit=1000${locationId ? `&locationId=${locationId}` : ""}${staffId ? `&staffId=${staffId}` : ""}`);
  const [last, setLast] = useState<Appointment[]>();
  useEffect(() => { if (data) setLast(data); }, [data]);
  const items = (data ?? last)?.filter((a) => a.status !== "cancelled" && a.date >= from && a.date <= to);

  useEffect(() => {
    const events = new EventSource("/api/app/events");
    events.addEventListener("appointments", reload);
    return () => events.close();
  }, [reload]);

  const step = (n: number) => setDate(view === "month" ? addMonths(date, n) : addDays(date, n * (view === "week" ? 7 : 1)));
  const move = async (id: string, target: { date: string; time: string; staffId?: string }) => {
    setFailure(undefined);
    try { await api(`/app/appointments/${id}`, "PATCH", { move: target }); } catch (e) { setFailure(errorText(e)); }
    reload();
  };
  const title = view === "month" ? day(monthStart, { month: "long", year: "numeric" })
    : view === "week" ? `${day(from, { day: "numeric", month: "short" })} to ${day(to, { day: "numeric", month: "short" })}`
    : day(date, { weekday: "long", day: "numeric", month: "long" });

  return (
    <>
      <PageHead title="Calendar">
        <button type="button" className="btn btn-primary" onClick={() => setCreating({ date })}>New booking</button>
      </PageHead>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="View" className="flex gap-1">
          {(["day", "week", "month"] as View[]).map((v) => <button key={v} type="button" className="slot !min-h-8 px-3 text-sm capitalize" aria-pressed={view === v} onClick={() => setView(v)}>{v}</button>)}
        </div>
        <button type="button" className="btn btn-sm" onClick={() => step(-1)}>Previous</button>
        <button type="button" className="btn btn-sm" onClick={() => setDate(today())}>Today</button>
        <button type="button" className="btn btn-sm" onClick={() => step(1)}>Next</button>
        <h2 className="mr-auto px-1" aria-live="polite">{title}</h2>
        {locations && locations.length > 1 && (
          <select aria-label="Location" className="input !w-auto" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">All locations</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        )}
        {me.role !== "staff" && (
          <select aria-label="Team member" className="input !w-auto" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">Everyone</option>{staff?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
      </div>
      <Alert message={failure} />

      {!items || !staff ? <Loading error={error} /> : view === "month" ? (
        <div className="mt-3 grid grid-cols-7 overflow-hidden rounded-xl border border-line bg-white">
          {Array.from({ length: 7 }, (_, i) => <div key={i} className="border-b border-line p-2 text-xs font-semibold text-muted">{day(addDays(from, i), { weekday: "short" })}</div>)}
          {Array.from({ length: 42 }, (_, i) => addDays(from, i)).map((d) => {
            const list = items.filter((a) => a.date === d);
            return (
              <button key={d} type="button" onClick={() => { setDate(d); setView("day"); }} aria-label={`${day(d)}: ${list.length} bookings`}
                className={`min-h-16 cursor-pointer border-b border-r border-line p-1.5 text-left align-top hover:bg-paper sm:min-h-28 ${d.slice(0, 7) === date.slice(0, 7) ? "" : "text-muted/60"}`}>
                <span className={`num inline-block rounded-md px-1 text-sm font-semibold ${d === today() ? "bg-ink text-white" : ""}`}>{Number(d.slice(8))}</span>
                <span className="hidden sm:block">
                  {list.slice(0, 3).map((a) => <span key={a.id} className="mt-1 flex items-center gap-1 truncate text-xs"><span className="swatch" style={{ background: a.service.color }} />{a.time} {a.customer.name}</span>)}
                  {list.length > 3 && <span className="text-xs text-muted">{list.length - 3} more</span>}
                </span>
                {list.length > 0 && <span className="num mt-1 block text-xs font-semibold sm:hidden">{list.length}</span>}
              </button>
            );
          })}
        </div>
      ) : (
        <Grid columns={view === "day"
          ? staff.filter((s) => !staffId || s.id === staffId).map((s) => ({ key: s.id, title: s.name, date, staffId: s.id, items: items.filter((a) => a.staff.id === s.id) }))
          : Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => ({ key: d, title: day(d, { weekday: "short", day: "numeric" }), date: d, items: items.filter((a) => a.date === d) }))}
          onOpen={setOpen} onCreate={setCreating} onMove={move} />
      )}
      {view !== "month" && <p className="mt-2 text-sm text-muted">Select an empty space to book it. Drag a visit to move it, or open it to reschedule with the keyboard.</p>}
      {open && <AppointmentDialog appointment={open} onClose={() => setOpen(undefined)} onChanged={reload} />}
      {creating && <NewBookingDialog preset={creating} onClose={() => setCreating(undefined)} onCreated={reload} />}
    </>
  );
}

function Grid({ columns, onOpen, onCreate, onMove }: {
  columns: Column[]; onOpen: (a: Appointment) => void;
  onCreate: (p: { date: string; time: string; staffId?: string }) => void;
  onMove: (id: string, target: { date: string; time: string; staffId?: string }) => void;
}) {
  const all = columns.flatMap((c) => c.items);
  const first = Math.floor(Math.min(9 * 60, ...all.map((a) => a.startMin - a.bufferBeforeMin)) / 60) * 60;
  const last = Math.ceil(Math.max(18 * 60, ...all.map((a) => a.startMin + a.durationMin + a.bufferAfterMin)) / 60) * 60;
  const height = (last - first) * PX;
  /** The quarter hour under the pointer. */
  const minuteAt = (event: React.MouseEvent<HTMLElement>, offset = 0) =>
    Math.max(0, Math.min(1425, Math.round((first + (event.clientY - event.currentTarget.getBoundingClientRect().top) / PX - offset) / 15) * 15));

  return (
    <div role="region" aria-label="Calendar grid" tabIndex={0} className="mt-3 overflow-x-auto rounded-xl border border-line bg-white">
      <div className="grid" style={{ gridTemplateColumns: `3.5rem ${columns.map((c) => `minmax(${Math.max(9, lanes(c.items).count * 5.5)}rem, 1fr)`).join(" ")}` }}>
        <span className="sticky left-0 z-10 border-b border-line bg-white" />
        {columns.map((c) => <div key={c.key} className="truncate border-b border-l border-line px-2 py-2 text-sm font-semibold">{c.title}</div>)}
        <div aria-hidden="true" className="sticky left-0 z-10 bg-white" style={{ height }}>
          {Array.from({ length: (last - first) / 60 }, (_, i) => <time key={i} className="absolute right-2 text-xs text-muted" style={{ top: i * 60 * PX + 2 }}>{clock(first + i * 60)}</time>)}
        </div>
        {columns.map((column) => {
          const { placed, count } = lanes(column.items);
          return (
            <div key={column.key} data-testid="calendar-column" className="relative cursor-copy border-l border-line" style={{ height, backgroundImage: `repeating-linear-gradient(#dde0eb 0 1px, transparent 1px ${60 * PX}px)` }}
              onClick={(e) => e.target === e.currentTarget && onCreate({ date: column.date, time: clock(minuteAt(e)), staffId: column.staffId })}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const { id, grab } = JSON.parse(e.dataTransfer.getData("text/plain") || "{}");
                if (id) onMove(id, { date: column.date, time: clock(minuteAt(e, grab)), staffId: column.staffId });
              }}>
              {placed.map(({ a, lane }) => (
                <div key={a.id} className="pointer-events-none absolute flex flex-col px-0.5" style={{ top: (a.startMin - a.bufferBeforeMin - first) * PX, left: `${(lane / count) * 100}%`, width: `${100 / count}%` }}>
                  <div className="hatch" style={{ height: a.bufferBeforeMin * PX }} />
                  <button type="button" draggable={a.status === "pending" || a.status === "confirmed"} onClick={() => onOpen(a)}
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", JSON.stringify({ id: a.id, grab: (e.clientY - e.currentTarget.getBoundingClientRect().top) / PX }))}
                    aria-label={`${a.time}, ${a.service.name}, ${a.customer.name}, with ${a.staff.name}, ${a.status}`}
                    className="pointer-events-auto block cursor-pointer overflow-hidden rounded-md border-l-4 px-1.5 text-left text-xs leading-tight"
                    style={{ height: Math.max(a.durationMin * PX, 20), borderColor: a.service.color, background: a.status === "pending" ? "#fff0cf" : `color-mix(in srgb, ${a.service.color} 14%, white)` }}>
                    <span className="block truncate font-semibold"><time>{a.time}</time> {a.customer.name}</span>
                    {a.durationMin >= 30 && <span className="block truncate">{a.service.name}</span>}
                  </button>
                  <div className="hatch rounded-b-md" style={{ height: a.bufferAfterMin * PX }} />
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
