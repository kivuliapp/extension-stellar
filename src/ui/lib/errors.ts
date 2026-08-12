/**
 * THE way screens turn a thrown value into words. Every directory used to keep
 * its own errorMessage/messageOf copy, and each one passed err.message through
 * verbatim; one raw SDK report anywhere upstream ended up on screen, version
 * banner and all. The background now humanizes at the popup boundary, and this
 * module is the popup-side backstop: whatever arrives here leaves as curated
 * copy, with the technical text available separately for developer mode.
 */

import { toUserError } from "../../lib/user-error";
import { ServiceError } from "../services/types";

/** Curated, single-line copy for any thrown value. Never raw technical text. */
export function errorMessage(err: unknown, fallback = "Something went wrong."): string {
  // A ServiceError's message was curated when it was constructed (either at the
  // throw site or by the bridge boundary); it still passes the humanizer so a
  // technical string smuggled into one cannot render.
  const user = toUserError(err);
  if (user.code === "none") return user.message || fallback;
  // A failure that carried no text at all earns the caller's fallback, not the
  // generic network sentence.
  if (user.code === "unknown" && !user.raw.trim()) return fallback;
  return user.message;
}

/**
 * The redacted technical detail behind a failure, for developer-mode surfaces
 * only. Null when there is nothing beyond the curated copy worth showing.
 */
export function errorDetail(err: unknown): string | null {
  if (err instanceof ServiceError) return err.detail ?? null;
  const user = toUserError(err);
  return user.code === "none" ? null : user.raw || null;
}

export function isOffline(err: unknown): boolean {
  return err instanceof ServiceError && err.code === "offline";
}

/** Normalize any thrown value into the structured ServiceError vocabulary. */
export function toServiceError(err: unknown): ServiceError {
  if (err instanceof ServiceError) return err;
  return new ServiceError(errorMessage(err), "internal", errorDetail(err) ?? undefined);
}
