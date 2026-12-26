export interface Appointment {
  id: string; status: string; source: string; startsAt: string; timezone: string; date: string; time: string;
  startMin: number; durationMin: number; bufferBeforeMin: number; bufferAfterMin: number; priceCents: number; notes: string;
  service: { id: string; name: string; color: string };
  staff: { id: string; name: string; color: string };
  location: { id: string; name: string; address: string };
  customer: { id: string; name: string; email: string | null; phone: string };
}
export interface Service {
  id: string; name: string; description: string; durationMin: number; bufferBeforeMin: number; bufferAfterMin: number;
  priceCents: number; color: string; active: boolean; staffIds: string[];
}
export interface Window { locationId: string; weekday: number; start: string; end: string }
export interface Staff { id: string; name: string; title: string; color: string; active: boolean; serviceIds: string[]; schedules: Window[] }
export interface Location { id: string; name: string; address: string; phone: string; timezone: string; active: boolean }
export interface Me {
  name: string; email: string; role: "owner" | "admin" | "staff" | null; staffId: string | null; isDemo: boolean; isPlatformAdmin: boolean;
  tenantId: string | null; workspaces: { id: string; name: string }[];
  tenant: { id: string; name: string; slug: string; currency: string; isDemo?: boolean; accent: string; plan: string; status: string; trial_ends_at: string | null } | null;
}
export type Slots = Record<string, { time: string; staffIds: string[] }[]>;
