/**
 * Approval queue. Requests persist in chrome.storage.session (survives the ~30s SW idle
 * kill while the user reads the prompt; cleared on browser exit), resolvers live in SW
 * memory. Approvals surface via chrome.windows.create popup windows -
 * chrome.action.openPopup() needs a user gesture a dApp request does not have.
 *
 * SW-restart contract (spec 1.7): the requesting dApp's in-flight promise rides the
 * content-script port, and the bridge rejects everything pending with 4001 when that
 * port dies. So on SW startup we just drop stale queue entries; nothing dangles.
 */

import type { PendingApproval } from "../lib/messages";
import { ProviderRpcError, USER_REJECTED, userRejected } from "../lib/errors";

const QUEUE_KEY = "kivuli:approvals";

type Queue = Record<string, PendingApproval>;

/**
 * What the user decided, not just that they agreed. Kept as a struct so a
 * future prompt that collects a choice (a spending cap, a network, a wallet
 * lifetime) can travel it back to the caller without reshaping every resolver.
 */
export interface ApprovalDecision {
  /** No per-approval choices in this build. */
  _none?: never;
}

const resolvers = new Map<
  string,
  {
    resolve: (decision: ApprovalDecision) => void;
    reject: (err: ProviderRpcError) => void;
    windowId?: number;
  }
>();

async function readQueue(): Promise<Queue> {
  return ((await chrome.storage.session.get(QUEUE_KEY))[QUEUE_KEY] as Queue) ?? {};
}

async function writeQueue(queue: Queue): Promise<void> {
  await chrome.storage.session.set({ [QUEUE_KEY]: queue });
}

/** Drop queue entries whose resolvers died with a previous SW instance. */
export async function pruneStaleApprovals(): Promise<void> {
  const queue = await readQueue();
  const alive: Queue = {};
  for (const [id, entry] of Object.entries(queue)) {
    if (resolvers.has(id)) alive[id] = entry;
  }
  await writeQueue(alive);
}

export async function listApprovals(): Promise<PendingApproval[]> {
  const queue = await readQueue();
  return Object.values(queue).sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * Enqueue and surface an approval; resolves when the user approves, throws 4001 on
 * reject / window close / lock.
 */
/**
 * How many prompts one site may have open at once. Each approval opens a
 * focused window, so without a ceiling a hostile page loops eth_sendTransaction
 * and buries the browser under wallet popups the user cannot get out from
 * under.
 */
const MAX_PENDING_PER_ORIGIN = 3;

export async function requestApproval(
  approval: Omit<PendingApproval, "id" | "createdAt">,
): Promise<ApprovalDecision> {
  const existing = Object.values(await readQueue()).filter(
    (a) => a.origin === approval.origin,
  ).length;
  if (existing >= MAX_PENDING_PER_ORIGIN) {
    throw new ProviderRpcError(
      USER_REJECTED,
      "Too many pending requests from this site. Answer or close the open ones first.",
    );
  }

  const id = crypto.randomUUID();
  const entry: PendingApproval = { ...approval, id, createdAt: Date.now() };
  const queue = await readQueue();
  queue[id] = entry;
  await writeQueue(queue);

  const done = new Promise<ApprovalDecision>((resolve, reject) => {
    resolvers.set(id, { resolve, reject });
  });

  const win = await chrome.windows.create({
    url: chrome.runtime.getURL(`src/ui/popup.html#/approval/${id}`),
    type: "popup",
    width: 380,
    height: 640,
    focused: true,
  });
  const resolver = resolvers.get(id);
  if (resolver) resolver.windowId = win.id;

  try {
    return await done;
  } finally {
    resolvers.delete(id);
    const remaining = await readQueue();
    delete remaining[id];
    await writeQueue(remaining);
  }
}

export async function resolveApproval(
  id: string,
  approve: boolean,
  decision: ApprovalDecision = {},
): Promise<void> {
  const resolver = resolvers.get(id);
  if (!resolver) {
    // Orphan from a dead SW instance; the dApp side was already rejected by the
    // bridge. Clean up, then fail loudly — an approve here must NOT report success
    // to the popup when nothing was signed and the dApp already saw a 4001.
    const queue = await readQueue();
    delete queue[id];
    await writeQueue(queue);
    throw new Error("Approval expired - the request was already cancelled.");
  }
  if (approve) resolver.resolve(decision);
  else resolver.reject(userRejected());
}

/** Reject an approval when its window is closed without a decision. */
export function handleWindowRemoved(windowId: number): void {
  for (const [, resolver] of resolvers) {
    if (resolver.windowId === windowId) {
      resolver.reject(new ProviderRpcError(USER_REJECTED, "Approval window was closed."));
    }
  }
}

/** Reject everything pending (e.g. on lock). */
export function rejectAllApprovals(reason: string): void {
  for (const [, resolver] of resolvers) {
    resolver.reject(new ProviderRpcError(USER_REJECTED, reason));
  }
}
