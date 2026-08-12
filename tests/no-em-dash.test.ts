/**
 * Copy guard: no em dashes in anything a user can read.
 *
 * House style bans the em dash from user-facing copy (commas, periods, or
 * colons instead). Code comments are exempt; string literals, template
 * strings, and JSX text are not, because every one of them is a sentence away
 * from a screen, a toast, or a support paste. Docs are prose the user reads
 * directly, so whole files are checked there.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
const EM_DASH = "—";

function walk(dir: string, pattern: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, pattern, out);
    else if (pattern.test(name)) out.push(path);
  }
  return out;
}

/**
 * Remove comments while preserving line structure, tracking string and
 * template-literal state so `//` inside a string (every URL) survives. Regex
 * literals are not modeled; none in this codebase contain `//` or `/*`.
 */
export function stripComments(source: string): string {
  let out = "";
  type Mode = "code" | "line" | "block" | "single" | "double" | "template";
  let mode: Mode = "code";
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    const next = source[i + 1];
    switch (mode) {
      case "code":
        if (c === "/" && next === "/") {
          mode = "line";
          i += 1;
        } else if (c === "/" && next === "*") {
          mode = "block";
          i += 1;
        } else {
          if (c === "'") mode = "single";
          else if (c === '"') mode = "double";
          else if (c === "`") mode = "template";
          out += c;
        }
        break;
      case "line":
        if (c === "\n") {
          mode = "code";
          out += c;
        }
        break;
      case "block":
        if (c === "*" && next === "/") {
          mode = "code";
          i += 1;
        } else if (c === "\n") {
          out += c;
        }
        break;
      case "single":
      case "double": {
        const quote = mode === "single" ? "'" : '"';
        if (c === "\\") {
          out += c + (next ?? "");
          i += 1;
        } else {
          if (c === quote || c === "\n") mode = "code";
          out += c;
        }
        break;
      }
      case "template":
        if (c === "\\") {
          out += c + (next ?? "");
          i += 1;
        } else {
          if (c === "`") mode = "code";
          out += c;
        }
        break;
    }
  }
  return out;
}

function offenders(path: string, text: string): string[] {
  return text
    .split("\n")
    .map((line, i) => (line.includes(EM_DASH) ? `${path}:${i + 1}` : null))
    .filter((x): x is string => x !== null);
}

describe("no em dashes reach the user", () => {
  it("keeps them out of every string and JSX text under src/ and demo/", () => {
    const code = /\.(ts|tsx)$/;
    const hits: string[] = [];
    for (const file of [...walk(join(ROOT, "src"), code), ...walk(join(ROOT, "demo"), code)]) {
      hits.push(...offenders(file, stripComments(readFileSync(file, "utf8"))));
    }
    expect(hits).toEqual([]);
  });

  it("keeps them out of the docs, community files, and bench page entirely", () => {
    const files = [
      join(ROOT, "README.md"),
      join(ROOT, "CHANGELOG.md"),
      join(ROOT, "CONTRIBUTING.md"),
      join(ROOT, "SECURITY.md"),
      join(ROOT, "demo", "index.html"),
      ...readdirSync(join(ROOT, "docs"))
        .filter((name) => name.endsWith(".md"))
        .map((name) => join(ROOT, "docs", name)),
      // Issue forms, workflow copy, and templates are user-facing too.
      ...walk(join(ROOT, ".github"), /\.(md|yml|yaml)$/),
    ];
    const hits: string[] = [];
    for (const file of files) {
      hits.push(...offenders(file, readFileSync(file, "utf8")));
    }
    expect(hits).toEqual([]);
  });
});
