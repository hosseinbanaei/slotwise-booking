export const money = (cents: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);

/** Calendar dates are plain YYYY-MM-DD strings; arithmetic happens in UTC so no time zone can shift them. */
const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => iso(new Date(utc(date).getTime() + days * 86_400_000));
export const addMonths = (date: string, months: number) => { const d = utc(date); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months); return iso(d); };
export const weekStart = (date: string) => addDays(date, -((utc(date).getUTCDay() + 6) % 7));
export const today = (timezone?: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
export const day = (date: string, options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(utc(date));
export const instant = (value: string, timeZone?: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone }).format(new Date(value));
export const duration = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`);
export const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
export const label = (status: string) => ({ no_show: "No-show", past_due: "Payment overdue", trialing: "Trial" })[status] ?? status[0]!.toUpperCase() + status.slice(1);

/** Black or white, whichever reads better on a business's accent colour. */
export function onColor(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.179 ? "#000000" : "#ffffff";
}
