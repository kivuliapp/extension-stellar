/**
 * Wallet-initiated sends: XLM or issued assets, from a received payment
 * (stealth note) or a per-site wallet, to a plain G address or a stealth
 * meta-address.
 *
 * A stealth send is TWO transactions, in a fixed order:
 *   1. the transfer: an ordinary createAccount/payment funding the one-time
 *      account derived for the recipient — nothing on-chain names them;
 *   2. the announcement: a Soroban invocation of the stealth-announcer that
 *      publishes the ephemeral public key + view tag the recipient's scanner
 *      needs to FIND the money.
 * A Soroban host-function op cannot share a transaction with a classic op, so
 * the two legs cannot be atomic. The failure mode that matters is leg 1
 * landing and leg 2 not: the money is gone from the sender and undiscoverable
 * by the recipient. That is why the pending-announce record is written BEFORE
 * any value moves, keyed by ladder INDEX (never a key), and retried on every
 * scan tick until the announcement lands.
 *
 * The ephemeral secret comes from the seed-derived send ladder
 * (receive.ts), so a service-worker death between the legs loses nothing:
 * the retry re-derives the exact same announcement from the stored index.
 */

import { Account, Asset, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { keypairSigner } from "@opaquecash/stellar";
import {
  deriveStealthStellarKeypairFromStealthPrivKey,
  isValidMetaAddress,
  reconstructStealthPrivateKey,
} from "@opaquecash/stellar/crypto";
import type { SendEstimate, SendSource } from "../lib/messages";
import { activeStellarNetwork, getSettings } from "../lib/config";
import { recordActivity, pendingActivity, updateActivityStatus } from "./activity";
import { stellarKeypairFor } from "./derivation";
import { listConnections } from "./origin-tracker";
import { getClient, getIdentity } from "./opaque-session";
import { deriveSendEphemeral, nextSendIndex } from "./receive";
import { getRawOutput, scannerState } from "./scanner";
import {
  maxSendableStroops,
  resolveSendValue,
  resolveTokenSendValue,
  sendWithReclamp,
  tokenSendBlockerCopy,
  totalSendCost,
  type SendCosts,
} from "./send-budget";
import { stealthForEphemeral } from "./stealth";
import {
  currentStellarNetwork,
  feeStats,
  horizonAccount,
  minimumBalanceStroops,
  networkReserves,
  nativeBalanceStroops,
  stroopsToXlm,
  submitTransaction,
  transactionStatus,
  type HorizonAccount,
} from "./stellar-rpc";
import { assetBalancesOfAccount } from "./tokens";

const TX_TIMEOUT_SECONDS = 180;

// --- sources ------------------------------------------------------------------------------

/** Cheap listing: notes carry cached balances, site wallets read live later. */
export async function listSendSources(): Promise<SendSource[]> {
  const [scan, connections] = await Promise.all([scannerState(), listConnections()]);
  const notes: SendSource[] = scan.outputs
    .filter((o) => !o.sweptTo)
    .map((o) => ({
      id: `note:${o.id}`,
      kind: "payment" as const,
      address: o.stealthAddress,
      balance: o.balance,
      ...(o.tokenBalances ? { tokenBalances: o.tokenBalances } : {}),
      receivedAt: o.discoveredAt,
    }));
  const wallets: SendSource[] = connections.map((c) => ({
    id: `dapp:${c.origin}`,
    kind: "site-wallet" as const,
    address: c.address,
    balance: null,
    origin: c.origin,
    receivedAt: c.connectedAt,
  }));
  return [...notes, ...wallets];
}

/** Every source with balances HYDRATED: one round trip for the whole send sheet. */
export async function listSpendableSources(): Promise<SendSource[]> {
  const sources = await listSendSources();
  const out: SendSource[] = [];
  for (const source of sources) {
    if (source.balance !== null) {
      out.push(source);
      continue;
    }
    try {
      const account = await horizonAccount(source.address);
      const balance = nativeBalanceStroops(account);
      const tokenBalances = assetBalancesOfAccount(account);
      out.push({
        ...source,
        balance: (balance ?? 0n).toString(),
        ...(tokenBalances ? { tokenBalances } : {}),
      });
    } catch {
      out.push(source); // unreadable stays null — unknown, not zero
    }
  }
  return out;
}

// --- keys ---------------------------------------------------------------------------------

/**
 * The signing key behind a source id, resolved through the same guards a send
 * uses: a disconnected site or a vanished note is refused, never derived
 * blind. Returns the S… strkey secret. Shared by the signer below and by the
 * passcode-gated Settings export (keys:reveal re-verifies the passcode first).
 */
export async function privateKeyForSource(sourceId: string): Promise<string> {
  return (await keypairForSource(sourceId)).secret();
}

async function keypairForSource(sourceId: string): Promise<Keypair> {
  if (sourceId.startsWith("dapp:")) {
    const origin = sourceId.slice("dapp:".length);
    const connected = (await listConnections()).some((c) => c.origin === origin);
    if (!connected) throw new Error("This site is no longer connected.");
    return stellarKeypairFor(origin);
  }
  if (sourceId.startsWith("note:")) {
    const raw = await getRawOutput(sourceId.slice("note:".length));
    if (!raw) throw new Error("This payment is no longer available.");
    const identity = await getIdentity();
    const stealthPrivKey = reconstructStealthPrivateKey({
      viewingKey: identity.viewingKey,
      spendingKey: identity.spendingKey,
      ephemeralPubKey: hexToBytes(raw.ephemeralPublicKey),
    });
    return deriveStealthStellarKeypairFromStealthPrivKey(stealthPrivKey);
  }
  throw new Error("Unknown send source.");
}

// --- destination shapes -------------------------------------------------------------------

export function isMetaAddress(value: string): boolean {
  const v = value.startsWith("st:") ? value.slice(3) : value;
  return isValidMetaAddress(v.startsWith("0x") ? v : `0x${v}`);
}

function normalizedMeta(value: string): string {
  const v = value.startsWith("st:") ? value.slice(3) : value;
  return v.startsWith("0x") ? v : `0x${v}`;
}

export function isStellarAddress(value: string): boolean {
  return /^G[A-Z2-7]{55}$/.test(value);
}

// --- quoting ------------------------------------------------------------------------------

interface Prepared {
  sourceAddress: string;
  account: HorizonAccount;
  balance: bigint;
  costs: SendCosts;
  /** Concrete transfer destination: the G address, or the derived one-time account. */
  destination: string;
  destinationExists: boolean;
  stealth?: {
    recipientMeta: string;
  };
}

async function prepare(params: {
  sourceId: string;
  to: string;
  token?: string;
}): Promise<Prepared> {
  const { sourceId, to } = params;
  const keypair = await keypairForSource(sourceId);
  const sourceAddress = keypair.publicKey();
  const account = await horizonAccount(sourceAddress);
  if (!account) throw new Error("This source holds nothing to send.");

  const [{ baseReserve }, fees, settings] = await Promise.all([
    networkReserves(),
    feeStats(),
    getSettings(),
  ]);
  const network = activeStellarNetwork(settings);

  const stealth = isMetaAddress(to);
  let destination: string;
  if (stealth) {
    // Quoted against a representative one-time account (index not claimed
    // yet): fresh accounts never exist, so the createAccount minimum applies.
    const probe = stealthForEphemeral(normalizedMeta(to), await deriveSendEphemeral(0));
    destination = probe.stealthStellarAddress;
  } else if (isStellarAddress(to)) {
    destination = to;
  } else {
    throw new Error("Enter a Stellar address or a meta-address.");
  }

  const destinationExists = stealth ? false : (await horizonAccount(destination)) !== null;
  const costs: SendCosts = {
    fee: fees.normal,
    announceFee: stealth ? network.announceFeeStroops : 0n,
    reserve: minimumBalanceStroops(account, baseReserve),
    // A createAccount below the new account's own reserve fails on-chain.
    newAccountMinimum: destinationExists ? 0n : 2n * baseReserve,
  };
  return {
    sourceAddress,
    account,
    balance: nativeBalanceStroops(account) ?? 0n,
    costs,
    destination,
    destinationExists,
    ...(stealth ? { stealth: { recipientMeta: normalizedMeta(to) } } : {}),
  };
}

export async function quoteSend(params: {
  sourceId: string;
  to: string;
  amount: string;
  max?: boolean;
  token?: string;
}): Promise<SendEstimate> {
  const prepared = await prepare(params);
  const requested = BigInt(params.amount || "0");

  if (params.token) {
    const tokenBalance = await tokenBalanceOfSource(prepared, params.token);
    const resolution = resolveTokenSendValue({
      requested,
      max: params.max === true,
      tokenBalance,
      nativeBalance: prepared.balance,
      costs: prepared.costs,
    });
    const [symbol] = params.token.split(":");
    return {
      fee: totalSendCost(prepared.costs).toString(),
      balance: prepared.balance.toString(),
      maxSendable: tokenBalance.toString(),
      blocker: tokenSendBlockerCopy(resolution, symbol || "asset", 7),
    };
  }

  const resolution = resolveSendValue({
    requested,
    max: params.max === true,
    balance: prepared.balance,
    costs: prepared.costs,
  });
  return {
    fee: totalSendCost(prepared.costs).toString(),
    balance: prepared.balance.toString(),
    maxSendable: maxSendableStroops(prepared.balance, prepared.costs).toString(),
    blocker: sendBlockerCopy(resolution),
  };
}

function sendBlockerCopy(
  resolution: ReturnType<typeof resolveSendValue>,
): string | undefined {
  switch (resolution.kind) {
    case "ok":
      return undefined;
    case "nothing-to-send":
      return "After the fee and the account's reserve, there is nothing to send.";
    case "insufficient":
      return `This source is ${stroopsToXlm(resolution.missing)} XLM short of that amount.`;
    case "below-account-minimum":
      return `New Stellar accounts must start with at least ${stroopsToXlm(resolution.minimum)} XLM.`;
  }
}

async function tokenBalanceOfSource(prepared: Prepared, assetId: string): Promise<bigint> {
  const balances = assetBalancesOfAccount(prepared.account);
  const line = balances?.[assetId];
  return line ? BigInt(line.raw) : 0n;
}

// --- submitting ---------------------------------------------------------------------------

export async function submitSend(params: {
  sourceId: string;
  to: string;
  amount: string;
  max?: boolean;
  token?: string;
}): Promise<{ txHash: string; amount: string }> {
  const prepared = await prepare(params);
  const keypair = await keypairForSource(params.sourceId);
  const requested = BigInt(params.amount || "0");

  if (params.token) {
    return submitTokenSend(params, prepared, keypair, requested);
  }
  if (prepared.stealth) {
    return submitStealthSend(params, prepared, keypair, requested);
  }

  const resolution = resolveSendValue({
    requested,
    max: params.max === true,
    balance: prepared.balance,
    costs: prepared.costs,
  });
  if (resolution.kind !== "ok") {
    throw new Error(sendBlockerCopy(resolution) ?? "This send cannot go through.");
  }

  const { result, value } = await sendWithReclamp({
    max: params.max === true,
    value: resolution.value,
    refreshCeiling: async () => {
      const account = await horizonAccount(prepared.sourceAddress);
      const balance = account ? (nativeBalanceStroops(account) ?? 0n) : 0n;
      return maxSendableStroops(balance, prepared.costs);
    },
    submit: (v) =>
      submitNativeTransfer({
        keypair,
        destination: prepared.destination,
        destinationExists: prepared.destinationExists,
        amountStroops: v,
        feeStroops: prepared.costs.fee,
      }),
  });

  await recordActivity({
    kind: "send",
    status: "pending",
    chain: "stellar",
    networkId: (await currentStellarNetwork()).id,
    txHash: result.hash,
    counterparty: prepared.destination,
    amount: value.toString(),
  });
  void confirmWhenIncluded(result.hash);
  return { txHash: result.hash, amount: value.toString() };
}

async function submitTokenSend(
  params: { sourceId: string; to: string; amount: string; max?: boolean; token?: string },
  prepared: Prepared,
  keypair: Keypair,
  requested: bigint,
): Promise<{ txHash: string; amount: string }> {
  const assetId = params.token as string;
  const [code, issuer] = assetId.split(":");
  if (!code || !issuer) throw new Error("Unknown asset.");
  if (prepared.stealth) {
    // The stealth rail is XLM-only in this build: a one-time account cannot
    // hold an issued asset without a trustline, and opening one would need the
    // recipient's key before the recipient knows the account exists.
    throw new Error("Assets can be sent to Stellar addresses, not meta-addresses, in this build.");
  }
  const tokenBalance = await tokenBalanceOfSource(prepared, assetId);
  const resolution = resolveTokenSendValue({
    requested,
    max: params.max === true,
    tokenBalance,
    nativeBalance: prepared.balance,
    costs: prepared.costs,
  });
  if (resolution.kind !== "ok") {
    throw new Error(
      tokenSendBlockerCopy(resolution, code, 7) ?? "This send cannot go through.",
    );
  }

  const account = new Account(prepared.sourceAddress, prepared.account.sequence);
  const tx = new TransactionBuilder(account, {
    fee: prepared.costs.fee.toString(),
    networkPassphrase: (await currentStellarNetwork()).networkPassphrase,
  })
    .addOperation(
      Operation.payment({
        destination: prepared.destination,
        asset: new Asset(code, issuer),
        amount: formatAsset7(resolution.value),
      }),
    )
    .setTimeout(TX_TIMEOUT_SECONDS)
    .build();
  tx.sign(keypair);

  let hash: string;
  try {
    hash = (await submitTransaction(tx.toXDR())).hash;
  } catch (err) {
    throw shapeTokenSendError(err, code);
  }

  await recordActivity({
    kind: "send",
    status: "pending",
    chain: "stellar",
    networkId: (await currentStellarNetwork()).id,
    txHash: hash,
    counterparty: prepared.destination,
    amount: resolution.value.toString(),
    tokenSymbol: code,
    tokenDecimals: 7,
  });
  void confirmWhenIncluded(hash);
  return { txHash: hash, amount: resolution.value.toString() };
}

/** Horizon's op codes, translated for the two failures every asset send risks. */
function shapeTokenSendError(err: unknown, code: string): unknown {
  const message = err instanceof Error ? err.message : "";
  if (/op_no_trust/.test(message)) {
    return new Error(`The recipient has no ${code} trustline, so they cannot hold it yet.`);
  }
  if (/op_no_destination/.test(message)) {
    return new Error("That account does not exist yet; fund it with XLM first.");
  }
  return err;
}

async function submitStealthSend(
  params: { sourceId: string; to: string; amount: string; max?: boolean },
  prepared: Prepared,
  keypair: Keypair,
  requested: bigint,
): Promise<{ txHash: string; amount: string }> {
  const recipientMeta = prepared.stealth?.recipientMeta as string;

  const resolution = resolveSendValue({
    requested,
    max: params.max === true,
    balance: prepared.balance,
    costs: prepared.costs,
  });
  if (resolution.kind !== "ok") {
    throw new Error(sendBlockerCopy(resolution) ?? "This send cannot go through.");
  }

  // Claim an index and derive the REAL one-time account (the quote used a
  // representative one). Every send takes its own index: the ephemeral public
  // key is published, and sharing one across payments links the recipients.
  const index = await nextSendIndex();
  const ephemeral = await deriveSendEphemeral(index);
  const derived = stealthForEphemeral(recipientMeta, ephemeral);

  // The announcement's survival plan is written BEFORE any value moves. If
  // this worker dies between the legs, the scan tick re-derives the identical
  // announcement from the index and retries until it lands.
  await savePendingAnnounce({
    sourceId: params.sourceId,
    index,
    stealthAddress: derived.stealthStellarAddress,
    recipient: recipientMeta,
    createdAt: Date.now(),
    networkId: (await currentStellarNetwork()).id,
  });

  const { result, value } = await sendWithReclamp({
    max: params.max === true,
    value: resolution.value,
    refreshCeiling: async () => {
      const account = await horizonAccount(prepared.sourceAddress);
      const balance = account ? (nativeBalanceStroops(account) ?? 0n) : 0n;
      return maxSendableStroops(balance, prepared.costs);
    },
    submit: (v) =>
      submitNativeTransfer({
        keypair,
        destination: derived.stealthStellarAddress,
        destinationExists: false,
        amountStroops: v,
        feeStroops: prepared.costs.fee,
      }),
  });

  await recordActivity({
    kind: "send",
    status: "pending",
    chain: "stellar",
    networkId: (await currentStellarNetwork()).id,
    txHash: result.hash,
    counterparty: recipientMeta,
    amount: value.toString(),
    stealthAddress: derived.stealthStellarAddress,
  });
  void confirmWhenIncluded(result.hash);

  // Leg 2, awaited so the common case completes inline; the pending record
  // above is the recovery path, not the primary one.
  try {
    await publishAnnounce(keypair, index, recipientMeta);
    await removePendingAnnounce(derived.stealthStellarAddress);
  } catch (err) {
    console.warn("[kivuli] announce leg failed; the scan tick will retry:", err);
  }
  return { txHash: result.hash, amount: value.toString() };
}

/** One classic transfer: createAccount for unfunded destinations, payment otherwise. */
async function submitNativeTransfer(opts: {
  keypair: Keypair;
  destination: string;
  destinationExists: boolean;
  amountStroops: bigint;
  feeStroops: bigint;
}): Promise<{ hash: string }> {
  const source = opts.keypair.publicKey();
  const account = await horizonAccount(source);
  if (!account) throw new Error("This source holds nothing to send.");
  const amount = stroopsToXlm(opts.amountStroops);
  const builder = new TransactionBuilder(new Account(source, account.sequence), {
    fee: opts.feeStroops.toString(),
    networkPassphrase: (await currentStellarNetwork()).networkPassphrase,
  });
  builder.addOperation(
    opts.destinationExists
      ? Operation.payment({
          destination: opts.destination,
          asset: Asset.native(),
          amount,
        })
      : Operation.createAccount({
          destination: opts.destination,
          startingBalance: amount,
        }),
  );
  const tx = builder.setTimeout(TX_TIMEOUT_SECONDS).build();
  tx.sign(opts.keypair);
  return submitTransaction(tx.toXDR());
}

/**
 * The announce leg: re-derives everything from (recipient meta, index) so it
 * can run from the send path AND from the retry loop with identical results.
 * The derivation runs against the RECIPIENT's meta-address — deriving against
 * our own would announce a view tag the recipient's scanner can never match,
 * and the money would be paid but never found.
 */
async function publishAnnounce(
  keypair: Keypair,
  index: number,
  recipientMeta: string,
): Promise<string> {
  const ephemeral = await deriveSendEphemeral(index);
  const derived = stealthForEphemeral(recipientMeta, ephemeral);
  const client = await getClient();
  return client.contracts.stealthAnnouncer.announce({
    stealthAddress: hexToBytes(derived.stealthAddress),
    ephemeralPubKey: derived.ephemeralPubKey,
    metadata: derived.metadata,
    signer: keypairSigner(keypair),
  });
}

// --- pending announcements ----------------------------------------------------------------

const PENDING_ANNOUNCE_KEY = "kivuli:pending-announce";

/** Stores the ladder INDEX, never a key: the retry re-derives what it needs. */
interface PendingAnnounce {
  sourceId: string;
  index: number;
  /** The one-time account leg 1 funded — the join key into the activity list. */
  stealthAddress: string;
  /** Recipient meta-address the announcement re-derives against. */
  recipient: string;
  createdAt: number;
  networkId?: string;
  attempts?: number;
  lastError?: string;
}

async function readPending(): Promise<PendingAnnounce[]> {
  return (
    ((await chrome.storage.local.get(PENDING_ANNOUNCE_KEY))[
      PENDING_ANNOUNCE_KEY
    ] as PendingAnnounce[]) ?? []
  );
}

async function writePending(entries: PendingAnnounce[]): Promise<void> {
  await chrome.storage.local.set({ [PENDING_ANNOUNCE_KEY]: entries });
}

async function savePendingAnnounce(entry: PendingAnnounce): Promise<void> {
  const entries = await readPending();
  entries.push(entry);
  await writePending(entries);
}

async function removePendingAnnounce(stealthAddress: string): Promise<void> {
  const entries = await readPending();
  await writePending(entries.filter((e) => e.stealthAddress !== stealthAddress));
}

/** Stealth addresses whose announcements have not landed (drives announcePending). */
export async function pendingAnnounceAddresses(): Promise<string[]> {
  return (await readPending()).map((e) => e.stealthAddress);
}

/** Wallet erase / new identity: the queue belongs to the outgoing wallet. */
export async function clearPendingAnnounces(): Promise<void> {
  await chrome.storage.local.remove(PENDING_ANNOUNCE_KEY);
}

/** How long an unfunded pending announce may linger before it is dropped. */
const PENDING_ANNOUNCE_TTL_MS = 60 * 60_000;

/**
 * Retry every stuck announcement. Runs on each scan tick and on demand from
 * the history's "Retry now". Active network only. An entry older than the TTL
 * whose one-time account never got funded is dropped: its transfer leg never
 * landed, so there is nothing to announce.
 *
 * The announcement moves no value, so when the original source can no longer
 * pay its fee, ANY funded source may sign it instead.
 */
export async function retryPendingAnnounces(): Promise<void> {
  const network = await currentStellarNetwork();
  const entries = await readPending();
  if (entries.length === 0) return;
  const keep: PendingAnnounce[] = [];

  for (const entry of entries) {
    if (entry.networkId && entry.networkId !== network.id) {
      keep.push(entry); // another network's business; retried when it is active
      continue;
    }
    try {
      const funded = (await horizonAccount(entry.stealthAddress)) !== null;
      if (!funded) {
        // Transfer leg never landed. Give it the TTL to appear, then let go.
        if (Date.now() - entry.createdAt < PENDING_ANNOUNCE_TTL_MS) keep.push(entry);
        continue;
      }
      const keypair = await announcingKeypair(entry.sourceId);
      await publishAnnounce(keypair, entry.index, entry.recipient);
      // Landed: not kept.
    } catch (err) {
      keep.push({
        ...entry,
        attempts: (entry.attempts ?? 0) + 1,
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
  }
  await writePending(keep);
}

/** The original source if it can still pay a fee, else any funded source. */
async function announcingKeypair(sourceId: string): Promise<Keypair> {
  try {
    const keypair = await keypairForSource(sourceId);
    const account = await horizonAccount(keypair.publicKey());
    if (account) return keypair;
  } catch {
    // fall through to the search below
  }
  for (const source of await listSendSources()) {
    if (source.id === sourceId) continue;
    try {
      const keypair = await keypairForSource(source.id);
      if (await horizonAccount(keypair.publicKey())) return keypair;
    } catch {
      // try the next one
    }
  }
  throw new Error("No funded source can sign the announcement right now.");
}

// --- confirmation -------------------------------------------------------------------------

/** Poll a submitted transaction to settle its history row. Dies with the SW;
 *  reconcilePendingActivity is the durable path. */
async function confirmWhenIncluded(hash: string): Promise<void> {
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 5_000));
    try {
      const status = await transactionStatus(hash);
      if (status) {
        await updateActivityStatus(hash, status.successful ? "confirmed" : "failed");
        return;
      }
    } catch {
      // transient read failure; keep polling
    }
  }
}

/**
 * Settle `pending` history rows from Horizon. confirmWhenIncluded dies with
 * the service worker, so the scan tick calls this to finish the job.
 */
export async function reconcilePendingActivity(): Promise<void> {
  const pending = await pendingActivity();
  for (const entry of pending) {
    if (!entry.txHash) continue;
    try {
      const status = await transactionStatus(entry.txHash);
      if (status) {
        await updateActivityStatus(entry.txHash, status.successful ? "confirmed" : "failed");
      } else if (Date.now() - entry.timestamp > 30 * 60_000) {
        // A transaction Horizon has never seen after this long is not coming:
        // its time bound expired with the envelope.
        await updateActivityStatus(entry.txHash, "failed");
      }
    } catch {
      // transient; the next tick tries again
    }
  }
}

// --- misc ---------------------------------------------------------------------------------

/** User-facing XLM string → stroops ("1.5" → 15000000n). */
export function xlmToStroopsInput(amount: string): bigint {
  const [whole = "0", frac = ""] = amount.trim().split(".");
  if (!/^\d*$/.test(whole) || !/^\d*$/.test(frac) || frac.length > 7) {
    throw new Error("Enter an XLM amount.");
  }
  return BigInt(whole || "0") * 10_000_000n + BigInt((frac + "0000000").slice(0, 7) || "0");
}

/** Raw 7-decimal asset units → op amount string. */
function formatAsset7(raw: bigint): string {
  const whole = raw / 10_000_000n;
  const frac = (raw % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

function hexToBytes(hex: string): Uint8Array {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}
