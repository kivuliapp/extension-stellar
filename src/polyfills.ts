/**
 * Node globals expected by @stellar/stellar-sdk and friends.
 * MUST be the first import of every entry that touches the SDK.
 */
import { Buffer } from "buffer";
import process from "process";

const g = globalThis as typeof globalThis & {
  Buffer?: typeof Buffer;
  global?: typeof globalThis;
  process?: typeof process;
};
if (g.Buffer === undefined) g.Buffer = Buffer;
if (g.global === undefined) g.global = globalThis;
if (g.process === undefined) g.process = process;
