/**
 * Chain names for user-facing copy, derived from ENABLED_CHAINS rather than
 * written by hand. Onboarding text is a promise about what the build does; when
 * a chain is cut, hardcoded prose is what keeps promising it. Deriving the phrase
 * means the copy cannot outlive the capability.
 */

import { ENABLED_CHAINS } from "../../lib/config";
import type { ChainKey } from "../services/types";

export const CHAIN_NAME: Record<ChainKey, string> = {
  stellar: "Stellar",
};

function joinWithAnd(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

/** "Stellar" today; grows into an "A and B" list if a second chain ever ships. */
export const CHAINS_PHRASE = joinWithAnd(ENABLED_CHAINS.map((c) => CHAIN_NAME[c]));
