/** The parts of next/navigation the pages use, on the History API. */
import { useSyncExternalStore } from "react";

export function navigate(to: string, replace = false) {
  history[replace ? "replaceState" : "pushState"](null, "", to);
  dispatchEvent(new PopStateEvent("popstate"));
  scrollTo(0, 0);
}
const router = { push: (to: string) => navigate(to), replace: (to: string) => navigate(to, true) };
export const useRouter = () => router;

const subscribe = (listener: () => void) => (addEventListener("popstate", listener), () => removeEventListener("popstate", listener));
export const usePathname = () => useSyncExternalStore(subscribe, () => location.pathname);
