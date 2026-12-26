import { z } from "zod";

const Env = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().default(4000),
    APP_URL: z.url(),
    DATABASE_URL: z.string().min(1),
    DATABASE_SYSTEM_URL: z.string().min(1),
    DEMO_MODE: z.enum(["true", "false"]).default("false"),
    BILLING_MODE: z.enum(["demo", "stripe"]),
    STRIPE_SECRET_KEY: z.string().default(""),
    STRIPE_WEBHOOK_SECRET: z.string().default(""),
    STRIPE_PRICE_STARTER: z.string().default(""),
    STRIPE_PRICE_STUDIO: z.string().default(""),
    STRIPE_PRICE_CLINIC: z.string().default(""),
    SMTP_URL: z.string().default(""),
    MAIL_FROM: z.string().default("Slotwise <no-reply@example.com>"),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    RATE_LIMIT_SCALE: z.coerce.number().positive().default(1),
  })
  .superRefine((env, ctx) => {
    // Billing is test mode only; a live key must never be accepted.
    if (env.STRIPE_SECRET_KEY && !/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY))
      ctx.addIssue({ code: "custom", path: ["STRIPE_SECRET_KEY"], message: "only Stripe test-mode keys are supported" });
    if (env.BILLING_MODE === "stripe")
      for (const key of ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_STARTER", "STRIPE_PRICE_STUDIO", "STRIPE_PRICE_CLINIC"] as const)
        if (!env[key]) ctx.addIssue({ code: "custom", path: [key], message: "required when BILLING_MODE=stripe" });
  });

export const config = Env.parse(process.env);
export const demoMode = config.DEMO_MODE === "true";
