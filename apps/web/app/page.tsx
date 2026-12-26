import Link from "next/link";
import { DayBoard } from "@/components/DayBoard";
import { Pricing } from "@/components/Pricing";
import { Logo } from "@/components/ui";

const WORK = [
  ["The same time is never sold twice", "Fifty people can tap 10:00 in the same second. One gets it, the rest are shown what is still free. The rule is enforced where the bookings are stored, not just on screen."],
  ["Clean-up time is part of the booking", "Give a colour 15 minutes to wash out or a room 20 to reset. Buffers are blocked automatically and never shown to customers as free."],
  ["Customers book without an account", "They pick a service, a person and a time on your page, then use a private link to move or cancel within your rules."],
  ["Everyone sees what their job needs", "Owners handle billing. Managers run the diary. Each team member sees their own day and clients, and nothing else."],
  ["Clocks and time zones are handled", "Each location keeps its own time zone, including the two nights a year the clocks change."],
];
const EXAMPLES = [
  ["marigold-salon", "Marigold & Co.", "A New York salon with four chairs", "#b4386a"],
  ["northside-physio", "Northside Physio", "Two physiotherapy clinics in Manchester", "#0b6e99"],
  ["stillwater-wellness", "Stillwater Studio", "Massage and breathwork in Berlin", "#2f7d5c"],
];

export default function Home() {
  return (
    <>
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4">
        <Logo />
        <nav aria-label="Main" className="flex items-center gap-2 sm:gap-5">
          <a href="#pricing" className="hidden font-semibold sm:block">Pricing</a>
          <Link href="/login" className="font-semibold">Sign in</Link>
          <Link href="/demo" className="btn btn-sm btn-primary">Open the demo</Link>
        </nav>
      </header>
      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-20 pt-8 lg:grid-cols-[1.15fr_1fr] lg:pt-14">
          <div>
            <h1 className="!text-[clamp(2.5rem,5vw,3.75rem)] !leading-[1.02]">A full diary without the double bookings</h1>
            <p className="mt-6 max-w-[48ch] text-lg text-muted">Slotwise is online booking and a shared team calendar for clinics, salons and studios. Your customers choose a time that is really free, and your team sees it at once.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/demo" className="btn btn-primary">Explore a demo business</Link>
              <Link href="/signup" className="btn">Start a 14-day trial</Link>
            </div>
            <p className="mt-3 text-sm text-muted">No card needed for the demo or the trial.</p>
          </div>
          <DayBoard />
        </section>

        <section aria-labelledby="work" className="bg-ink text-white">
          <div className="mx-auto max-w-6xl px-5 py-20">
            <h2 id="work" className="max-w-xl !text-4xl">Built for the way appointment businesses run</h2>
            <dl className="mt-10 divide-y divide-white/15">
              {WORK.map(([title, text]) => (
                <div key={title} className="grid gap-2 py-6 md:grid-cols-[1fr_1.3fr] md:gap-10">
                  <dt className="font-display text-xl font-semibold">{title}</dt>
                  <dd className="max-w-[62ch] text-white/75">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="examples" className="mx-auto max-w-6xl px-5 py-20">
          <h2 id="examples" className="!text-3xl">Book as a customer would</h2>
          <p className="mt-3 max-w-[60ch] text-muted">Three sample businesses run on Slotwise here. Their data is made up and resets every day.</p>
          <ul className="mt-8 grid gap-4 md:grid-cols-3">
            {EXAMPLES.map(([slug, name, about, color]) => (
              <li key={slug}>
                <Link href={`/b/${slug}`} className="block h-full overflow-hidden rounded-xl border border-line bg-white transition-colors hover:border-ink">
                  <span className="block h-2" style={{ background: color }} />
                  <span className="block p-5">
                    <span className="block font-display text-xl font-semibold">{name}</span>
                    <span className="mt-1 block text-muted">{about}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section id="pricing" aria-labelledby="pricing-title" className="mx-auto max-w-6xl px-5 pb-20">
          <h2 id="pricing-title" className="!text-3xl">One price per business</h2>
          <p className="mb-8 mt-3 max-w-[60ch] text-muted">Every plan includes the booking page, the calendar, reminders of changes by email and unlimited customers. The trial runs on Studio.</p>
          <Pricing />
        </section>
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-8 text-sm text-muted">
          <Logo />
          <p>Booking software for people who work by appointment.</p>
          <a href="/api/docs" className="font-semibold text-ink">API reference</a>
        </div>
      </footer>
    </>
  );
}
