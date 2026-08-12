/**
 * The error humanizer. The contract under test: no raw Horizon result-code soup
 * or Soroban diagnostic text ever becomes the primary message, curated copy
 * written at a throw site passes through untouched, URLs (which carry API keys
 * on custom endpoints) never survive, and the technical text is preserved
 * separately for developer mode.
 */

import { describe, expect, it } from "vitest";
import {
  compactErrorText,
  redactUrls,
  toUserError,
  userErrorFrom,
} from "../src/lib/user-error";

/** The shape Horizon failures reach the UI in: result-code soup around a docs link. */
const HORIZON_UNDERFUNDED = `Transaction failed: tx_failed, op_underfunded.

extras.result_codes:
  transaction: tx_failed
  operations: op_underfunded

docs: https://developers.stellar.org/api/errors/http-status-codes/result-codes`;

describe("toUserError", () => {
  it("maps Horizon's underfunded report to plain copy", () => {
    const out = toUserError(new Error(HORIZON_UNDERFUNDED));
    expect(out.code).toBe("insufficient-funds");
    expect(out.message).toBe(
      "This address can't cover the amount plus its network fee and reserve. Try a smaller amount.",
    );
    // The primary line never leaks the result codes or the report plumbing.
    expect(out.message).not.toMatch(/op_underfunded|result_codes|docs:/);
    // The technical text survives for the developer-mode panel.
    expect(out.raw).toContain("op_underfunded");
  });

  it("finds the classification in the cause chain, not just the top line", () => {
    const err = new Error("Transaction failed.", {
      cause: new Error("op_low_reserve"),
    });
    expect(toUserError(err).code).toBe("insufficient-funds");
  });

  it("maps rejection, sequence conflicts, busy endpoints, and connectivity", () => {
    expect(toUserError(new Error("User rejected the request.")).code).toBe("user-rejected");
    expect(toUserError(new Error("Transaction failed: tx_bad_seq.")).code).toBe(
      "nonce-conflict",
    );
    expect(toUserError(new Error("Transaction failed: tx_too_late.")).code).toBe(
      "nonce-conflict",
    );
    expect(toUserError(new Error("429 Too Many Requests")).code).toBe("rpc-busy");
    expect(toUserError(new Error("Failed to fetch")).code).toBe("offline");
    expect(toUserError(new Error("The request timed out.")).code).toBe("offline");
  });

  it("passes curated single-line copy through whole", () => {
    const curated = "New Stellar accounts must start with at least 1 XLM.";
    const out = toUserError(new Error(curated));
    expect(out.code).toBe("none");
    expect(out.message).toBe(curated);
  });

  it("collapses unrecognized technical text instead of printing it", () => {
    const out = toUserError(
      new Error("HostError: Error(Contract, #4)\nDiagnostic events: 0x" + "ab".repeat(32)),
    );
    expect(out.code).toBe("unknown");
    expect(out.message).toBe("Something went wrong on the network side.");
  });

  it("redacts endpoint URLs everywhere, raw detail included", () => {
    const out = toUserError(
      new Error("Soroban read failed. URL: https://soroban.example.com/rpc/SECRETKEY123"),
    );
    expect(out.raw).not.toContain("SECRETKEY123");
    expect(out.raw).toContain("<soroban.example.com>");
    expect(out.message).not.toContain("SECRETKEY123");
  });

  it("bounds the raw detail", () => {
    const out = toUserError(new Error("x".repeat(5000)));
    expect(out.raw.length).toBeLessThanOrEqual(800);
  });

  it("never writes an em dash into curated copy", () => {
    const samples = [
      new Error(HORIZON_UNDERFUNDED),
      new Error("User rejected the request."),
      new Error("tx_bad_seq"),
      new Error("429 Too Many Requests"),
      new Error("Failed to fetch"),
      new Error("some\nunknown\nmulti-line failure"),
      undefined,
    ];
    for (const err of samples) {
      expect(toUserError(err).message).not.toContain("—");
    }
  });

  it("handles non-Error throws", () => {
    expect(toUserError("tx_insufficient_balance").code).toBe("insufficient-funds");
    expect(toUserError(undefined).message).toBe("Something went wrong on the network side.");
  });
});

describe("compactErrorText", () => {
  it("keeps one bounded, redacted line", () => {
    const text = compactErrorText(
      new Error(
        "Scan failed at https://soroban-testnet.stellar.org/getEvents\nstack line 2\nstack line 3",
      ),
    );
    expect(text).toBe("Scan failed at <soroban-testnet.stellar.org>");
    expect(compactErrorText(new Error("y".repeat(500))).length).toBeLessThanOrEqual(200);
  });
});

describe("redactUrls", () => {
  it("keeps the host, drops the path and key", () => {
    expect(redactUrls("failed https://horizon.example.io/v3/KEY and more")).toBe(
      "failed <horizon.example.io> and more",
    );
  });
});

describe("userErrorFrom", () => {
  it("reads the tagged classification off a deserialized bridge error", () => {
    const wire = Object.assign(new Error("curated copy"), {
      code: -32603,
      data: { kivuliError: { code: "insufficient-funds", raw: "op_underfunded detail" } },
    });
    expect(userErrorFrom(wire)).toEqual({
      code: "insufficient-funds",
      raw: "op_underfunded detail",
    });
  });

  it("returns null for anything unshaped", () => {
    expect(userErrorFrom(new Error("plain"))).toBeNull();
    expect(userErrorFrom({ data: { kivuliError: { code: 5 } } })).toBeNull();
    expect(userErrorFrom(null)).toBeNull();
  });
});
