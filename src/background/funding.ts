/**
 * Phase-1 manual funding: sweep a scanned stealth note's XLM to a per-dApp
 * wallet. The sweep self-signs with the reconstructed one-time key and
 * broadcasts via Horizon - no external wallet, no linkable fee payer. Issued
 * assets never move through a sweep: this build's sweep moves only XLM, and a
 * token-only note waits for the send flow to grow trustline support.
 *
 * Stellar wrinkle: an account cannot spend its minimum reserve (1 XLM for a
 * bare account), so a sweep moves `balance - reserve - fee` and the reserve
 * stays behind at the one-time address. Merging the account would recover it,
 * but a merge names the destination in a way a payment does not, and this
 * build takes the quieter path.
 */

import { reconstructStealthPrivateKey } from "@opaquecash/stellar/crypto";
import { getRawOutput, markSwept } from "./scanner";
import { getClient, getIdentity } from "./opaque-session";
import { touchActivity } from "./keyring";
import { recordActivity } from "./activity";
import { isChainEnabled } from "../lib/config";
import {
  currentStellarNetwork,
  horizonAccount,
  minimumBalanceStroops,
  networkReserves,
  nativeBalanceStroops,
} from "./stellar-rpc";

function hexToBytes(hex: string): Uint8Array {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function sweepOutputTo(
  outputId: string,
  destination: string,
): Promise<{ chain: string; tx: string }> {
  const raw = await getRawOutput(outputId);
  if (!raw) throw new Error("Unknown output");
  // Backstop for a cache written by a build with more chains enabled: scannerState
  // already hides those notes, so reaching here means a stale id, not a live sweep.
  if (!isChainEnabled(raw.chain)) {
    throw new Error(`This build doesn't support sweeping on ${raw.chain}`);
  }

  const account = await horizonAccount(raw.stealthAddress);
  const balance = nativeBalanceStroops(account);
  if (!account || balance === null) throw new Error("This note holds nothing to sweep.");
  const { baseFee, baseReserve } = await networkReserves();
  const spendable = balance - minimumBalanceStroops(account, baseReserve) - baseFee;
  if (spendable <= 0n) {
    throw new Error("This note's balance cannot cover its own reserve and fee.");
  }

  const identity = await getIdentity();
  const stealthPrivKey = reconstructStealthPrivateKey({
    viewingKey: identity.viewingKey,
    spendingKey: identity.spendingKey,
    ephemeralPubKey: hexToBytes(raw.ephemeralPublicKey),
  });

  const client = await getClient();
  const txHash = await client.payments.sweep({
    stealthPrivKey,
    destination,
    amountStroops: spendable,
  });

  await markSwept(outputId, destination);
  await recordActivity({
    // The SDK's sweep resolves once accepted by Horizon, so this is "sent", not "settled".
    kind: "sweep",
    status: "pending",
    chain: "stellar",
    networkId: (await currentStellarNetwork()).id,
    txHash,
    // Where it went. A sweep has no counterparty in the usual sense — both ends
    // are the user — so labelling the destination as one made the history read
    // as if they had been paid by their own wallet.
    counterparty: destination,
    amount: spendable.toString(),
  });
  await touchActivity();
  return { chain: raw.chain, tx: txHash };
}
