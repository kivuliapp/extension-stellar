/**
 * Post-build hardening for dist/. Run by `npm run build` after `vite build`.
 *
 * WHY THIS EXISTS: crxjs wraps every content script in a dynamic-import loader
 * and lists the imported chunks under web_accessible_resources for ALL origins
 * (use_dynamic_url:false). That hands every page a probeable, stable URL that
 * fingerprints Kivuli's presence — the exact surface the manifest's MAIN-world
 * design set out to avoid. Neither loader survives without WAR: the MAIN-world
 * provider resolves its chunk relative to its own chrome-extension:// URL from
 * the page's context, and the isolated bridge dynamic-imports through the
 * page's module map — both are web-origin fetches of extension resources.
 *
 * THE FIX: re-bundle both content scripts as fully self-contained IIFEs (no
 * imports at all), point the manifest at them, strip web_accessible_resources,
 * and delete the orphaned loader/chunk files. Then VERIFY, statically, that
 * nothing left in dist references the removed files and that the IIFEs carry
 * no module syntax — the build fails loudly rather than shipping a provider
 * that cannot load. First real proof remains browser runtime QA.
 */

import { build } from "vite";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const dist = "dist";
const fail = (msg) => {
  console.error(`[finalize-dist] FAIL: ${msg}`);
  process.exit(1);
};

if (!existsSync(path.join(dist, "manifest.json"))) fail("dist/manifest.json missing — run vite build first");

// --- 1. Re-bundle both content scripts as self-contained IIFEs ---------------------------

const CONTENT_SCRIPTS = [
  { entry: "src/content/bridge.ts", out: "content-bridge.js", world: "ISOLATED" },
  { entry: "src/inpage/provider.ts", out: "inpage-provider.js", world: "MAIN" },
];

for (const { entry, out } of CONTENT_SCRIPTS) {
  await build({
    configFile: false,
    logLevel: "warn",
    build: {
      outDir: dist,
      emptyOutDir: false,
      target: "esnext",
      minify: true,
      // Library-mode IIFE: one file, no code splitting, no loader.
      lib: { entry, formats: ["iife"], name: "__kivuli_cs", fileName: () => out },
    },
  });
}

// --- 2. Rewrite the manifest -------------------------------------------------------------

const manifestPath = path.join(dist, "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

/** Everything the loader/WAR scheme referenced — candidates for deletion. */
const orphaned = new Set();
for (const cs of manifest.content_scripts ?? []) for (const f of cs.js ?? []) orphaned.add(f);
for (const entry of manifest.web_accessible_resources ?? [])
  for (const f of entry.resources ?? []) orphaned.add(f);

manifest.content_scripts = (manifest.content_scripts ?? []).map((cs) => {
  const replacement = CONTENT_SCRIPTS.find((c) =>
    cs.world === "MAIN" ? c.world === "MAIN" : c.world !== "MAIN",
  );
  return { ...cs, js: [replacement.out] };
});
delete manifest.web_accessible_resources;
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

// --- 3. Delete orphans that nothing in dist references anymore ---------------------------

const allFiles = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else allFiles.push(p);
  }
})(dist);

const textFiles = allFiles.filter((f) => /\.(js|mjs|html|json|css)$/.test(f));
const isReferenced = (file) => {
  const base = path.basename(file);
  return textFiles.some((f) => {
    if (path.resolve(f) === path.resolve(file)) return false;
    if (!existsSync(f)) return false; // an orphan removed earlier in this loop
    return readFileSync(f, "utf8").includes(base);
  });
};

for (const rel of orphaned) {
  const file = path.join(dist, rel);
  if (!existsSync(file)) continue;
  if (isReferenced(file)) continue; // shared chunk (popup/background still import it)
  rmSync(file);
}

// --- 4. Verify — loudly ------------------------------------------------------------------

for (const { out } of CONTENT_SCRIPTS) {
  const file = path.join(dist, out);
  if (!existsSync(file)) fail(`${out} was not emitted`);
  const code = readFileSync(file, "utf8");
  if (/\bimport\s*\(/.test(code) || /^\s*import[\s"']/m.test(code) || /^\s*export\b/m.test(code))
    fail(`${out} still contains module syntax — it would not run as a classic content script`);
  if (/var __kivuli_cs/.test(code))
    fail(`${out} assigns a page-visible global — a fingerprint the IIFE build must not add`);
}

if (manifest.web_accessible_resources) fail("web_accessible_resources survived the rewrite");
for (const cs of manifest.content_scripts) {
  for (const f of cs.js) {
    if (!existsSync(path.join(dist, f))) fail(`manifest points at missing content script ${f}`);
  }
}

// Nothing left may reference the removed files (a stale reference means some
// surface still tries to load a chunk we deleted).
const remainingText = allFiles.filter((f) => existsSync(f) && /\.(js|mjs|html|json)$/.test(f));
for (const rel of orphaned) {
  const file = path.join(dist, rel);
  if (existsSync(file)) continue; // kept because shared — references are fine
  const base = path.basename(rel);
  for (const f of remainingText) {
    if (path.basename(f) === "manifest.json") continue;
    if (readFileSync(f, "utf8").includes(base))
      fail(`${f} still references removed ${base}`);
  }
}

console.log(
  `[finalize-dist] OK: content scripts inlined (${CONTENT_SCRIPTS.map((c) => c.out).join(", ")}), web_accessible_resources removed`,
);
