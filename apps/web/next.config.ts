import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

const config: NextConfig = {
  // The container image needs the self-contained server; `next start` does not.
  output: process.env.NEXT_STANDALONE ? "standalone" : undefined,
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Compression belongs to the reverse proxy; compressing here would buffer live updates.
  compress: false,
  // One origin for pages and API keeps the session cookie first-party. In production the reverse
  // proxy routes /api itself; this rewrite serves development and single-host setups.
  rewrites: async () => [{ source: "/api/:path*", destination: `${process.env.API_URL ?? "http://127.0.0.1:4000"}/api/:path*` }],
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      // Manage and sign-in links are secrets held in the address.
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ],
  }],
};
export default config;
