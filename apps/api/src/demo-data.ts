import { newToken } from "./common.js";
import { sysTransaction, type Query } from "./db.js";
import { DEMO_PERSONAS } from "./auth.js";
import { PLANS, type PlanId } from "./plans.js";
import { toInstant } from "./slots.js";

type Service = [name: string, minutes: number, before: number, after: number, price: number, color: string, description: string];
interface Business {
  slug: string; name: string; category: string; description: string; accent: string; currency: string; plan: PlanId; status: "active" | "trialing";
  locations: { name: string; address: string; timezone: string }[];
  services: Service[];
  staff: { name: string; title: string; color: string; location: number; services: number[]; days: number[]; start: number; end: number }[];
}

const BUSINESSES: Business[] = [
  {
    slug: "marigold-salon", name: "Marigold & Co.", category: "salon", currency: "USD", accent: "#b4386a", plan: "studio", status: "active",
    description: "Cuts, colour and skin care on Bleecker Street.",
    locations: [{ name: "Bleecker Street", address: "212 Bleecker Street, New York", timezone: "America/New_York" }],
    services: [
      ["Cut and finish", 45, 0, 10, 6500, "#2b4bf2", "Consultation, wash, cut and blow-dry."],
      ["Full colour", 120, 0, 15, 14500, "#b4386a", "Root to tip colour with a gloss."],
      ["Balayage", 150, 0, 15, 21000, "#7a3ff2", "Hand-painted highlights, toned."],
      ["Express facial", 30, 5, 10, 5500, "#12a87b", "Cleanse, exfoliate and hydrate."],
      ["Brow shape and tint", 20, 0, 5, 3000, "#c77700", "Mapping, wax and tint."],
    ],
    staff: [
      { name: "Nadia Okafor", title: "Senior stylist", color: "#2b4bf2", location: 0, services: [0, 1, 2], days: [2, 3, 4, 5, 6], start: 540, end: 1080 },
      { name: "Luca Moretti", title: "Colourist", color: "#b4386a", location: 0, services: [0, 1, 2], days: [1, 2, 4, 5, 6], start: 600, end: 1140 },
      { name: "Priya Raman", title: "Skin therapist", color: "#12a87b", location: 0, services: [3, 4], days: [1, 2, 3, 4, 5], start: 540, end: 1020 },
      { name: "Theo Grant", title: "Stylist", color: "#c77700", location: 0, services: [0, 4], days: [1, 3, 4, 5, 6], start: 660, end: 1200 },
    ],
  },
  {
    slug: "northside-physio", name: "Northside Physio", category: "clinic", currency: "GBP", accent: "#0b6e99", plan: "clinic", status: "active",
    description: "Physiotherapy and sports rehabilitation across two Manchester clinics.",
    locations: [
      { name: "Ancoats", address: "18 Jersey Street, Manchester", timezone: "Europe/London" },
      { name: "Didsbury", address: "704 Wilmslow Road, Manchester", timezone: "Europe/London" },
    ],
    services: [
      ["Initial assessment", 60, 0, 15, 7500, "#0b6e99", "History, movement screen and a plan."],
      ["Follow-up treatment", 30, 0, 10, 4800, "#12a87b", "Hands-on treatment and exercise review."],
      ["Sports massage", 45, 5, 10, 5500, "#7a3ff2", "Deep tissue work for training load."],
      ["Running gait analysis", 60, 15, 15, 9500, "#c77700", "Treadmill video analysis with report."],
    ],
    staff: [
      { name: "Dr. Hannah Weiss", title: "Lead physiotherapist", color: "#0b6e99", location: 0, services: [0, 1, 3], days: [1, 2, 3, 4], start: 480, end: 1020 },
      { name: "Sam Adeyemi", title: "Physiotherapist", color: "#12a87b", location: 0, services: [0, 1], days: [2, 3, 4, 5, 6], start: 600, end: 1140 },
      { name: "Marta Lindqvist", title: "Sports therapist", color: "#7a3ff2", location: 1, services: [1, 2], days: [1, 2, 3, 4, 5], start: 540, end: 1080 },
      { name: "Owen Pritchard", title: "Physiotherapist", color: "#c77700", location: 1, services: [0, 1, 3], days: [1, 3, 5], start: 480, end: 960 },
    ],
  },
  {
    slug: "stillwater-wellness", name: "Stillwater Studio", category: "wellness", currency: "EUR", accent: "#2f7d5c", plan: "studio", status: "trialing",
    description: "A quiet studio for massage and breathwork in Kreuzberg.",
    locations: [{ name: "Kreuzberg", address: "Oranienstraße 41, Berlin", timezone: "Europe/Berlin" }],
    services: [
      ["Restorative massage", 60, 10, 20, 8500, "#2f7d5c", "Slow, full-body massage."],
      ["Private yoga", 75, 10, 10, 7000, "#2b4bf2", "One to one, matched to your practice."],
      ["Breathwork session", 45, 0, 15, 5000, "#7a3ff2", "Guided breathing for stress and sleep."],
    ],
    staff: [
      { name: "Jonas Becker", title: "Massage therapist", color: "#2f7d5c", location: 0, services: [0], days: [2, 3, 4, 5, 6], start: 600, end: 1140 },
      { name: "Aylin Demir", title: "Yoga and breath coach", color: "#7a3ff2", location: 0, services: [1, 2], days: [1, 2, 3, 4, 6], start: 480, end: 1020 },
    ],
  },
];

const FIRST = ["Ava", "Noah", "Mia", "Ethan", "Zoe", "Leo", "Ines", "Kofi", "Sofia", "Mateo", "Yuki", "Elif", "Omar", "Clara", "Ravi", "Freya", "Jamal", "Nina", "Hugo", "Amara"];
const LAST = ["Bennett", "Carvalho", "Nguyen", "Schmidt", "Haddad", "Kowalski", "Mbeki", "Larsen", "Rossi", "Tanaka", "Novak", "Fischer", "Murphy", "Iyer"];

const insert = async (q: Query, table: string, values: Record<string, unknown>) => {
  const keys = Object.keys(values);
  return (await q(`INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`, keys.map((k) => values[k])))[0];
};

async function seedBusiness(q: Query, b: Business, ownerId: string, order: number) {
  // Deterministic pseudo-random numbers keep the demo stable between resets.
  let state = 1000 + order * 7919;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)]!;

  const tenant = await insert(q, "tenants", { slug: b.slug, name: b.name, category: b.category, description: b.description, accent: b.accent, currency: b.currency, is_demo: true });
  await q("UPDATE tenants SET created_at = now() + make_interval(secs => $2) WHERE id = $1", [tenant.id, order]);
  const id = tenant.id;
  await insert(q, "memberships", { tenant_id: id, user_id: ownerId, role: "owner" });
  const trialing = b.status === "trialing";
  await insert(q, "subscriptions", { tenant_id: id, plan: b.plan, status: b.status,
    trial_ends_at: trialing ? new Date(Date.now() + 9 * 86_400_000) : null, period_end: trialing ? null : new Date(Date.now() + 17 * 86_400_000) });
  if (!trialing) for (let month = 0; month < 6; month++)
    await insert(q, "invoices", { tenant_id: id, amount_cents: PLANS[b.plan].priceCents, status: "paid", description: `${PLANS[b.plan].name} plan, monthly`, created_at: new Date(Date.now() - (month * 30 + 13) * 86_400_000) });

  const locations = [];
  for (const l of b.locations) locations.push(await insert(q, "locations", { tenant_id: id, ...l, phone: "+1 555 0100" }));
  const services = [];
  for (const [name, duration_min, buffer_before_min, buffer_after_min, price_cents, color, description] of b.services)
    services.push(await insert(q, "services", { tenant_id: id, name, duration_min, buffer_before_min, buffer_after_min, price_cents, color, description }));
  const customers = [];
  for (let i = 0; i < 48; i++) {
    const name = `${FIRST[(i + order * 3) % FIRST.length]} ${LAST[(i * 5 + order) % LAST.length]}`;
    customers.push(await insert(q, "customers", { tenant_id: id, name, email: `${name.toLowerCase().replace(" ", ".")}.${i}@example.com`, phone: `+1 555 01${String(10 + i)}` }));
  }

  const staffRows = [];
  for (const member of b.staff) {
    const location = locations[member.location]!;
    const staff = await insert(q, "staff", { tenant_id: id, name: member.name, title: member.title, color: member.color });
    staffRows.push(staff);
    for (const s of member.services) await insert(q, "staff_services", { tenant_id: id, staff_id: staff.id, service_id: services[s].id });
    for (const weekday of member.days) await insert(q, "schedules", { tenant_id: id, staff_id: staff.id, location_id: location.id, weekday, start_min: member.start, end_min: member.end });

    const today = Temporal.Now.zonedDateTimeISO(location.timezone).toPlainDate();
    for (let offset = -62; offset <= 21; offset++) {
      const date = today.add({ days: offset });
      if (!member.days.includes(date.dayOfWeek)) continue;
      // Days further ahead are emptier, as in a real diary.
      const fill = offset < 0 ? 0.75 : Math.max(0.2, 0.75 - offset * 0.03);
      let cursor = member.start;
      while (cursor < member.end) {
        const service = services[pick(member.services)];
        const startMin = Math.ceil((cursor + service.buffer_before_min) / 15) * 15;
        if (startMin + service.duration_min > member.end) break;
        const start = toInstant(date.toString(), startMin, location.timezone);
        if (start === null || random() > fill) { cursor += 45; continue; }
        const end = start + service.duration_min * 60_000;
        const roll = random();
        const status = end < Date.now() ? (roll < 0.05 ? "no_show" : roll < 0.1 ? "cancelled" : "completed")
          : (roll < 0.05 ? "cancelled" : roll < 0.065 && start > Date.now() ? "pending" : "confirmed");
        await insert(q, "appointments", {
          tenant_id: id, location_id: location.id, staff_id: staff.id, service_id: service.id, customer_id: pick(customers).id,
          starts_at: new Date(start), ends_at: new Date(end), block_start: new Date(start - service.buffer_before_min * 60_000),
          block_end: new Date(end + service.buffer_after_min * 60_000), status, price_cents: service.price_cents,
          source: random() < 0.7 ? "online" : "staff", manage_token: newToken(), created_at: new Date(Math.min(Date.now(), start - (1 + Math.floor(random() * 9)) * 86_400_000)),
        });
        cursor = startMin + service.duration_min + service.buffer_after_min;
      }
    }
  }
  for (const [actor, action, detail] of [["Online booking", "appointment.created", "Booked from the public page"], [b.staff[0]!.name, "hours.updated", b.staff[0]!.name], ["Demo Owner", "settings.updated", "description"]])
    await insert(q, "audit_log", { tenant_id: id, actor, action, detail });
  return { id, staffRows };
}

/** Replaces all demo workspaces and accounts. Real tenants are never touched. */
export async function seedDemo() {
  await sysTransaction(async (q) => {
    await q("SELECT pg_advisory_xact_lock(727003)");
    await q("DELETE FROM tenants WHERE is_demo");
    await q("DELETE FROM users WHERE is_demo");
    // Demo accounts have no password; they are entered only through the demo endpoint.
    const user = (email: string, name: string, platform = false) => insert(q, "users", { email, name, is_demo: true, is_platform_admin: platform });
    const owner = await user(DEMO_PERSONAS.owner.email, "Demo Owner");
    const admin = await user(DEMO_PERSONAS.admin.email, "Demo Admin");
    const member = await user(DEMO_PERSONAS.staff.email, "Nadia Okafor");
    await user(DEMO_PERSONAS.platform.email, "Demo Platform Admin", true);
    const seeded = [];
    for (const [order, business] of BUSINESSES.entries()) seeded.push(await seedBusiness(q, business, owner.id, order));
    const salon = seeded[0]!;
    await insert(q, "memberships", { tenant_id: salon.id, user_id: admin.id, role: "admin" });
    await insert(q, "memberships", { tenant_id: salon.id, user_id: member.id, role: "staff" });
    await q("UPDATE staff SET user_id = $1 WHERE id = $2", [member.id, salon.staffRows[0].id]);
  });
}

