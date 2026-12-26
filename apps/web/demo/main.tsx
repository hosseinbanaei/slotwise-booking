import { reset } from "./client";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/instrument-sans";
import "../app/globals.css";
import { useEffect, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { Shell } from "@/components/Shell";
import Home from "@/app/page";
import NotFound from "@/app/not-found";
import Demo from "@/app/demo/page";
import Login from "@/app/login/page";
import Forgot from "@/app/forgot/page";
import Signup from "@/app/signup/page";
import Platform from "@/app/platform/page";
import Booking from "@/app/b/[slug]/page";
import Manage from "@/app/manage/[token]/page";
import Portal from "@/app/portal/[token]/page";
import Reset from "@/app/reset/[token]/page";
import Today from "@/app/app/page";
import Activity from "@/app/app/activity/page";
import Availability from "@/app/app/availability/page";
import Billing from "@/app/app/billing/page";
import Bookings from "@/app/app/bookings/page";
import Calendar from "@/app/app/calendar/page";
import Customers from "@/app/app/customers/page";
import Services from "@/app/app/services/page";
import Settings from "@/app/app/settings/page";
import Team from "@/app/app/team/page";
import Welcome from "@/app/app/welcome/page";
import { navigate, usePathname } from "./next-navigation";

const ApiDocs = () => (
  <main className="mx-auto max-w-md px-5 py-16">
    <h1>API reference</h1>
    <p className="mt-3 text-muted">This browser demo has no server, so there is no live API reference. The server deployment publishes it at this address.</p>
  </main>
);

const PAGES: Record<string, ComponentType> = {
  "/": Home, "/demo": Demo, "/login": Login, "/forgot": Forgot, "/signup": Signup, "/platform": Platform, "/api/docs": ApiDocs,
};
const WORKSPACE: Record<string, ComponentType> = {
  "": Today, activity: Activity, availability: Availability, billing: Billing, bookings: Bookings, calendar: Calendar,
  customers: Customers, services: Services, settings: Settings, team: Team, welcome: Welcome,
};
const DYNAMIC: Record<string, [string, ComponentType<any>]> = {
  b: ["slug", Booking], manage: ["token", Manage], portal: ["token", Portal], reset: ["token", Reset],
};
// The pages read their parameters with use(), which needs the same promise on every render.
const resolved = new Map<string, Promise<Record<string, string>>>();

function Page() {
  const path = usePathname().replace(/\/+$/, "") || "/";
  const [, first = "", second = ""] = path.split("/");
  if (first === "app") {
    const Screen = WORKSPACE[second];
    return Screen ? <Shell><Screen /></Shell> : <NotFound />;
  }
  if (PAGES[path]) {
    const Screen = PAGES[path];
    return <Screen />;
  }
  if (DYNAMIC[first] && second) {
    const [name, Screen] = DYNAMIC[first];
    if (!resolved.has(path)) resolved.set(path, Promise.resolve({ [name]: decodeURIComponent(second) }));
    return <Screen key={path} params={resolved.get(path)!} />;
  }
  return <NotFound />;
}

function App() {
  useEffect(() => {
    const follow = (event: MouseEvent) => {
      const link = (event.target as Element).closest("a[href]") as HTMLAnchorElement | null;
      if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (link.target || link.download || link.origin !== location.origin || link.getAttribute("href")!.startsWith("#")) return;
      event.preventDefault();
      navigate(link.pathname + link.search + link.hash);
    };
    document.addEventListener("click", follow);
    return () => document.removeEventListener("click", follow);
  }, []);
  return (
    <>
      <p className="bg-ink px-4 py-1.5 text-center text-sm text-white">
        Browser demo: the backend is simulated on your device. Nothing is charged or sent.{" "}
        <button type="button" onClick={reset} className="cursor-pointer font-semibold underline">Reset demo</button>
      </p>
      <Page />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
