import { defineManifest } from "@crxjs/vite-plugin";
import pkg from "./package.json";

/**
 * MV3 manifest. Notes that keep this file honest:
 * - The inpage provider runs as a `world: "MAIN"` content script (Chrome 111+),
 *   not a script-tag injection: guaranteed document_start ordering, and it still cannot
 *   touch chrome.* APIs there.
 * - crxjs wraps content scripts in dynamic-import loaders whose chunks it exposes as
 *   web_accessible_resources to every origin — a probeable fingerprint. The build
 *   therefore re-bundles both content scripts as self-contained IIFEs and strips the
 *   WAR block afterwards (scripts/finalize-dist.mjs, run by `npm run build`).
 * - host_permissions cover ONLY the built-in Horizon + Soroban RPC endpoints, so
 *   background fetches to them are not CORS-bound. A custom endpoint typed into
 *   Advanced → RPC is granted at runtime via optional_host_permissions
 *   (chrome.permissions.request) — never a broad install-time grant.
 * - No `key` is pinned yet. Before the first public release, generate a release
 *   keypair and pin its public key here so every unpacked install shares one
 *   extension ID (see docs/release.md); the private half must never be committed.
 * - Top frame only for v1: nested-iframe dApps are out of scope until the security review.
 */
export default defineManifest({
  manifest_version: 3,
  name: "Kivuli for Stellar",
  version: pkg.version,
  // Leads with the thing nothing else does. Claims only what this build ships:
  // Stellar testnet. Chrome truncates past ~132 chars.
  description:
    "A private wallet for every site you connect, funded privately by stealth address. Built on Opaque. Runs on Stellar.",
  minimum_chrome_version: "116",
  icons: {
    16: "icons/icon-16.png",
    32: "icons/icon-32.png",
    48: "icons/icon-48.png",
    128: "icons/icon-128.png",
  },
  action: {
    // UI layer (src/ui) wired over BridgeWalletService.
    default_popup: "src/ui/popup.html",
    default_title: "Kivuli",
    default_icon: {
      16: "icons/icon-16.png",
      32: "icons/icon-32.png",
      48: "icons/icon-48.png",
      128: "icons/icon-128.png",
    },
  },
  background: {
    service_worker: "src/background/index.ts",
    type: "module",
  },
  // Same UI in a panel shell (the entry detects its surface; src/ui/popup-main.tsx).
  // Declaring it does NOT change the toolbar: the action popup above always wins
  // until the user opts in via Settings → Advanced, at which point the background
  // flips openPanelOnActionClick and clears the popup (src/lib/side-panel.ts).
  side_panel: {
    default_path: "src/ui/sidepanel.html",
  },
  content_scripts: [
    {
      js: ["src/content/bridge.ts"],
      matches: ["http://*/*", "https://*/*"],
      run_at: "document_start",
      all_frames: false,
    },
    {
      js: ["src/inpage/provider.ts"],
      matches: ["http://*/*", "https://*/*"],
      run_at: "document_start",
      all_frames: false,
      world: "MAIN",
    },
  ],
  permissions: ["storage", "alarms", "sidePanel"],
  // The built-in endpoints only (lib/config STELLAR_NETWORKS): Horizon for
  // accounts, fees and classic submission; Soroban RPC for contract events and
  // the announce leg; friendbot so testnet accounts can fund themselves.
  host_permissions: [
    "https://horizon-testnet.stellar.org/*",
    "https://soroban-testnet.stellar.org/*",
    "https://friendbot.stellar.org/*",
  ],
  // Custom RPC endpoints get their origin granted at runtime when the user sets
  // one (src/ui/lib/rpc-permissions.ts). Optional, so install shows no scary
  // "read data on all websites" prompt and no origin is reachable until asked.
  optional_host_permissions: ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"],
  content_security_policy: {
    // No WASM in this build: the stealth path in @opaquecash/stellar is pure
    // TypeScript, so plain 'self' is enough.
    extension_pages: "script-src 'self'; object-src 'self'",
  },
});
