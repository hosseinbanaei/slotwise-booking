export const PLANS = {
  starter: { name: "Starter", priceCents: 1900, staff: 3, locations: 1, monthlyBookings: 150 as number | null, branding: false, analytics: false },
  studio: { name: "Studio", priceCents: 4900, staff: 12, locations: 3, monthlyBookings: 1500 as number | null, branding: true, analytics: true },
  clinic: { name: "Clinic", priceCents: 9900, staff: 100, locations: 20, monthlyBookings: null as number | null, branding: true, analytics: true },
};
export type PlanId = keyof typeof PLANS;
export const TRIAL_PLAN: PlanId = "studio";
export const TRIAL_DAYS = 14;

export type Status = "trialing" | "active" | "past_due" | "canceled" | "expired";
export function effectiveStatus(status: Status, trialEndsAt: Date | null, now = new Date()): Status {
  return status === "trialing" && trialEndsAt && trialEndsAt <= now ? "expired" : status;
}
/** past_due keeps working while payment is retried. */
export const isOperational = (status: Status) => status === "trialing" || status === "active" || status === "past_due";
