/**
 * Honest approvals: turn the XDR a site wants signed into what actually
 * changes for the user. Every operation is summarized in order; the ones that
 * can take over or drain the account (merges, signer and threshold changes,
 * sponsorship revocations) are flagged dangerous so the prompt renders them as
 * a hard warning instead of a neutral row. An XDR that does not parse is
 * marked undecodable — "cannot decode, sign at your own risk" — never
 * presented as an empty, harmless-looking transaction.
 */

import {
  FeeBumpTransaction,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import type { AuthEntrySummary, OperationSummary, TxInsight } from "../lib/messages";
import { horizonAccount, nativeBalanceStroops, xlmToStroops } from "./stellar-rpc";

function short(address: string): string {
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

/**
 * Parse and summarize a transaction for the approval prompt.
 *
 * `signerAddress` is the per-origin account being asked to sign; a source
 * mismatch is surfaced rather than refused because a signature can be a valid
 * part of someone else's transaction (multisig, fee bumps) — but the user must
 * see that this is what they are signing.
 */
export async function buildTxInsight(
  txXdr: string,
  networkPassphrase: string,
  signerAddress: string,
): Promise<TxInsight> {
  let tx: Transaction | FeeBumpTransaction;
  try {
    tx = TransactionBuilder.fromXDR(txXdr, networkPassphrase);
  } catch {
    return {
      operations: [],
      fee: "0",
      sourceAccount: "",
      undecodable: true,
    };
  }

  const inner = tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx;
  const operations = inner.operations.map(summarizeOperation);
  const fee = BigInt(tx.fee);
  const memo =
    inner.memo && inner.memo.type !== "none" && inner.memo.value != null
      ? inner.memo.value.toString()
      : undefined;
  const sourceAccount = inner.source;
  const sourceMismatch = sourceAccount !== signerAddress;

  const insight: TxInsight = {
    operations,
    fee: fee.toString(),
    ...(memo ? { memo } : {}),
    sourceAccount,
    ...(sourceMismatch ? { sourceMismatch: true } : {}),
    undecodable: false,
  };

  // Affordability, best-effort and only on real numbers: fee plus XLM leaving
  // the account. A failed read leaves the fields absent, never invented.
  if (!sourceMismatch) {
    try {
      const account = await horizonAccount(sourceAccount);
      const balance = nativeBalanceStroops(account);
      if (balance !== null) {
        const outgoing = operations.reduce((sum, op) => {
          if ((op.kind === "payment" || op.kind === "createAccount") && op.assetCode === "XLM") {
            return sum + BigInt(op.amount ?? "0");
          }
          return sum;
        }, 0n);
        const required = fee + outgoing;
        insight.balance = balance.toString();
        insight.required = required.toString();
        if (balance < required) insight.insufficientFunds = true;
      }
    } catch {
      // no numbers is better than wrong numbers
    }
  }
  return insight;
}

function summarizeOperation(op: Operation): OperationSummary {
  switch (op.type) {
    case "payment": {
      const native = op.asset.isNative();
      const amount = native ? xlmToStroops(op.amount).toString() : assetRaw(op.amount);
      return {
        kind: "payment",
        label: `Send ${op.amount} ${native ? "XLM" : op.asset.getCode()} to ${short(op.destination)}`,
        destination: op.destination,
        assetCode: native ? "XLM" : op.asset.getCode(),
        ...(native ? {} : { assetIssuer: op.asset.getIssuer() }),
        amount,
      };
    }
    case "createAccount":
      return {
        kind: "createAccount",
        label: `Create account ${short(op.destination)} with ${op.startingBalance} XLM`,
        destination: op.destination,
        assetCode: "XLM",
        amount: xlmToStroops(op.startingBalance).toString(),
      };
    case "pathPaymentStrictSend":
    case "pathPaymentStrictReceive": {
      const sendCode = op.sendAsset.isNative() ? "XLM" : op.sendAsset.getCode();
      const destCode = op.destAsset.isNative() ? "XLM" : op.destAsset.getCode();
      return {
        kind: "pathPayment",
        label: `Swap ${sendCode} for ${destCode}, paid to ${short(op.destination)}`,
        destination: op.destination,
        assetCode: destCode,
      };
    }
    case "changeTrust": {
      const code = typeof op.line === "object" && "getCode" in op.line ? op.line.getCode() : "asset";
      const removing = op.limit === "0";
      return {
        kind: "changeTrust",
        label: removing ? `Remove the ${code} trustline` : `Allow this account to hold ${code}`,
        assetCode: code,
      };
    }
    case "accountMerge":
      return {
        kind: "accountMerge",
        label: `Merge this ENTIRE account into ${short(op.destination)}`,
        destination: op.destination,
        dangerous: true,
      };
    case "setOptions": {
      const touchesControl =
        op.signer !== undefined ||
        op.masterWeight !== undefined ||
        op.lowThreshold !== undefined ||
        op.medThreshold !== undefined ||
        op.highThreshold !== undefined;
      return {
        kind: "setOptions",
        label: touchesControl
          ? "Change who controls this account (signers or thresholds)"
          : "Change account options",
        ...(touchesControl ? { dangerous: true } : {}),
      };
    }
    case "manageData":
      return {
        kind: "manageData",
        label: op.value == null ? `Remove data entry "${op.name}"` : `Set data entry "${op.name}"`,
      };
    case "invokeHostFunction": {
      const detail = invokeDetail(op);
      return {
        kind: "invokeContract",
        label: detail
          ? `Call ${detail.functionName} on contract ${short(detail.contractId)}`
          : "Call a Soroban contract",
        ...(detail ?? {}),
      };
    }
    case "revokeSponsorship":
      return {
        kind: "other",
        label: "Revoke a sponsorship (may strand reserves)",
        dangerous: true,
      };
    default:
      return { kind: "other", label: `${op.type} operation` };
  }
}

function invokeDetail(
  op: Operation.InvokeHostFunction,
): { contractId: string; functionName: string } | null {
  try {
    const func = op.func;
    if (func.switch().name !== "hostFunctionTypeInvokeContract") return null;
    const invocation = func.invokeContract();
    const contract = invocation.contractAddress();
    const contractId = StrKey.encodeContract(contract.contractId());
    return {
      contractId,
      functionName: invocation.functionName().toString(),
    };
  } catch {
    return null;
  }
}

/** Issued-asset op amount ("12.5") → raw 7-decimal units string. */
function assetRaw(amount: string): string {
  const [whole = "0", frac = ""] = amount.split(".");
  return (BigInt(whole) * 10_000_000n + BigInt((frac + "0000000").slice(0, 7) || "0")).toString();
}

/**
 * The display form of a message a site wants signed. Printable text renders
 * verbatim; anything else renders as its byte length so the prompt never
 * pretends opaque bytes are words.
 */
export function decodeSignMessage(message: string): string {
  if (/^[\x20-\x7E\s]*$/.test(message) && message.trim().length > 0) return message;
  return `(binary data, ${message.length} characters)`;
}

/** Summarize a Soroban authorization entry for the approval prompt. */
export function summarizeAuthEntry(entryXdr: string): AuthEntrySummary {
  try {
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(entryXdr, "base64");
    const root = entry.rootInvocation();
    let contractId: string | undefined;
    let functionName: string | undefined;
    const fn = root.function();
    if (fn.switch().name === "sorobanAuthorizedFunctionTypeContractFn") {
      const contractFn = fn.contractFn();
      contractId = StrKey.encodeContract(contractFn.contractAddress().contractId());
      functionName = contractFn.functionName().toString();
    }
    const invocationCount = countInvocations(root);
    return {
      ...(contractId ? { contractId } : {}),
      ...(functionName ? { functionName } : {}),
      invocationCount,
    };
  } catch {
    return { invocationCount: 0, undecodable: true };
  }
}

function countInvocations(node: xdr.SorobanAuthorizedInvocation): number {
  return 1 + node.subInvocations().reduce((sum, sub) => sum + countInvocations(sub), 0);
}
