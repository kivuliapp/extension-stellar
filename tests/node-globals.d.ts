/**
 * Minimal ambient typings for the Node built-ins the root tests use.
 *
 * The project deliberately ships without @types/node: the extension code runs
 * in the browser, and pulling the whole Node surface into the compiler would
 * let browser-incompatible APIs typecheck in src/. The test runner IS Node,
 * so the handful of node: APIs the tests touch are declared here, scoped to
 * exactly what they use.
 */

declare module "node:fs" {
  export function readFileSync(path: string, encoding: string): string;
  export function readdirSync(path: string): string[];
  export function statSync(path: string): { isDirectory(): boolean };
}

declare module "node:path" {
  export function join(...segments: string[]): string;
  export function resolve(...segments: string[]): string;
}

/**
 * The `process` npm package (the browser shim src/polyfills.ts injects) ships
 * no types. The polyfill only needs an opaque default export to assign onto
 * globalThis, so an opaque declaration is exactly enough.
 */
declare module "process" {
  const process: { env: Record<string, string | undefined> };
  export default process;
}

declare const __dirname: string;
