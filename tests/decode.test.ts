/**
 * Honest approvals: the XDR a site hands over must reach the prompt as what it
 * actually does. These build REAL transactions with the SDK and pin the
 * summaries: amounts in stroops, account-takeover operations flagged
 * dangerous, a source that is not the connected account surfaced as a
 * mismatch, and XDR that does not parse marked undecodable rather than
 * rendered as an empty, harmless-looking transaction.
 *
 * The affordability read is best-effort by design: a Horizon answer sets the
 * balance fields, a failure leaves them ABSENT. Warning on invented numbers
 * would train users to ignore the warning.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Buffer } from "buffer";
import {
  Account,
  Asset,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import {
  buildTxInsight,
  decodeSignMessage,
  summarizeAuthEntry,
} from "../src/background/decode";
import type { HorizonAccount } from "../src/background/stellar-rpc";

const SIGNER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7));
const DEST = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).publicKey();
const OTHER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 11)).publicKey();
const ISSUER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 13)).publicKey();

function installChromeStub() {
  const local = new Map<string, unknown>();
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: async (key: string) => {
          const v = local.get(key);
          return v === undefined ? {} : { [key]: JSON.parse(JSON.stringify(v)) };
        },
        set: async (items: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(items)) local.set(k, v);
        },
        remove: async () => {},
      },
    },
  });
}

/** Horizon /accounts answers for the affordability read; default: unreachable. */
const accounts = new Map<string, HorizonAccount>();
let horizonDown = false;
const fetchMock = vi.fn(async (input: unknown) => {
  if (horizonDown) throw new Error("fetch failed");
  const url = String(input);
  const m = url.match(/\/accounts\/([A-Z0-9]+)$/);
  if (!m) throw new Error(`unexpected fetch: ${url}`);
  const body = accounts.get(m[1]);
  if (!body) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => body };
});

function fundSigner(nativeXlm: string) {
  accounts.set(SIGNER.publicKey(), {
    id: SIGNER.publicKey(),
    sequence: "1",
    subentry_count: 0,
    num_sponsoring: 0,
    num_sponsored: 0,
    balances: [{ asset_type: "native", balance: nativeXlm }],
  });
}

/** A signed-shape transaction from the connected account, one op per call. */
function txWith(op: ReturnType<typeof Operation.payment>, memo?: Memo): string {
  const builder = new TransactionBuilder(new Account(SIGNER.publicKey(), "0"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  }).addOperation(op);
  if (memo) builder.addMemo(memo);
  return builder.setTimeout(300).build().toXDR();
}

beforeEach(() => {
  installChromeStub();
  accounts.clear();
  horizonDown = false;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("buildTxInsight", () => {
  it("summarizes a native payment with its amount in stroops", async () => {
    const xdr = txWith(
      Operation.payment({ destination: DEST, asset: Asset.native(), amount: "12.5" }),
    );
    const insight = await buildTxInsight(xdr, Networks.TESTNET, SIGNER.publicKey());

    expect(insight.undecodable).toBe(false);
    expect(insight.sourceAccount).toBe(SIGNER.publicKey());
    expect(insight.sourceMismatch).toBeUndefined();
    expect(insight.fee).toBe("100");
    expect(insight.operations).toHaveLength(1);
    expect(insight.operations[0]).toMatchObject({
      kind: "payment",
      destination: DEST,
      assetCode: "XLM",
      amount: "125000000",
    });
    // The SDK normalizes op amounts to 7-decimal form; the label carries it.
    expect(insight.operations[0].label).toContain("12.5000000 XLM");
    expect(insight.operations[0].dangerous).toBeUndefined();
  });

  it("summarizes an issued-asset payment in raw 7-decimal units", async () => {
    const xdr = txWith(
      Operation.payment({
        destination: DEST,
        asset: new Asset("USDC", ISSUER),
        amount: "3.5",
      }),
    );
    const insight = await buildTxInsight(xdr, Networks.TESTNET, SIGNER.publicKey());
    expect(insight.operations[0]).toMatchObject({
      kind: "payment",
      assetCode: "USDC",
      assetIssuer: ISSUER,
      amount: "35000000",
    });
  });

  it("summarizes createAccount as XLM leaving the account", async () => {
    const xdr = txWith(Operation.createAccount({ destination: DEST, startingBalance: "5" }));
    const insight = await buildTxInsight(xdr, Networks.TESTNET, SIGNER.publicKey());
    expect(insight.operations[0]).toMatchObject({
      kind: "createAccount",
      destination: DEST,
      assetCode: "XLM",
      amount: "50000000",
    });
    expect(insight.operations[0].label).toContain("5.0000000 XLM");
  });

  it("flags accountMerge as dangerous: it drains the account outright", async () => {
    const xdr = txWith(Operation.accountMerge({ destination: DEST }));
    const insight = await buildTxInsight(xdr, Networks.TESTNET, SIGNER.publicKey());
    expect(insight.operations[0].kind).toBe("accountMerge");
    expect(insight.operations[0].dangerous).toBe(true);
    expect(insight.operations[0].label).toMatch(/ENTIRE account/);
  });

  it("flags a signer-touching setOptions, but not a cosmetic one", async () => {
    // Adding a signer is account takeover with extra steps; changing the home
    // domain is not. The prompt must be able to tell them apart.
    const takeover = await buildTxInsight(
      txWith(Operation.setOptions({ signer: { ed25519PublicKey: OTHER, weight: 1 } })),
      Networks.TESTNET,
      SIGNER.publicKey(),
    );
    expect(takeover.operations[0]).toMatchObject({ kind: "setOptions", dangerous: true });
    expect(takeover.operations[0].label).toMatch(/controls this account/);

    const cosmetic = await buildTxInsight(
      txWith(Operation.setOptions({ homeDomain: "example.com" })),
      Networks.TESTNET,
      SIGNER.publicKey(),
    );
    expect(cosmetic.operations[0].kind).toBe("setOptions");
    expect(cosmetic.operations[0].dangerous).toBeUndefined();
  });

  it("carries the memo verbatim", async () => {
    const xdr = txWith(
      Operation.payment({ destination: DEST, asset: Asset.native(), amount: "1" }),
      Memo.text("invoice 42"),
    );
    const insight = await buildTxInsight(xdr, Networks.TESTNET, SIGNER.publicKey());
    expect(insight.memo).toBe("invoice 42");
  });

  it("surfaces a source mismatch instead of refusing, and reads no balance", async () => {
    // A signature can be a legitimate part of someone else's transaction
    // (multisig, fee bumps), but the user must SEE that this is what they are
    // signing. And the affordability numbers would be the wrong account's.
    const xdr = txWith(
      Operation.payment({ destination: DEST, asset: Asset.native(), amount: "1" }),
    );
    const insight = await buildTxInsight(xdr, Networks.TESTNET, OTHER);
    expect(insight.sourceMismatch).toBe(true);
    expect(insight.balance).toBeUndefined();
    expect(insight.required).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sets the affordability fields when Horizon answers", async () => {
    fundSigner("100.0000000");
    const xdr = txWith(
      Operation.payment({ destination: DEST, asset: Asset.native(), amount: "12.5" }),
    );
    const insight = await buildTxInsight(xdr, Networks.TESTNET, SIGNER.publicKey());
    expect(insight.balance).toBe("1000000000");
    expect(insight.required).toBe((100n + 125_000_000n).toString());
    expect(insight.insufficientFunds).toBeUndefined();
  });

  it("warns when the fee plus outgoing XLM exceed the balance", async () => {
    fundSigner("1.0000000");
    const xdr = txWith(
      Operation.payment({ destination: DEST, asset: Asset.native(), amount: "12.5" }),
    );
    const insight = await buildTxInsight(xdr, Networks.TESTNET, SIGNER.publicKey());
    expect(insight.insufficientFunds).toBe(true);
  });

  it("leaves the affordability fields absent when the read fails", async () => {
    // No numbers is better than wrong numbers: the warning must never run on
    // invented data.
    horizonDown = true;
    const xdr = txWith(
      Operation.payment({ destination: DEST, asset: Asset.native(), amount: "1" }),
    );
    const insight = await buildTxInsight(xdr, Networks.TESTNET, SIGNER.publicKey());
    expect(insight.undecodable).toBe(false);
    expect(insight.balance).toBeUndefined();
    expect(insight.required).toBeUndefined();
    expect(insight.insufficientFunds).toBeUndefined();
  });

  it("marks garbage XDR undecodable, never an empty harmless transaction", async () => {
    const insight = await buildTxInsight("definitely-not-xdr", Networks.TESTNET, OTHER);
    expect(insight.undecodable).toBe(true);
    expect(insight.operations).toEqual([]);
  });
});

describe("decodeSignMessage", () => {
  it("renders printable text verbatim", () => {
    expect(decodeSignMessage("Log in to example.com at 2026-08-12")).toBe(
      "Log in to example.com at 2026-08-12",
    );
  });

  it("never pretends opaque bytes are words", () => {
    expect(decodeSignMessage("\u0000\u0001\u0002")).toBe("(binary data, 3 characters)");
    // Whitespace-only "text" is as unreadable as binary.
    expect(decodeSignMessage("   ")).toBe("(binary data, 3 characters)");
  });
});

describe("summarizeAuthEntry", () => {
  it("marks an unparseable entry undecodable instead of authorizing blind", () => {
    expect(summarizeAuthEntry("not-an-auth-entry")).toEqual({
      invocationCount: 0,
      undecodable: true,
    });
  });
});
