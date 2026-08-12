/**
 * One place where raw failures become words a person can act on.
 *
 * Anything can throw underneath a wallet: Horizon answers with result-code
 * soup ("tx_failed, op_underfunded"), Soroban RPC with JSON-RPC strings and
 * XDR diagnostics, fetch fails with whatever the platform felt like. None of
 * that belongs on a screen. The popup message boundary runs every failure
 * through toUserError() so the UI only ever sees curated copy, and the
 * technical text survives alongside it, redacted, for the developer-mode
 * details panel instead of the primary line.
 *
 * Chrome-free and SDK-free on purpose: classification is by message shape, so
 * this can run in the service worker, the popup, and plain unit tests alike.
 */

/** Stable machine handle for a class of failure; "none" means the message was already curated. */
export type UserErrorCode =
  | "insufficient-funds"
  | "user-rejected"
  | "nonce-conflict"
  | "rpc-busy"
  | "offline"
  | "unknown"
  | "none";

export interface UserError {
  code: UserErrorCode;
  /** Short, plain copy safe to show as the primary line. */
  message: string;
  /** The technical text, single-purpose: the developer-mode details panel. */
  raw: string;
}

/** Longest raw detail we keep; beyond this it is noise even for a developer. */
const RAW_LIMIT = 800;

/** Replace any URL in a message with its host, keeping the message readable. */
export function redactUrls(message: string): string {
  return message.replace(/https?:\/\/[^\s"')]+/gi, (match) => {
    try {
      return `<${new URL(match).host}>`;
    } catch {
      return "<endpoint>";
    }
  });
}

/**
 * Every message an Error chain carries, joined. SDKs nest the useful string a
 * few `cause` levels down while the top message is generic, so classifying
 * only the top line misses the very failures users hit most.
 */
function fullText(err: unknown): string {
  const parts: string[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 6 && current != null; depth++) {
    if (current instanceof Error) {
      if (current.message) parts.push(current.message);
      current = current.cause;
    } else {
      parts.push(typeof current === "string" ? current : JSON.stringify(current));
      break;
    }
  }
  return parts.join("\n");
}

/** Ordered rules; the first match wins. Matched against the WHOLE cause chain. */
const RULES: readonly { code: UserErrorCode; test: RegExp; message: string }[] = [
  {
    code: "insufficient-funds",
    test: /insufficient funds|insufficient_balance|op_underfunded|op_low_reserve|exceeds the balance of the account/i,
    message: "This address can't cover the amount plus its network fee and reserve. Try a smaller amount.",
  },
  {
    code: "user-rejected",
    test: /user rejected|user denied|rejected the request/i,
    message: "The request was declined.",
  },
  {
    code: "nonce-conflict",
    test: /tx_bad_seq|sequence number|already known|tx_too_late|tx_too_early/i,
    message: "A previous transaction from this address is still settling. Give it a moment and try again.",
  },
  {
    code: "rpc-busy",
    test: /rate.?limit|too many requests|\b429\b|capacity exceeded/i,
    message: "The network endpoint is busy right now. Try again in a moment.",
  },
  {
    code: "offline",
    test: /failed to fetch|fetch failed|networkerror|network request failed|load failed|timed? ?out|timeout|econnrefused|econnreset|socket|dns|http request failed|no response from background/i,
    message: "The network couldn't be reached. Check your connection and try again.",
  },
];

/** Markers of text that was written for machines or stack traces, not people. */
const TECHNICAL_MARKERS =
  /result_codes|tx_failed|op_[a-z_]+|docs:\s*http|contract call:|\bstack\b:|internal error|json-?rpc|xdr|HostError|Diagnostic|0x[0-9a-fA-F]{64}/i;

function looksTechnical(text: string): boolean {
  return text.includes("\n") || text.length > 220 || TECHNICAL_MARKERS.test(text);
}

/** The one honest thing left to say when no rule matched a technical failure. */
const FALLBACK_COPY = "Something went wrong on the network side.";

/**
 * Classify any thrown value into curated copy plus preserved raw detail.
 * A message that already reads like product copy (single line, no technical
 * markers) passes through whole with code "none": curated strings written at
 * the throw site, like send blockers, must keep their specificity.
 */
export function toUserError(err: unknown): UserError {
  const text = fullText(err);
  const raw = redactUrls(text).slice(0, RAW_LIMIT);
  for (const rule of RULES) {
    if (rule.test.test(text)) return { code: rule.code, message: rule.message, raw };
  }
  if (!text.trim()) return { code: "unknown", message: FALLBACK_COPY, raw };
  if (looksTechnical(text)) return { code: "unknown", message: FALLBACK_COPY, raw };
  return { code: "none", message: redactUrls(text.trim()), raw };
}

/**
 * A bounded single-line rendering of a failure for diagnostic-flavored
 * surfaces (state logs, meta-address derivation): first line only, URLs
 * redacted, never a multi-screen SDK report.
 */
export function compactErrorText(err: unknown): string {
  const first = fullText(err).split("\n", 1)[0]?.trim() ?? "";
  return redactUrls(first).slice(0, 200) || FALLBACK_COPY;
}

/** Marker key for the structured classification carried across the message bridge. */
export interface SerializedUserError {
  code: UserErrorCode;
  raw: string;
}

/** Read the classification back off a deserialized bridge error, if present. */
export function userErrorFrom(err: unknown): SerializedUserError | null {
  if (err && typeof err === "object" && "data" in err) {
    const data = (err as { data?: unknown }).data;
    if (data && typeof data === "object" && "kivuliError" in data) {
      const tagged = (data as { kivuliError?: unknown }).kivuliError;
      if (
        tagged &&
        typeof tagged === "object" &&
        typeof (tagged as SerializedUserError).code === "string" &&
        typeof (tagged as SerializedUserError).raw === "string"
      ) {
        return tagged as SerializedUserError;
      }
    }
  }
  return null;
}
