import { config } from "./config.js";

/** Requests per minute and client. RATE_LIMIT_SCALE raises every limit for automated tests. */
export const rate = (limit: number) => ({ default: { limit: Math.ceil(limit * config.RATE_LIMIT_SCALE), ttl: 60_000 } });
