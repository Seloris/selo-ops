import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `app` FR-03: the app's version, MAJOR.MINOR, from the repository's VERSION (bumped by each landing, CLAUDE.md).
const version = readFileSync(new URL("../VERSION", import.meta.url), "utf8").trim();
if (!/^\d+\.\d+$/.test(version)) throw new Error(`VERSION must be MAJOR.MINOR, got "${version}"`);

// A run of the app (the selo plugin's run.mjs, `npm run app`) gives the port and the API's url of its slot
// in PORT and API_URL. Without them, the base ports: `npm run demo` runs in the `demo` mode, on the demo
// ports. strictPort: a taken port fails the start instead of moving the front to another port.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // monaco-vim imports monaco-editor's old `esm/vs/…` paths, which its `exports` now serve without the prefix.
  resolve: { alias: [{ find: /^monaco-editor\/esm\/vs\/(.+)$/, replacement: "monaco-editor/$1" }] },
  // Monaco's own chunk (about 2.9 MB, loaded only where a code editor shows, `settings` BR-36) is over Vite's 500 kB.
  build: { chunkSizeWarningLimit: 3000 },
  define: { "import.meta.env.VITE_APP_VERSION": JSON.stringify(version) },
  server: {
    port: Number(process.env.PORT ?? (mode === "demo" ? 5181 : 5173)),
    strictPort: true,
    // `app` FR-14: the machine's name and the listed ones (the phone's tailnet name: tailscale serve keeps the Host).
    allowedHosts: [hostname(), ...(process.env.SELO_OPS_ALLOWED_HOSTS ?? "").split(",").map((host) => host.trim()).filter(Boolean)],
    proxy: {
      "/api": {
        target: process.env.API_URL ?? (mode === "demo" ? "http://127.0.0.1:3101" : "http://127.0.0.1:3000"), // not localhost: Node may resolve it to ::1, where another app can hold the port
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
}));
