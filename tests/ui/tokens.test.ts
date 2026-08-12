/**
 * Design-token sync gate: theme.css is hand-maintained from tokens.json, and this test
 * fails the suite the moment they drift — every palette hex, semantic variable (both
 * themes), radius, easing, and duration in tokens.json must appear verbatim in theme.css.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "../../src/ui/tokens");
const tokens = JSON.parse(readFileSync(join(root, "tokens.json"), "utf8"));
const rawCss = readFileSync(join(root, "theme.css"), "utf8");

/** Normalize whitespace + trailing zeros so `rgba(0, 0, 0, 0.10)` == `rgba(0,0,0,.1)`. */
function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/(\d\.\d*?)0+(?=\D|$)/g, "$1")
    .replace(/(\D)0\./g, "$1.");
}

const css = norm(rawCss);

describe("design tokens", () => {
  it("defines identical semantic key sets for dark and light", () => {
    const { dark, light } = tokens.color.semantic;
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  it.each(["dark", "light"] as const)("theme.css carries every %s semantic value", (theme) => {
    const entries = Object.entries(tokens.color.semantic[theme]) as [string, string][];
    for (const [key, value] of entries) {
      if (key === "comment") continue;
      expect(css, `--${key}: ${value} (${theme})`).toContain(norm(`--${key}:${value}`));
    }
  });

  it("theme.css carries every palette hex", () => {
    for (const scale of Object.values(tokens.color.palette) as Record<string, string>[]) {
      for (const hex of Object.values(scale)) {
        expect(css, hex).toContain(norm(hex));
      }
    }
  });

  it("theme.css carries radius, easing, and duration tokens", () => {
    for (const [k, v] of Object.entries(tokens.radius) as [string, string][]) {
      if (k === "full") continue; // rounded-full is Tailwind-native
      expect(css).toContain(norm(`--radius-${k}:${v}`));
    }
    for (const [k, v] of Object.entries(tokens.motion.easing) as [string, string][]) {
      expect(css).toContain(norm(`--ease-${k}:${v}`));
    }
    for (const [k, v] of Object.entries(tokens.motion.duration) as [string, string][]) {
      expect(css).toContain(norm(`--motion-${k}:${v}`));
    }
  });

  it("theme.css carries every typography scale step", () => {
    const scale = tokens.typography.scale as Record<
      string,
      { size: string; lineHeight: string; weight: number; tracking?: string }
    >;
    for (const [name, step] of Object.entries(scale)) {
      const block = rawCss.match(new RegExp(`@utility text-${name} \\{[^}]*\\}`));
      expect(block, `@utility text-${name}`).not.toBeNull();
      const body = norm(block![0]);
      expect(body, `${name} size`).toContain(norm(`font-size:${step.size}`));
      expect(body, `${name} line-height`).toContain(norm(`line-height:${step.lineHeight}`));
      expect(body, `${name} weight`).toContain(norm(`font-weight:${step.weight}`));
      if (step.tracking && step.tracking !== "0")
        expect(body, `${name} tracking`).toContain(norm(`letter-spacing:${step.tracking}`));
    }
  });

  it("theme.css registers every semantic color for Tailwind utilities", () => {
    const skip = new Set(["comment", "shadow-1", "shadow-2", "shadow-3", "glow", "scrim", "focus-ring", "text", "text-muted", "text-faint", "text-inverse"]);
    for (const key of Object.keys(tokens.color.semantic.dark)) {
      if (skip.has(key)) continue;
      expect(css, `@theme inline --color-${key}`).toContain(`--color-${key}:var(--${key})`);
    }
    // Renamed registrations: text-* → content-*; focus-ring → focus; scrim stays scrim.
    for (const [from, to] of [
      ["text", "content"],
      ["text-muted", "content-muted"],
      ["text-faint", "content-faint"],
      ["text-inverse", "content-inverse"],
      ["focus-ring", "focus"],
      ["scrim", "scrim"],
    ]) {
      expect(css).toContain(`--color-${to}:var(--${from})`);
    }
  });
});
