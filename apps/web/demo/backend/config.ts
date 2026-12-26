/** Stands in for the API's environment configuration: demo billing, no mail, no payment provider. */
export const config = {
  NODE_ENV: "production", APP_URL: self.location.origin, BILLING_MODE: "demo" as const, RATE_LIMIT_SCALE: 1,
  STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "", STRIPE_PRICE_STARTER: "", STRIPE_PRICE_STUDIO: "", STRIPE_PRICE_CLINIC: "",
  SMTP_URL: "", MAIL_FROM: "",
};
export const demoMode = true;
