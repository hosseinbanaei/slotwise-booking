// Static "browser demo" build: the real pages and the real API, with PostgreSQL (PGlite) running
// in a web worker. Nothing here is used by the server deployment. Build the API first.
import { defineConfig, type Plugin } from "vite";
import { fileURLToPath } from "node:url";

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The compiled API imports these neighbours; the demo swaps them for browser versions. */
const browserBackend = (): Plugin => ({
  name: "browser-backend",
  enforce: "pre",
  resolveId(source, importer) {
    if (!importer?.includes("/api/dist/src/")) return null;
    if (source === "./config.js") return file("./demo/backend/config.ts");
    if (source === "./db.js") return file("./demo/backend/db.ts");
    if (source === "./common.js") return file("./demo/backend/common.ts");
    return null;
  },
});

export default defineConfig({
  root: file("./demo"),
  publicDir: file("./demo/public"),
  plugins: [browserBackend()],
  define: { "process.env.NEXT_PUBLIC_DEMO": '"true"' },
  resolve: {
    alias: [
      { find: /^@\//, replacement: file("./") },
      { find: "next/link", replacement: file("./demo/next-link.tsx") },
      { find: "next/navigation", replacement: file("./demo/next-navigation.ts") },
      { find: "@nestjs/common", replacement: file("./demo/backend/nest.ts") },
      { find: "@nestjs/core", replacement: file("./demo/backend/nest.ts") },
      { find: "@nestjs/swagger", replacement: file("./demo/backend/nest.ts") },
      { find: "@nestjs/throttler", replacement: file("./demo/backend/nest.ts") },
      { find: "node:crypto", replacement: file("./demo/backend/crypto.ts") },
      { find: "node:util", replacement: file("./demo/backend/crypto.ts") },
      // Only loaded when a mail server or payment key is configured, which the demo never has.
      { find: /^(nodemailer|stripe)$/, replacement: file("./demo/backend/unused.ts") },
      { find: /^buffer$/, replacement: file("./node_modules/buffer/index.js") },
    ],
    dedupe: ["react", "react-dom"],
  },
  worker: { format: "es", plugins: () => [browserBackend()] },
  optimizeDeps: { exclude: ["@electric-sql/pglite"] },
  build: { target: "es2022", outDir: file("./out"), emptyOutDir: true, chunkSizeWarningLimit: 2000,
    // "use client" only means something to Next.
    rolldownOptions: { onwarn: (warning, warn) => { if (warning.code !== "MODULE_LEVEL_DIRECTIVE") warn(warning); } } },
  preview: { port: 3200, strictPort: true },
});
