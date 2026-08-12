import { defineConfig } from "vite";
import { resolve } from "node:path";

/**
 * Build for the test bench (demo/) — deliberately separate from vite.config.ts.
 *
 * The extension build is owned by the crx plugin, which rewrites the manifest and
 * emits content scripts; running the bench through it would either bundle a page
 * into the extension that has no business shipping there, or fight the plugin for
 * control of the entry. A second root with no plugins keeps both honest, and it
 * reuses the same node_modules, so there is nothing extra to install.
 *
 *   npm run demo:dev     # local, against a locally loaded extension
 *   npm run demo:build   # → demo-dist/, deploy as a static site
 */
export default defineConfig({
  root: resolve(__dirname, "demo"),
  base: "./",
  build: {
    outDir: resolve(__dirname, "demo-dist"),
    emptyOutDir: true,
    target: "esnext",
  },
  resolve: {
    // Same Node-globals story as the extension build: the Stellar SDK expects
    // Buffer/process, provided by src/polyfills.ts (imported first by the bench).
    alias: {
      buffer: "buffer",
      process: "process/browser",
    },
  },
});
