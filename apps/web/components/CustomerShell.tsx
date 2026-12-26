import { onColor } from "@/lib/format";

/** Customer pages carry the business's brand, not ours. */
export function CustomerShell({ name, accent, note, children }: { name: string; accent: string; note?: string; children: React.ReactNode }) {
  return (
    <div style={{ "--accent": accent, "--on-accent": onColor(accent) } as React.CSSProperties}>
      <header className="bg-[var(--accent)] text-[var(--on-accent)]">
        <div className="mx-auto max-w-3xl px-5 py-7">
          <h1 className="!text-3xl">{name}</h1>
          {note && <p className="mt-1 max-w-[60ch]">{note}</p>}
        </div>
      </header>
      <main className="mx-auto max-w-3xl p-4 sm:p-5">{children}</main>
      <footer className="mx-auto max-w-3xl px-5 py-6 text-sm text-muted">Booking by <a href="/" className="font-semibold text-ink">Slotwise</a></footer>
    </div>
  );
}
