/**
 * Kivuli test bench — the counterparty a solo tester doesn't otherwise have.
 *
 * Stealth receiving cannot be demonstrated alone: the inbox stays empty until
 * someone pays your meta-address, so "install it and see" dead-ends on a fresh
 * machine. This page is that someone. It keeps its own throwaway Stellar
 * keypair (funded by friendbot), pays plain G addresses the way an exchange
 * would, sends real stealth payments through the Opaque SDK, and doubles as
 * the dApp for provider QA against the injected Freighter-compatible API.
 *
 * Stellar TESTNET only. There is no network picker and no mainnet mode: the
 * Opaque contracts are deployed on testnet, friendbot money is free, and a
 * bench that can spend real funds is a bench nobody should be handed.
 *
 * Deliberately dependency-light and framework-free: it is a bench, and a bench
 * that needs its own build story is one more thing to fix before testing.
 */

// MUST come first: the Stellar SDK references bare `Buffer`, so importing
// anything that touches it before this throws "Buffer is not defined" at
// module evaluation and the page never boots at all.
import "../src/polyfills";

import {
  NEW_ACCOUNT_MIN_RESERVE_STROOPS,
  OpaqueClient,
  formatStroopsToXlm,
  isValidMetaAddress,
  keypairSigner,
  parseXlmToStroops,
} from "@opaquecash/stellar";
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

// --- the one network --------------------------------------------------------------------

const PASSPHRASE = Networks.TESTNET; // "Test SDF Network ; September 2015"
const HORIZON = "https://horizon-testnet.stellar.org";
const FRIENDBOT = "https://friendbot.stellar.org";
const EXPLORER = "https://stellar.expert/explorer/testnet";

/** Ten times the base fee. Cheap insurance against testnet fee surges: 0.0001 XLM. */
const FEE = "1000";

// --- tiny DOM helpers -------------------------------------------------------------------

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

const logEl = $("log");

function log(message: string, kind: "info" | "ok" | "err" = "info"): void {
  const time = new Date().toLocaleTimeString();
  const line = document.createElement("div");
  line.className = `log-line log-${kind}`;
  line.textContent = `${time}  ${message}`;
  logEl.appendChild(line);
  logEl.scrollTop = logEl.scrollHeight;
}

function errorText(err: unknown): string {
  if (typeof err === "object" && err !== null) {
    const e = err as { message?: string; code?: unknown };
    const base = e.message ?? JSON.stringify(err);
    return typeof e.code === "string" || typeof e.code === "number"
      ? `${base} (code ${e.code})`
      : base;
  }
  return String(err);
}

/** Run an async action with the button disabled, reporting either outcome. */
async function withButton(btn: HTMLButtonElement, label: string, fn: () => Promise<void>) {
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Working…";
  try {
    await fn();
  } catch (err) {
    log(`${label} failed: ${errorText(err)}`, "err");
  } finally {
    btn.textContent = original;
    btn.disabled = false;
    syncButtons();
  }
}

function short(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-6)}`;
}

/** Fill a result box with labeled explorer links plus an optional note. */
function showResult(
  box: HTMLElement,
  rows: { label: string; value: string; href: string }[],
  note?: string,
): void {
  box.hidden = false;
  box.replaceChildren();
  for (const { label, value, href } of rows) {
    const row = document.createElement("div");
    row.className = "result-row";
    const dt = document.createElement("span");
    dt.className = "result-label";
    dt.textContent = label;
    const link = document.createElement("a");
    link.className = "mono";
    link.href = href;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = value;
    row.append(dt, link);
    box.appendChild(row);
  }
  if (note) {
    const p = document.createElement("p");
    p.className = "hint hint-tight";
    p.textContent = note;
    box.appendChild(p);
  }
}

const txLink = (hash: string) => `${EXPLORER}/tx/${hash}`;
const accountLink = (address: string) => `${EXPLORER}/account/${address}`;

// --- Horizon ----------------------------------------------------------------------------

interface HorizonAccountRecord {
  sequence: string;
  balances: { asset_type: string; balance: string }[];
}

/** GET an account, or null when Horizon says it does not exist (404). */
async function horizonAccount(address: string): Promise<HorizonAccountRecord | null> {
  const res = await fetch(`${HORIZON}/accounts/${encodeURIComponent(address)}`, {
    headers: { Accept: "application/json" },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Horizon account read failed (HTTP ${res.status})`);
  return (await res.json()) as HorizonAccountRecord;
}

function nativeBalance(record: HorizonAccountRecord): string {
  return record.balances.find((b) => b.asset_type === "native")?.balance ?? "0";
}

/** Submit a signed transaction XDR to Horizon, decoding result codes on failure. */
async function submitTx(xdrB64: string): Promise<string> {
  const res = await fetch(`${HORIZON}/transactions`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: `tx=${encodeURIComponent(xdrB64)}`,
  });
  const body = (await res.json()) as {
    hash?: string;
    title?: string;
    extras?: { result_codes?: { transaction?: string; operations?: string[] } };
  };
  if (res.ok && body.hash) return body.hash;
  const codes = body.extras?.result_codes;
  const parts = [codes?.transaction, ...(codes?.operations ?? [])].filter(Boolean);
  throw new Error(
    parts.length
      ? `Horizon rejected the transaction: ${parts.join(", ")}`
      : (body.title ?? `Horizon submission failed (HTTP ${res.status})`),
  );
}

/** Ask friendbot to fund an account. Already-funded is reported, not thrown. */
async function friendbot(address: string): Promise<void> {
  log(`Asking friendbot to fund ${short(address)}…`);
  const res = await fetch(`${FRIENDBOT}?addr=${encodeURIComponent(address)}`);
  if (res.ok) {
    log(`Friendbot funded ${short(address)} with 10,000 XLM`, "ok");
    return;
  }
  let detail = `HTTP ${res.status}`;
  try {
    const body = (await res.json()) as {
      detail?: string;
      title?: string;
      extras?: { result_codes?: { operations?: string[] } };
    };
    const ops = body.extras?.result_codes?.operations ?? [];
    if (ops.includes("op_already_exists")) {
      log(`${short(address)} already exists; friendbot only funds new accounts.`);
      return;
    }
    detail = ops.join(", ") || body.detail || body.title || detail;
  } catch {
    // Non-JSON error body; the status code will have to do.
  }
  throw new Error(`friendbot refused: ${detail}`);
}

// --- amounts ----------------------------------------------------------------------------

/** Parse a decimal XLM string into stroops, rejecting junk before it reaches a tx. */
function parseAmount(text: string): bigint {
  let stroops: bigint;
  try {
    stroops = parseXlmToStroops(text.trim());
  } catch {
    throw new Error(`"${text}" is not an amount in XLM (up to 7 decimal places)`);
  }
  if (stroops <= 0n) throw new Error("amount must be greater than zero");
  return stroops;
}

// --- bench wallet -----------------------------------------------------------------------

const SECRET_KEY = "kivuli:bench:stellar-secret";

function loadBench(): Keypair {
  const stored = localStorage.getItem(SECRET_KEY);
  if (stored) {
    try {
      return Keypair.fromSecret(stored);
    } catch {
      // Corrupt storage: fall through and mint a fresh one.
    }
  }
  const keypair = Keypair.random();
  localStorage.setItem(SECRET_KEY, keypair.secret());
  return keypair;
}

let bench = loadBench();

async function refreshBench(): Promise<void> {
  $("bench-address").textContent = bench.publicKey();
  try {
    const record = await horizonAccount(bench.publicKey());
    $("bench-balance").textContent = record
      ? `${nativeBalance(record)} XLM`
      : "not on the ledger yet (hit friendbot)";
  } catch (err) {
    $("bench-balance").textContent = "read failed";
    log(`Balance read failed: ${errorText(err)}`, "err");
  }
}

/** The bench account's Horizon record, or a pointed refusal when unfunded. */
async function requireBenchAccount(): Promise<HorizonAccountRecord> {
  const record = await horizonAccount(bench.publicKey());
  if (!record) {
    throw new Error("the bench wallet is not funded yet: hit the friendbot button in section 1");
  }
  return record;
}

$("bench-fund").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("bench-fund"), "Friendbot", async () => {
    await friendbot(bench.publicKey());
    await refreshBench();
  });
});

$("bench-refresh").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("bench-refresh"), "Refresh", refreshBench);
});

$("bench-rotate").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("bench-rotate"), "New keypair", async () => {
    // Anything still sitting on the old account is unreachable after this, so
    // make the tester say so out loud.
    const ok = window.confirm(
      "Forget this bench keypair and create a new one? Any XLM still on the old account stays there, unreachable.",
    );
    if (!ok) return;
    localStorage.removeItem(SECRET_KEY);
    bench = loadBench();
    log(`New bench keypair: ${bench.publicKey()}`, "ok");
    await refreshBench();
  });
});

// --- pay a plain address ----------------------------------------------------------------

$("plain-send").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("plain-send"), "Send XLM", async () => {
    const dest = $<HTMLInputElement>("plain-dest").value.trim();
    const result = $("plain-result");
    result.hidden = true;

    if (!/^G[A-Z2-7]{55}$/.test(dest)) {
      throw new Error("that is not a Stellar account address (G plus 55 base32 characters)");
    }
    if (dest === bench.publicKey()) throw new Error("that is the bench wallet itself");
    const stroops = parseAmount($<HTMLInputElement>("plain-amount").value);
    const amount = formatStroopsToXlm(stroops);

    const source = await requireBenchAccount();
    const destExists = (await horizonAccount(dest)) !== null;
    if (!destExists && stroops < NEW_ACCOUNT_MIN_RESERVE_STROOPS) {
      throw new Error(
        `${short(dest)} is not on the ledger yet, so this send must create it: ` +
          `send at least ${formatStroopsToXlm(NEW_ACCOUNT_MIN_RESERVE_STROOPS)} XLM`,
      );
    }

    // createAccount and payment are different operations on Stellar, and a
    // Kivuli receive address is usually brand new. Horizon's 404 above is what
    // decides which one an ordinary wallet would send.
    const tx = new TransactionBuilder(new Account(bench.publicKey(), source.sequence), {
      fee: FEE,
      networkPassphrase: PASSPHRASE,
    })
      .addOperation(
        destExists
          ? Operation.payment({ destination: dest, asset: Asset.native(), amount })
          : Operation.createAccount({ destination: dest, startingBalance: amount }),
      )
      .setTimeout(60)
      .build();
    tx.sign(bench);

    log(`Submitting ${destExists ? "payment" : "createAccount"}: ${amount} XLM to ${short(dest)}…`);
    const hash = await submitTx(tx.toXDR());
    log(`Sent. tx ${hash}`, "ok");

    showResult(
      result,
      [
        { label: destExists ? "Payment tx" : "createAccount tx", value: hash, href: txLink(hash) },
        { label: "Destination", value: dest, href: accountLink(dest) },
      ],
      "If that address came from Kivuli's Receive screen, open the extension: the deposit shows up there after its next scan.",
    );
    await refreshBench();
  });
});

// --- pay a meta-address (stealth) ---------------------------------------------------------

/** Accept the wallet's own copy formats: bare hex, 0x-prefixed, or st:-prefixed. */
function normalizedMeta(value: string): string {
  const v = value.startsWith("st:") ? value.slice(3) : value;
  return v.startsWith("0x") ? v : `0x${v}`;
}

$("meta-send").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("meta-send"), "Send stealth payment", async () => {
    const raw = $<HTMLTextAreaElement>("meta").value.trim();
    const result = $("meta-result");
    result.hidden = true;

    if (!raw) throw new Error("paste a meta-address from Kivuli's Receive screen");
    const meta = normalizedMeta(raw);
    if (!isValidMetaAddress(meta)) {
      throw new Error(
        "that is not a meta-address: expected 0x plus 132 hex characters (an st: prefix is fine)",
      );
    }
    const stroops = parseAmount($<HTMLInputElement>("meta-amount").value);
    if (stroops < NEW_ACCOUNT_MIN_RESERVE_STROOPS) {
      throw new Error(
        `a stealth send creates a brand-new account, so it needs at least ` +
          `${formatStroopsToXlm(NEW_ACCOUNT_MIN_RESERVE_STROOPS)} XLM`,
      );
    }
    await requireBenchAccount();

    const amount = formatStroopsToXlm(stroops);
    log(
      `Sending ${amount} XLM stealth: funding the one-time account, then publishing the announcement (two transactions)…`,
    );
    const client = new OpaqueClient({
      network: "testnet",
      signer: keypairSigner(bench.secret()),
    });

    let sent;
    try {
      sent = await client.payments.send({ to: meta, amountXlm: amount });
    } catch (err) {
      // The funding payment lands before the announce. If the announce leg is
      // what failed, the XLM sits at a one-time account the recipient's
      // scanner will never hear about; say so plainly instead of reporting a
      // generic failure over a silent loss.
      log(
        "If the funding transaction landed but the announce failed, the XLM is sitting at a " +
          "one-time account Kivuli will never discover. Check the bench wallet's recent " +
          `transactions (${accountLink(bench.publicKey())}) before retrying. On testnet ` +
          "that is friendbot money and a lesson, nothing more.",
        "err",
      );
      throw err;
    }

    log(`Sent. One-time account ${sent.stealthStellarAddress}`, "ok");
    log(`payment ${sent.paymentTxHash}`, "ok");
    log(`announce ${sent.announceTxHash}`, "ok");

    showResult(
      result,
      [
        {
          label: "One-time account",
          value: sent.stealthStellarAddress,
          href: accountLink(sent.stealthStellarAddress),
        },
        { label: "Payment tx", value: sent.paymentTxHash, href: txLink(sent.paymentTxHash) },
        { label: "Announce tx", value: sent.announceTxHash, href: txLink(sent.announceTxHash) },
      ],
      "Now open Kivuli. The note appears in the inbox on the next scan (every couple of minutes, or hit Scan now), and sweeping it moves the money to an account you control.",
    );
    await refreshBench();
  });
});

// --- provider smoke tests ---------------------------------------------------------------

/**
 * The injected surface, Freighter-shaped: failures come back as VALUES
 * ({ error: { code, message } }), never rejections. Typed loosely on purpose;
 * the bench's job is to observe what the wallet actually returns.
 */
interface ApiError {
  error?: { code: number; message: string };
}
interface KivuliApi {
  isKivuli?: boolean;
  isConnected(): Promise<{ isConnected?: boolean } & ApiError>;
  isAllowed(): Promise<{ isAllowed?: boolean } & ApiError>;
  requestAccess(): Promise<{ address?: string } & ApiError>;
  getAddress(): Promise<{ address?: string } & ApiError>;
  getNetwork(): Promise<{ network?: string; networkPassphrase?: string } & ApiError>;
  getNetworkDetails(): Promise<
    {
      network?: string;
      networkUrl?: string;
      networkPassphrase?: string;
      sorobanRpcUrl?: string;
    } & ApiError
  >;
  signTransaction(
    xdr: string,
    opts?: { networkPassphrase?: string; address?: string },
  ): Promise<{ signedTxXdr?: string; signerAddress?: string } & ApiError>;
  signMessage(
    message: string,
    opts?: { networkPassphrase?: string; address?: string },
  ): Promise<{ signedMessage?: string; signerAddress?: string } & ApiError>;
  on?(event: string, listener: (data: unknown) => void): void;
}

interface FoundProvider {
  api: KivuliApi;
  name: string;
}

let provider: FoundProvider | null = null;
let connected: string | null = null;
let lastSignedXdr: string | null = null;
let listening = false;

/** Unwrap a Freighter-style result, turning the error-as-value into a throw. */
function unwrap<T extends ApiError>(method: string, res: T): T {
  if (res && typeof res === "object" && res.error) {
    throw new Error(`${method} returned { error }: ${res.error.message} (code ${res.error.code})`);
  }
  return res;
}

function findProvider(): FoundProvider | null {
  // src/inpage/provider.ts declares these globals as `unknown`, so the cast
  // here is the bench trusting the page the same way a real dApp does.
  const w = window as unknown as { kivuli?: KivuliApi; freighterApi?: KivuliApi };
  if (w.kivuli) return { api: w.kivuli, name: "window.kivuli" };
  if (w.freighterApi) return { api: w.freighterApi, name: "window.freighterApi" };
  return null;
}

function detectProvider(): void {
  const found = findProvider();
  const status = $("provider-status");
  if (!found) {
    status.textContent =
      "No injected wallet found. Load the extension unpacked, then reload this page.";
    return;
  }
  const already = provider !== null;
  provider = found;
  status.textContent = `Found ${found.name}${found.api.isKivuli ? " (Kivuli)" : ""}.`;
  status.className = "hint";
  syncButtons();
  if (already) return;

  log(`Provider found at ${found.name}`, "ok");
  // Prove the presence probes and the error-as-value plumbing before any
  // button is pressed: both calls are free and neither needs a grant.
  void (async () => {
    try {
      const conn = unwrap("isConnected", await found.api.isConnected());
      const allowed = unwrap("isAllowed", await found.api.isAllowed());
      log(`isConnected → ${conn.isConnected}, isAllowed → ${allowed.isAllowed}`);
    } catch (err) {
      log(errorText(err), "err");
    }
  })();

  // The background pushes these to connected origins; log them so lock/unlock
  // and connect flows are visible from the page's side.
  if (!listening && found.api.on) {
    listening = true;
    found.api.on("accountsChanged", (data) => {
      log(`event accountsChanged → ${JSON.stringify(data)}`);
      const list = data as string[] | undefined;
      connected = list?.[0] ?? null;
      renderConnection();
      syncButtons();
    });
    found.api.on("connect", (data) => log(`event connect → ${JSON.stringify(data)}`));
  }
}

function renderConnection(): void {
  $("connection").hidden = !connected;
  $("connected-address").textContent = connected ?? "-";
}

function requireProvider(): KivuliApi {
  if (!provider) throw new Error("no injected wallet; install Kivuli and reload");
  return provider.api;
}

function requireConnected(): string {
  if (!connected) throw new Error("run requestAccess first");
  return connected;
}

function syncButtons(): void {
  const hasProvider = provider !== null;
  for (const id of ["t-access", "t-network", "t-details"]) {
    $<HTMLButtonElement>(id).disabled = !hasProvider;
  }
  const hasAccount = hasProvider && connected !== null;
  for (const id of ["t-message", "t-fund", "t-tx", "t-foreign", "t-garbage"]) {
    $<HTMLButtonElement>(id).disabled = !hasAccount;
  }
  $<HTMLButtonElement>("t-submit").disabled = lastSignedXdr === null;
}

$("t-access").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("t-access"), "requestAccess", async () => {
    const res = unwrap("requestAccess", await requireProvider().requestAccess());
    if (!res.address) throw new Error("requestAccess returned no address");
    connected = res.address;
    renderConnection();
    log(`requestAccess → ${res.address}`, "ok");
    log(
      "That address should be unique to this origin: compare it with Kivuli's own wallet and with what any other connected site reports.",
    );
  });
});

$("t-network").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("t-network"), "getNetwork", async () => {
    const res = unwrap("getNetwork", await requireProvider().getNetwork());
    log(`getNetwork → ${JSON.stringify(res)}`, "ok");
    if (res.network !== "TESTNET" || res.networkPassphrase !== PASSPHRASE) {
      log("Expected TESTNET with the SDF testnet passphrase; this bench only speaks testnet.", "err");
    }
  });
});

$("t-details").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("t-details"), "getNetworkDetails", async () => {
    const res = unwrap("getNetworkDetails", await requireProvider().getNetworkDetails());
    log(`getNetworkDetails → ${JSON.stringify(res)}`, "ok");
  });
});

$("t-message").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("t-message"), "signMessage", async () => {
    const message = `Kivuli test bench, ${new Date().toISOString()}`;
    log(`signMessage: "${message}" (approve it in Kivuli)…`);
    const res = unwrap("signMessage", await requireProvider().signMessage(message));
    log(`signMessage → ${res.signedMessage} (signer ${res.signerAddress})`, "ok");
  });
});

$("t-fund").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("t-fund"), "Friendbot connected account", async () => {
    await friendbot(requireConnected());
  });
});

$("t-tx").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("t-tx"), "signTransaction", async () => {
    const api = requireProvider();
    const address = requireConnected();
    const source = await horizonAccount(address);
    if (!source) {
      throw new Error(
        "the connected account is not on the ledger yet: hit the friendbot button first",
      );
    }
    if ((await horizonAccount(bench.publicKey())) === null) {
      throw new Error("fund the bench wallet (section 1) so the payment has a real destination");
    }

    // A 5-minute window instead of the send panels' 60 seconds: this XDR waits
    // for a human to read the prompt, and maybe to press Submit afterwards.
    const tx = new TransactionBuilder(new Account(address, source.sequence), {
      fee: FEE,
      networkPassphrase: PASSPHRASE,
    })
      .addOperation(
        Operation.payment({
          destination: bench.publicKey(),
          asset: Asset.native(),
          amount: "0.1",
        }),
      )
      .setTimeout(300)
      .build();

    log("signTransaction: a 0.1 XLM payment back to the bench wallet (approve it in Kivuli)…");
    const res = unwrap(
      "signTransaction",
      await api.signTransaction(tx.toXDR(), { networkPassphrase: PASSPHRASE, address }),
    );
    if (!res.signedTxXdr) throw new Error("signTransaction returned no signed XDR");
    lastSignedXdr = res.signedTxXdr;
    log(`signTransaction → signed by ${res.signerAddress}. Press Submit to broadcast it.`, "ok");
  });
});

$("t-submit").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("t-submit"), "Submit signed XDR", async () => {
    const xdr = lastSignedXdr;
    if (!xdr) throw new Error("sign a transaction first");
    // Spent on submission: the sequence number is consumed either way, so a
    // second press would only broadcast a stale envelope Horizon rejects.
    lastSignedXdr = null;
    const hash = await submitTx(xdr);
    log(`Submitted. tx ${hash}`, "ok");
    log(`${txLink(hash)}`);
    await refreshBench();
  });
});

// --- adversarial ------------------------------------------------------------------------

$("t-foreign").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("t-foreign"), "foreign-source signTransaction", async () => {
    const api = requireProvider();
    const address = requireConnected();
    // Source is the BENCH wallet, not this origin's account. Sequence "0" is
    // fine: this envelope exists to drive the prompt and is never submitted.
    const tx = new TransactionBuilder(new Account(bench.publicKey(), "0"), {
      fee: FEE,
      networkPassphrase: PASSPHRASE,
    })
      .addOperation(
        Operation.payment({ destination: address, asset: Asset.native(), amount: "0.1" }),
      )
      .setTimeout(300)
      .build();

    log(
      "signTransaction with a FOREIGN source account (the bench wallet). Kivuli's prompt must warn that the source is not this site's account; reject it.",
    );
    const res = await api.signTransaction(tx.toXDR());
    if (res.error) {
      log(`Rejected: ${res.error.message} (code ${res.error.code})`, "ok");
    } else {
      log(
        "Kivuli returned a signature for a foreign-source transaction. A co-signature can be legitimate, but only if the prompt warned about the mismatch plainly. If it did not, that is a bug.",
        "err",
      );
    }
  });
});

$("t-garbage").addEventListener("click", () => {
  void withButton($<HTMLButtonElement>("t-garbage"), "binary-garbage signMessage", async () => {
    const api = requireProvider();
    requireConnected();
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const garbage = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
    log(
      "signMessage with 32 random bytes. The prompt should present this as unreadable data, not pretend it is text.",
    );
    const res = await api.signMessage(garbage);
    if (res.error) {
      log(`Refused or rejected: ${res.error.message} (code ${res.error.code})`, "ok");
    } else {
      log(
        `Signed: ${res.signedMessage}. Fine, as long as the prompt showed raw bytes rather than mangled text.`,
        "ok",
      );
    }
  });
});

// --- boot -------------------------------------------------------------------------------

$("clear-log").addEventListener("click", () => logEl.replaceChildren());

renderConnection();
syncButtons();
void refreshBench();
detectProvider();
log("Bench ready. Stellar testnet only: friendbot the bench wallet to begin.");

// Providers that inject late (extension service worker still starting) are
// common; look again shortly after load so a slow injector isn't mistaken for
// a missing one.
setTimeout(detectProvider, 800);
