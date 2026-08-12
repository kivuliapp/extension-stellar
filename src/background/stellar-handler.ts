/**
 * Provider method dispatch for one origin, Freighter-compatible. Complete
 * disposition matrix: every method lands in exactly one bucket - handled,
 * approval-gated, deliberately unsupported, or 4200. Never a raw throw to the
 * page.
 *
 * The per-origin isolation IS the product: `getAddress` and every signature
 * answer with the account derived for THIS origin alone. There is no method
 * that names any other account, and no read proxy — Stellar dApps bring their
 * own Horizon/RPC endpoints, so unlike an EVM wallet nothing here needs to
 * forward reads.
 */

import { Buffer } from "buffer";
import { authorizeEntry, xdr } from "@stellar/stellar-sdk";
import {
  INVALID_PARAMS,
  ProviderRpcError,
  UNAUTHORIZED,
  unsupportedMethod,
} from "../lib/errors";
import { getSettings, activeStellarNetwork, horizonUrl, sorobanRpcUrl } from "../lib/config";
import { buildTxInsight, decodeSignMessage, summarizeAuthEntry } from "./decode";
import { stellarAddressFor, stellarKeypairFor } from "./derivation";
import { broadcastToOrigin as broadcast } from "./ports";
import { requestApproval } from "./approvals";
import { getConnection, recordConnection } from "./origin-tracker";
import { touchActivity, vaultStatus } from "./keyring";
import { getClient } from "./opaque-session";
import { TransactionBuilder } from "@stellar/stellar-sdk";

interface SignOpts {
  networkPassphrase?: string;
  address?: string;
}

export async function handleProviderRequest(
  origin: string,
  method: string,
  params: unknown,
): Promise<unknown> {
  const p = (params ?? {}) as Record<string, unknown>;

  switch (method) {
    // --- presence + network (free: nothing about the user) ---------------------------
    case "isConnected":
      // "Is the extension here", not "is this site allowed" — the Freighter
      // meaning. Allowance is isAllowed below.
      return { isConnected: true };
    case "getNetwork": {
      const network = await activeNetwork();
      return {
        network: networkLabel(network.id),
        networkPassphrase: network.networkPassphrase,
      };
    }
    case "getNetworkDetails": {
      const settings = await getSettings();
      const network = activeStellarNetwork(settings);
      return {
        network: networkLabel(network.id),
        networkUrl: horizonUrl(settings),
        networkPassphrase: network.networkPassphrase,
        sorobanRpcUrl: sorobanRpcUrl(settings),
      };
    }

    // --- connection ------------------------------------------------------------------
    case "requestAccess":
      return { address: await connect(origin) };
    case "setAllowed":
      await connect(origin);
      return { isAllowed: true };
    case "isAllowed":
      return { isAllowed: (await getConnection(origin)) !== null };
    case "getAddress": {
      // The Freighter contract: an empty address, not an error, for a site
      // that has no grant (or a locked wallet — deliberately the same answer,
      // so an unconnected page gets no lock-state oracle).
      const entry = await getConnection(origin);
      const unlocked = (await vaultStatus()).unlocked;
      return { address: entry && unlocked ? entry.address : "" };
    }

    // --- signing (approval-gated) ------------------------------------------------------
    case "signTransaction":
      return signTransaction(origin, p);
    case "signMessage":
      return signMessage(origin, p);
    case "signAuthEntry":
      return signAuthEntry(origin, p);

    case "signBlob":
      // Deliberately unsupported: unreviewable bytes are a phishing footgun.
      throw unsupportedMethod("signBlob");

    default:
      throw unsupportedMethod(method);
  }
}

function networkLabel(id: string): string {
  return id === "testnet" ? "TESTNET" : id.toUpperCase();
}

async function activeNetwork() {
  return activeStellarNetwork(await getSettings());
}

async function requireUnlocked(): Promise<void> {
  const status = await vaultStatus();
  if (!status.initialized) {
    throw new ProviderRpcError(
      UNAUTHORIZED,
      "Kivuli has no wallet yet - open the extension to create one.",
    );
  }
  if (!status.unlocked) {
    throw new ProviderRpcError(UNAUTHORIZED, "Kivuli is locked - open the extension to unlock.");
  }
}

async function connect(origin: string): Promise<string> {
  await requireUnlocked();
  const existing = await getConnection(origin);
  if (existing) return existing.address;

  // Derive first so the prompt can show the address this site will really get.
  // Derivation is deterministic and records nothing, so doing it before consent
  // commits to nothing — a rejected approval leaves no trace.
  const address = await stellarAddressFor(origin);
  await requestApproval({
    origin,
    request: {
      type: "connect",
      address,
      // Which network the site will see: the prompt says it so nobody is
      // surprised by what the site reports after connect.
      networkName: (await activeNetwork()).name,
    },
  });
  await recordConnection(origin, address);
  await touchActivity();
  broadcast(origin, "connect", {
    networkPassphrase: (await activeNetwork()).networkPassphrase,
  });
  broadcast(origin, "accountsChanged", [address]);
  return address;
}

/**
 * The account this origin is connected as, or a refusal. `requested` is the
 * page's opts.address: naming a different account than the origin's own is
 * refused outright — this wallet has exactly one account per origin, and
 * signing as anyone else is the isolation bug the design exists to prevent.
 */
async function requireConnectedAddress(origin: string, requested?: string): Promise<string> {
  await requireUnlocked();
  const entry = await getConnection(origin);
  if (!entry) {
    throw new ProviderRpcError(UNAUTHORIZED, "Connect this site to Kivuli first.");
  }
  if (requested && requested !== entry.address) {
    throw new ProviderRpcError(
      UNAUTHORIZED,
      "That address does not belong to this site's Kivuli wallet.",
    );
  }
  return entry.address;
}

/** The page's passphrase must name the ACTIVE network, or the answer would be
 *  a signature for a network the wallet is not on. */
async function requireActivePassphrase(requested?: string): Promise<string> {
  const network = await activeNetwork();
  if (requested && requested !== network.networkPassphrase) {
    throw new ProviderRpcError(
      INVALID_PARAMS,
      `Kivuli is on ${network.name}; this request names a different network.`,
    );
  }
  return network.networkPassphrase;
}

async function signTransaction(
  origin: string,
  p: Record<string, unknown>,
): Promise<{ signedTxXdr: string; signerAddress: string }> {
  const txXdr = typeof p.xdr === "string" ? p.xdr : undefined;
  if (!txXdr) {
    throw new ProviderRpcError(INVALID_PARAMS, "signTransaction needs a transaction XDR.");
  }
  const opts = (p.opts ?? {}) as SignOpts;
  const address = await requireConnectedAddress(origin, opts.address);
  const passphrase = await requireActivePassphrase(opts.networkPassphrase);

  const insight = await buildTxInsight(txXdr, passphrase, address);
  await requestApproval({
    origin,
    request: { type: "sign_transaction", xdr: txXdr, insight },
  });
  await touchActivity();

  // Sign EXACTLY the XDR the approval displayed.
  const tx = TransactionBuilder.fromXDR(txXdr, passphrase);
  const keypair = await stellarKeypairFor(origin);
  tx.sign(keypair);
  return { signedTxXdr: tx.toXDR(), signerAddress: address };
}

async function signMessage(
  origin: string,
  p: Record<string, unknown>,
): Promise<{ signedMessage: string; signerAddress: string }> {
  const message = typeof p.message === "string" ? p.message : undefined;
  if (message === undefined) {
    throw new ProviderRpcError(INVALID_PARAMS, "signMessage needs a message to sign.");
  }
  const opts = (p.opts ?? {}) as SignOpts;
  const address = await requireConnectedAddress(origin, opts.address);

  await requestApproval({
    origin,
    request: {
      type: "sign_message",
      message,
      decoded: decodeSignMessage(message),
    },
  });
  await touchActivity();

  const keypair = await stellarKeypairFor(origin);
  const signature = keypair.sign(Buffer.from(message, "utf8"));
  return {
    signedMessage: Buffer.from(signature).toString("base64"),
    signerAddress: address,
  };
}

async function signAuthEntry(
  origin: string,
  p: Record<string, unknown>,
): Promise<{ signedAuthEntry: string; signerAddress: string }> {
  const entryXdr = typeof p.entryXdr === "string" ? p.entryXdr : undefined;
  if (!entryXdr) {
    throw new ProviderRpcError(INVALID_PARAMS, "signAuthEntry needs an authorization entry.");
  }
  const opts = (p.opts ?? {}) as SignOpts;
  const address = await requireConnectedAddress(origin, opts.address);
  const passphrase = await requireActivePassphrase(opts.networkPassphrase);

  await requestApproval({
    origin,
    request: {
      type: "sign_auth_entry",
      entryXdr,
      summary: summarizeAuthEntry(entryXdr),
    },
  });
  await touchActivity();

  const entry = xdr.SorobanAuthorizationEntry.fromXDR(entryXdr, "base64");
  const keypair = await stellarKeypairFor(origin);
  // Bounded validity so the signature cannot be replayed indefinitely: about
  // ten minutes of ledgers past now.
  const client = await getClient();
  const validUntil = (await client.rpc.getLatestLedger()) + 120;
  const signed = await authorizeEntry(entry, keypair, validUntil, passphrase);
  return { signedAuthEntry: signed.toXDR("base64"), signerAddress: address };
}
