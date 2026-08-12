/**
 * Provider error shapes, serializable across the message bridge. The numeric
 * codes follow the EIP-1193 convention (4001 rejected, 4100 unauthorized,
 * 4200 unsupported, 4900 disconnected) because wallet tooling across
 * ecosystems — Freighter's API included — converged on them, and inventing a
 * new numbering would only make dApp error handling guess.
 */

export interface SerializedError {
  code: number;
  message: string;
  data?: unknown;
}

export class ProviderRpcError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = "ProviderRpcError";
    this.code = code;
    this.data = data;
  }

  serialize(): SerializedError {
    return { code: this.code, message: this.message, data: this.data };
  }
}

// EIP-1193 §4.4 / EIP-1474
export const USER_REJECTED = 4001;
export const UNAUTHORIZED = 4100;
export const UNSUPPORTED_METHOD = 4200;
export const DISCONNECTED = 4900;
export const CHAIN_DISCONNECTED = 4901;
// EIP-3085/3326: chain not added to the wallet.
export const UNRECOGNIZED_CHAIN = 4902;
export const INVALID_PARAMS = -32602;
export const INTERNAL_ERROR = -32603;

export const userRejected = (what = "request") =>
  new ProviderRpcError(USER_REJECTED, `User rejected the ${what}.`);

export const unsupportedMethod = (method: string) =>
  new ProviderRpcError(UNSUPPORTED_METHOD, `Kivuli does not support "${method}".`);

/**
 * Rebuild a bridge-serialized error as a real Error for the dApp side.
 *
 * `new Error(message)` creates `message` as a NON-enumerable own property and
 * Object.assign's [[Set]] keeps it that way, so dApp-side JSON.stringify(err)
 * used to render `{"code":4001}` with the words missing. The message property
 * is redefined enumerable so serialized logs carry the sentence, not just a
 * number; code and data arrive enumerable via Object.assign as before.
 */
export function rehydrateProviderError(serialized: SerializedError): Error {
  const err = Object.assign(new Error(serialized.message), serialized);
  Object.defineProperty(err, "message", {
    value: serialized.message,
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return err;
}

export function toSerializedError(err: unknown): SerializedError {
  if (err instanceof ProviderRpcError) return err.serialize();
  if (err && typeof err === "object" && "code" in err && "message" in err) {
    const e = err as { code: unknown; message: unknown; data?: unknown };
    if (typeof e.code === "number" && typeof e.message === "string") {
      return { code: e.code, message: e.message, data: e.data };
    }
  }
  return {
    code: INTERNAL_ERROR,
    message: err instanceof Error ? err.message : String(err),
  };
}
