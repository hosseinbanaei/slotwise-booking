"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect } from "react";
import { api, useApi } from "@/lib/api";
import { browserDemo } from "@/lib/demo";
import type { Me } from "@/lib/types";
import { label } from "@/lib/format";
import { Alert, Loading, Logo } from "./ui";

const MeContext = createContext<{ me: Me; reload: () => void } | null>(null);
export const useMe = () => useContext(MeContext)!;

const NAV: [href: string, text: string, roles: string][] = [
  ["/app", "Today", "owner admin staff"],
  ["/app/calendar", "Calendar", "owner admin staff"],
  ["/app/bookings", "Bookings", "owner admin staff"],
  ["/app/customers", "Customers", "owner admin staff"],
  ["/app/services", "Services", "owner admin"],
  ["/app/team", "Team", "owner admin"],
  ["/app/availability", "Hours and time off", "owner admin staff"],
  ["/app/settings", "Settings", "owner admin"],
  ["/app/billing", "Subscription", "owner"],
  ["/app/activity", "Activity", "owner admin"],
];

export function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const { data: me, error, reload } = useApi<Me>("/auth/me");

  useEffect(() => {
    if (error?.status === 401) router.replace("/login");
    else if (me && !me.tenantId) router.replace(me.isPlatformAdmin ? "/platform" : "/login");
  }, [error, me, router]);

  if (!me?.tenant || !me.role) return <main className="p-6"><Loading error={error} /></main>;
  const signOut = async () => { await api("/auth/logout", "POST"); router.push("/"); };
  const dead = me.tenant.status === "expired" || me.tenant.status === "canceled";

  return (
    <MeContext.Provider value={{ me, reload }}>
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-white focus:p-3">Skip to content</a>
      <div className="min-h-screen lg:grid lg:grid-cols-[15rem_1fr]">
        <aside className="bg-ink text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto">
          <div className="flex items-center justify-between gap-3 px-4 py-4">
            <Logo light />
            <button type="button" onClick={signOut} className="cursor-pointer text-sm font-semibold text-white/80 lg:hidden">Sign out</button>
          </div>
          <div className="px-4 pb-3">
            <select aria-label="Workspace" className="w-full rounded-lg border border-white/20 bg-ink px-2 py-2 text-sm font-semibold" value={me.tenantId!}
              onChange={async (e) => { await api("/auth/switch", "POST", { tenantId: e.target.value }); location.assign("/app"); }}>
              {me.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </div>
          <nav aria-label="Workspace" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible">
            {NAV.filter(([, , roles]) => roles.includes(me.role!)).map(([href, text]) => (
              <Link key={href} href={href} aria-current={path === href ? "page" : undefined}
                className={`whitespace-nowrap rounded-lg px-3 py-2 text-[.93rem] font-semibold ${path === href ? "bg-white text-ink" : "text-white/80 hover:bg-white/10"}`}>{text}</Link>
            ))}
          </nav>
          <div className="mt-auto hidden border-t border-white/15 p-4 text-sm lg:block">
            <p className="font-semibold">{me.name}</p>
            <p className="text-white/70">{label(me.role)}</p>
            <div className="mt-3 flex flex-wrap gap-4 font-semibold text-white/85">
              <Link href={`/b/${me.tenant.slug}`}>Booking page</Link>
              <button type="button" onClick={signOut} className="cursor-pointer">Sign out</button>
            </div>
          </div>
        </aside>
        <main id="content" className="min-w-0 p-4 sm:p-7">
          {me.isDemo && <div className="mb-4"><Alert tone="info" message={`Demo workspace: ${browserDemo ? "your own copy" : "shared with other visitors"}, payments simulated, reset daily.`} /></div>}
          {dead && <div className="mb-4"><Alert message={`Your ${me.tenant.status === "expired" ? "trial has ended" : "subscription is canceled"}. Online booking is paused until you choose a plan under Subscription.`} /></div>}
          {children}
        </main>
      </div>
    </MeContext.Provider>
  );
}
