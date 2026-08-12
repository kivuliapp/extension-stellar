/**
 * Package dist/ as a distributable release zip. Run by `npm run release`
 * (which builds first — this script only packages and verifies).
 *
 * The zip contains the CONTENTS of dist/ at its root (manifest.json top-level),
 * so unzipping yields a folder Chrome can load unpacked directly — no nested
 * dist/ folder for a tester to hunt through.
 *
 * Refuses to package a build that would fracture the beta channel:
 * - manifest version ≠ package.json version → the zip name would lie;
 * - web_accessible_resources present → finalize-dist did not run.
 *
 * No manifest "key" is pinned yet (see manifest.config.ts / docs/release.md):
 * installs get path-derived extension IDs until a maintainer generates the
 * release keypair before the first public release. When a key is present,
 * this script reports the stable ID every install of the zip will share.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import process from "node:process";

const fail = (msg) => {
  console.error(`[release] FAIL: ${msg}`);
  process.exit(1);
};

const root = process.cwd();
const dist = path.join(root, "dist");
const manifestPath = path.join(dist, "manifest.json");
if (!existsSync(manifestPath)) fail("dist/manifest.json missing — run `npm run build` first");

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

if (manifest.version !== pkg.version)
  fail(`manifest version ${manifest.version} ≠ package.json version ${pkg.version}`);
if (manifest.web_accessible_resources)
  fail("web_accessible_resources present — finalize-dist did not run on this build");

// When a release key is pinned: the stable ID every install of this zip will
// get, first half of SHA-256(DER public key), hex digits mapped 0-f → a-p.
let extensionId = null;
if (manifest.key) {
  const der = Buffer.from(manifest.key, "base64");
  const hex = createHash("sha256").update(der).digest("hex").slice(0, 32);
  extensionId = [...hex]
    .map((c) => String.fromCharCode("a".charCodeAt(0) + parseInt(c, 16)))
    .join("");
}

const releaseDir = path.join(root, "release");
mkdirSync(releaseDir, { recursive: true });
const zipPath = path.join(releaseDir, `kivuli-extension-stellar-v${pkg.version}.zip`);
rmSync(zipPath, { force: true }); // zip(1) updates in place otherwise — stale files survive

// -X: no extended attributes (reproducible-ish, no macOS resource forks).
// Run from inside dist so entries are rooted at manifest.json, not dist/.
execFileSync("zip", ["-r", "-X", "-q", zipPath, ".", "-x", ".DS_Store", "-x", "*/.DS_Store"], {
  cwd: dist,
});

// Verify the layout promise: manifest.json at the zip root.
const listing = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" });
if (!listing.split("\n").includes("manifest.json"))
  fail("manifest.json is not at the zip root — the unzipped folder would not load unpacked");

const size = (statSync(zipPath).size / 1024 / 1024).toFixed(1);
console.log(`[release] ${path.relative(root, zipPath)} (${size} MB)`);
console.log(
  extensionId
    ? `[release] version ${pkg.version}, extension ID ${extensionId}`
    : `[release] version ${pkg.version}, no pinned key: installs get path-derived IDs (docs/release.md)`,
);
