/**
 * Inbox sheet (opens from the Tokens-tab quarantine line): money that arrived
 * through the inbox but hasn't been moved into a wallet yet. Lists every scanned
 * output with its discovery time, surfaces the scanner's last-check / in-progress
 * / failure states (a failed check must never present as a completed one), offers
 * "Check now" (scanNow), and a per-output move with a wallet picker plus a
 * paste-a-destination fallback — an output may have no wallet to sweep into.
 */

import { useState } from "react";
import { Inbox } from "lucide-react";
import {
  Badge,
  Banner,
  Button,
  EmptyState,
  Input,
  ListRow,
  Modal,
  Select,
  SkeletonList,
  type SelectOption,
} from "../../components";
import { formatRelativeTime, formatUnits, truncateMiddle } from "../../lib/format";
import { useServices, useSession } from "../../state/provider";
import type { Account, ChainKey, ScannedOutput, ScannerSnapshot } from "../../services/types";
import type { ServiceData } from "./useServiceData";
import { CHAIN_DISPLAY, CHAIN_NATIVE, isWaiting, messageOf, noteState, noteTokenEntries } from "./lib";

/** Sentinel Select value for "paste an address instead" — never an account id. */
const CUSTOM = "__custom__";

function isChainAddress(_chain: ChainKey, value: string): boolean {
  return /^G[A-Z2-7]{55}$/.test(value);
}

function isZeroish(balance: string): boolean {
  try {
    return BigInt(balance) === 0n;
  } catch {
    return false;
  }
}

/** "5 XLM", "0.15 USDC", or "5 XLM + 0.15 USDC" for a mixed note. */
function outputAmount(output: ScannedOutput): string | null {
  const tokens = noteTokenEntries(output);
  const parts: string[] = [];
  // The native line hides only when tokens carry the story and there is no
  // native money to speak of; a "0 XLM + 0.15 USDC" reads like a bug.
  if (output.balance != null && !(tokens.length > 0 && isZeroish(output.balance))) {
    const native = CHAIN_NATIVE[output.chain];
    parts.push(`${formatUnits(output.balance, native.decimals)} ${native.symbol}`);
  }
  for (const [, t] of tokens) parts.push(`${formatUnits(t.raw, t.decimals)} ${t.symbol}`);
  return parts.length > 0 ? parts.join(" + ") : null;
}

export function InboxSheet({
  open,
  onClose,
  inbox,
}: {
  open: boolean;
  onClose: () => void;
  inbox: ServiceData<ScannerSnapshot>;
}) {
  const service = useServices();
  const accounts = useSession((s) => s.accounts);
  const pushToast = useSession((s) => s.pushToast);

  const [checking, setChecking] = useState(false);
  const [target, setTarget] = useState<ScannedOutput | null>(null);

  const snapshot = inbox.data;
  const scanning = checking || snapshot?.scanning === true;
  // Actionable notes first; everything else is history and sinks.
  const outputs = [...(snapshot?.outputs ?? [])].sort(
    (a, b) =>
      Number(!isWaiting(a, snapshot?.dustFloor)) - Number(!isWaiting(b, snapshot?.dustFloor)) ||
      b.discoveredAt - a.discoveredAt,
  );

  const close = () => {
    setTarget(null);
    onClose();
  };

  const checkNow = async () => {
    setChecking(true);
    try {
      // scanNow emits "changed" on completion — Home's inbox data refreshes itself.
      await service.scanNow();
    } catch (err) {
      pushToast("error", "Couldn't check for new money", messageOf(err));
    } finally {
      setChecking(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={target ? "Move this money" : "Quarantine"}
      sheet
    >
      {target ? (
        <MoveForm
          key={target.id}
          output={target}
          // The note being moved is itself an account now, and it sorts first —
          // so leaving it in the list made "Move money" default to sweeping the
          // address back to itself, burning the gas and marking it moved.
          accounts={accounts.filter(
            (a) => a.chain === target.chain && a.address !== target.stealthAddress,
          )}
          onBack={() => setTarget(null)}
          onDone={(destination) => {
            setTarget(null);
            pushToast("success", "Money moved", `Now in ${destination}.`);
          }}
        />
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-body-sm text-content-muted m-0">
            Money that just arrived waits here until you move it into a wallet.
          </p>

          {snapshot?.error != null && snapshot.error !== "" && (
            <Banner variant="warning" title="The last check didn't finish">
              {snapshot.error}
            </Banner>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="text-caption text-content-muted" aria-live="polite">
              {scanning
                ? "Checking for new money…"
                : snapshot?.lastScanAt != null
                  ? `Last checked ${formatRelativeTime(snapshot.lastScanAt)}`
                  : "Not checked yet"}
            </span>
            <Button size="sm" variant="secondary" loading={scanning} onClick={() => void checkNow()}>
              Check now
            </Button>
          </div>

          {snapshot == null && inbox.status === "loading" ? (
            <SkeletonList rows={3} />
          ) : snapshot == null && inbox.error != null ? (
            <Banner
              variant={inbox.error.code === "offline" ? "warning" : "danger"}
              title="Couldn't load your incoming money"
              action={
                <Button size="sm" variant="secondary" onClick={inbox.reload}>
                  Retry
                </Button>
              }
            >
              {inbox.error.message}
            </Banner>
          ) : outputs.length === 0 ? (
            <EmptyState
              icon={<Inbox size={22} aria-hidden="true" />}
              title="Nothing waiting"
              body="New money lands here first, then you move it into a wallet."
            />
          ) : (
            <div className="flex flex-col -mx-1">
              {outputs.map((output) => {
                const state = noteState(output, snapshot?.dustFloor);
                const actionable = state === "movable";
                return (
                  <ListRow
                    key={output.id}
                    onPress={actionable ? () => setTarget(output) : undefined}
                    aria-label={
                      actionable
                        ? `Move ${outputAmount(output) ?? "incoming money"} on ${CHAIN_DISPLAY[output.chain]}`
                        : undefined
                    }
                    className={actionable ? undefined : "opacity-60"}
                    title={outputAmount(output) ?? "Amount on its way"}
                    subtitle={
                      state === "nothing-to-move"
                        ? `${CHAIN_DISPLAY[output.chain]} · already moved, or nothing arrived here`
                        : state === "token-only"
                          ? `${CHAIN_DISPLAY[output.chain]} · asset money waits here until this address holds XLM for the network fee`
                          : `${CHAIN_DISPLAY[output.chain]} · ${formatRelativeTime(output.discoveredAt)}`
                    }
                    trailing={
                      state === "moved" ? (
                        <Badge variant="success">Moved</Badge>
                      ) : state === "nothing-to-move" ? (
                        <Badge variant="neutral">Nothing to move</Badge>
                      ) : state === "token-only" ? (
                        <Badge variant="neutral">Can't move yet</Badge>
                      ) : (
                        <span className="text-caption text-accent">Move</span>
                      )
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

/**
 * Destination picker for one output: same-chain wallets first, with "somewhere
 * else" always available — a pasted chain-valid address must work (the service
 * sweep() contract), because an output may have no same-chain wallet at all.
 */
function MoveForm({
  output,
  accounts,
  onBack,
  onDone,
}: {
  output: ScannedOutput;
  /** Same-chain wallets only — the picker never offers a cross-chain destination. */
  accounts: Account[];
  onBack: () => void;
  onDone: (destinationLabel: string) => void;
}) {
  const service = useServices();
  const pushToast = useSession((s) => s.pushToast);

  const [dest, setDest] = useState<string>(accounts[0]?.id ?? CUSTOM);
  const [address, setAddress] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const custom = dest === CUSTOM;
  const trimmed = address.trim();
  const addressValid = isChainAddress(output.chain, trimmed);
  const canSubmit = custom ? addressValid : dest !== "";

  const options: SelectOption[] = [
    ...accounts.map((a) => ({
      value: a.id,
      label: `${a.label} · ${truncateMiddle(a.address)}`,
    })),
    { value: CUSTOM, label: "Somewhere else: enter an address" },
  ];

  const submit = async () => {
    setSubmitting(true);
    try {
      await service.sweep(output.id, custom ? trimmed : dest);
      const account = accounts.find((a) => a.id === dest);
      onDone(account ? account.label : "the address you entered");
    } catch (err) {
      pushToast("error", "Couldn't move this money", messageOf(err));
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <ListRow
        title={outputAmount(output) ?? "Amount on its way"}
        subtitle={`${CHAIN_DISPLAY[output.chain]} · arrived ${formatRelativeTime(output.discoveredAt)}`}
      />

      <Select
        label="Move to"
        options={options}
        value={dest}
        onChange={(e) => setDest(e.target.value)}
        disabled={submitting}
        hint={
          accounts.length === 0
            ? `No ${CHAIN_DISPLAY[output.chain]} wallet here yet. Paste an address to receive it.`
            : undefined
        }
      />

      {custom && (
        <Input
          label={`${CHAIN_DISPLAY[output.chain]} address`}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="G…"
          mono
          disabled={submitting}
          error={
            trimmed !== "" && !addressValid
              ? `That doesn't look like a ${CHAIN_DISPLAY[output.chain]} address.`
              : undefined
          }
        />
      )}

      <div className="flex flex-col gap-2 mt-1">
        <Button full loading={submitting} disabled={!canSubmit} onClick={() => void submit()}>
          Move money
        </Button>
        <Button full variant="ghost" disabled={submitting} onClick={onBack}>
          Back
        </Button>
      </div>
    </div>
  );
}
