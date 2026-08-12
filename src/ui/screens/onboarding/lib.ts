/**
 * Local helpers for the login onboarding flow. Deliberately kept inside this
 * directory — nothing here is shared UI infrastructure.
 */

import { errorMessage as sharedErrorMessage } from "../../lib/errors";
import type { SignInProvider } from "../../services/types";

/** Curated copy from any thrown value, with onboarding's own fallback. */
export function errorMessage(err: unknown): string {
  return sharedErrorMessage(err, "Something went wrong. Try again.");
}

/** How each provider reads in the "Finish signing in" hand-off copy. */
export const PROVIDER_LABEL: Record<SignInProvider, string> = {
  google: "Google",
  apple: "Apple",
  passkey: "your passkey",
};

/** Bare handle from free-form input: no leading @, only handle-safe characters. */
export function normalizeHandle(raw: string): string {
  return raw
    .replace(/^@+/, "")
    .replace(/[^a-zA-Z0-9_.-]/g, "")
    .slice(0, 20);
}

/** "482019" → "482 019" — the grouped display form of the six-digit code. */
export function groupCode(digits: string): string {
  return digits.length > 3 ? `${digits.slice(0, 3)} ${digits.slice(3)}` : digits;
}

/** Seconds → "m:ss" for the resend countdown ("Resend in 0:42"). */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
