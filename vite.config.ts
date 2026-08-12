import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./manifest.config";

export default defineConfig({
  plugins: [react(), tailwindcss(), crx({ manifest })],
  build: {
    // The mock-data preview page (src/ui/index.html) is dev-server-only on purpose:
    // shipping an interactive fake wallet inside the extension bundle invites
    // store-review flags. Reach it via `npm run dev` → /src/ui/index.html.
    target: "esnext",
  },
  resolve: {
    alias: {
      buffer: "buffer",
      process: "process/browser",
    },
  },
});
