/**
 * Replaces the network for /api with the worker. The session token the server would keep in a cookie
 * is kept in localStorage.
 */
const TOKEN = "slotwise-demo-session";
const RESET = "slotwise-demo-reset";

const worker = new Worker(new URL("./backend/worker.ts", import.meta.url), { type: "module" });
worker.postMessage({ reset: localStorage.getItem(RESET) === "1" });

const waiting = new Map<number, (response: Response) => void>();
let next = 0;
worker.onmessage = ({ data }) => {
  // Cleared only once done, so leaving the page half way through resets again next time.
  if (data.started) return localStorage.removeItem(RESET);
  if (data.token) localStorage.setItem(TOKEN, data.token);
  else localStorage.removeItem(TOKEN);
  const empty = data.body === undefined;
  waiting.get(data.id)?.(new Response(empty ? null : JSON.stringify(data.body), { status: data.status }));
  waiting.delete(data.id);
};

const network = window.fetch.bind(window);
window.fetch = (input, init) => {
  if (typeof input !== "string" || !input.startsWith("/api/")) return network(input, init);
  return new Promise((resolve) => {
    const id = next++;
    waiting.set(id, resolve);
    worker.postMessage({ id, path: input, method: init?.method ?? "GET", headers: init?.headers ?? {}, body: init?.body, token: localStorage.getItem(TOKEN) });
  });
};

// Live updates come from other visitors on the server; here the calendar reloads after each change.
window.EventSource = class { addEventListener() {} close() {} } as unknown as typeof EventSource;

export function reset() {
  localStorage.setItem(RESET, "1");
  localStorage.removeItem(TOKEN);
  location.assign("/");
}
