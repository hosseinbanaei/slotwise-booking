"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { errorText } from "@/lib/api";

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <Link href="/" className={`inline-flex items-center gap-2 font-display text-xl font-bold ${light ? "text-white" : ""}`}>
      <svg width="24" height="24" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill={light ? "#2c3757" : "#17203a"} />
        <rect x="7" y="7" width="18" height="5" rx="2" fill="#fff" />
        <rect x="11" y="14" width="14" height="5" rx="2" fill="#ffb020" />
        <rect x="7" y="21" width="18" height="5" rx="2" fill="#fff" />
      </svg>
      Slotwise
    </Link>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby={id}>
      <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3">
        <h2 id={id}>{title}</h2>
        <button type="button" className="btn btn-sm" onClick={() => ref.current?.close()}>Close</button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="field">{label}{children}{hint && <small>{hint}</small>}</label>;
}

export const Alert = ({ message, tone = "error" }: { message?: string; tone?: "error" | "info" | "good" }) =>
  message ? (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-sm font-medium ${tone === "error" ? "bg-[#fde5e7] text-[#97182a]" : tone === "good" ? "bg-[#dff3ea] text-[#076043]" : "bg-[#e4e9ff] text-[#1d38c9]"}`}>{message}</p>
  ) : null;

export const Loading = ({ error }: { error?: Error }) =>
  error ? <Alert message={error.message} /> : <p role="status" className="py-8 text-muted">Loading…</p>;

export const Empty = ({ title, children }: { title: string; children?: React.ReactNode }) => (
  <div className="panel py-10 text-center">
    <h3>{title}</h3>
    {children && <div className="mx-auto mt-2 max-w-sm text-sm text-muted">{children}</div>}
  </div>
);

/** A form that reports the server's message and blocks double submission. */
export function Form({ onSubmit, children, submit, className = "grid gap-4" }: {
  onSubmit: (data: FormData) => Promise<unknown>; children: React.ReactNode; submit: string; className?: string;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  return (
    <form className={className} onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      setError(undefined);
      try { await onSubmit(new FormData(event.currentTarget)); } catch (e) { setError(errorText(e)); }
      setBusy(false);
    }}>
      {children}
      <Alert message={error} />
      <button className="btn btn-primary" disabled={busy}>{busy ? "Working…" : submit}</button>
    </form>
  );
}

export const PageHead = ({ title, children }: { title: string; children?: React.ReactNode }) => (
  <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
    <h1>{title}</h1>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
);
