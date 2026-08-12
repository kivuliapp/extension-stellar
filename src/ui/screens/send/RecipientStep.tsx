/**
 * SEND-01 — recipient. One field ("@handle, address, or meta-address") with
 * live resolution (debounced ~300ms), the public-recipient visibility note,
 * and RECENTS rows. No continue button: a valid recipient opens the "Choose
 * what to send" sheet.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar, Banner, Button, Card, Input, SectionLabel, SkeletonList, Spinner } from "../../components";
import { useServices, useSession } from "../../state/provider";
import type { RecipientResolution } from "../../services/types";
import {
  buildRecents,
  INVALID_RECIPIENT_COPY,
  loadError,
  resolveAnyChain,
  type Load,
  type RecentRecipient,
} from "./flow";
import { StepBody } from "./parts";

const RESOLVE_DEBOUNCE_MS = 300;

export function RecipientStep({
  input,
  resolution,
  onInput,
  onResolved,
  onOpenAssets,
}: {
  input: string;
  resolution: RecipientResolution | null;
  onInput: (value: string) => void;
  onResolved: (res: RecipientResolution | null) => void;
  onOpenAssets: () => void;
}) {
  const service = useServices();
  const pushToast = useSession((s) => s.pushToast);

  // --- live resolution (race-guarded, retryable) --------------------------------------
  const [resolving, setResolving] = useState(false);
  const [failure, setFailure] = useState<{ message: string; offline: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);
  const resolutionRef = useRef(resolution);
  resolutionRef.current = resolution;
  const onResolvedRef = useRef(onResolved);
  onResolvedRef.current = onResolved;

  useEffect(() => {
    // Depend on the raw input: the parent nulls `resolution` on every keystroke, so
    // whitespace-only edits (trimmed value unchanged) must still re-run and re-resolve
    // or the field is stranded with no resolution, no spinner, and no error.
    const trimmed = input.trim();
    if (!trimmed) {
      seq.current++;
      setResolving(false);
      setFailure(null);
      return;
    }
    // Already resolved for this exact input (e.g. returning from a later stage).
    if (resolutionRef.current?.input === trimmed) return;
    const mine = ++seq.current;
    setFailure(null);
    setResolving(true);
    const timer = setTimeout(() => {
      resolveAnyChain(service, trimmed).then(
        (res) => {
          if (seq.current !== mine) return;
          setResolving(false);
          onResolvedRef.current(res);
        },
        (err: unknown) => {
          if (seq.current !== mine) return;
          setResolving(false);
          const e = loadError(err);
          setFailure({ message: e.message, offline: e.offline });
        },
      );
    }, RESOLVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input, attempt, service]);

  // --- recents (contacts + recent sends, one calm list) --------------------------------
  const [recents, setRecents] = useState<Load<RecentRecipient[]>>({ status: "loading" });
  const loadRecents = useCallback(async () => {
    setRecents({ status: "loading" });
    const [contacts, activity] = await Promise.allSettled([
      service.listContacts(),
      service.getActivity(),
    ]);
    if (contacts.status === "rejected" && activity.status === "rejected") {
      setRecents(loadError(contacts.reason));
      return;
    }
    setRecents({
      status: "ready",
      data: buildRecents(
        contacts.status === "fulfilled" ? contacts.value : [],
        activity.status === "fulfilled" ? activity.value : [],
      ),
    });
  }, [service]);
  useEffect(() => {
    void loadRecents();
  }, [loadRecents]);

  const paste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) onInput(text);
      else pushToast("info", "Clipboard is empty");
    } catch {
      pushToast(
        "warning",
        "Clipboard unavailable",
        "The browser blocked clipboard access. Type the recipient instead.",
      );
    }
  };

  // --- derived display state -----------------------------------------------------------
  const valid = resolution?.status === "valid";
  const inputError =
    resolution && resolution.status !== "valid"
      ? (resolution.reason ?? INVALID_RECIPIENT_COPY)
      : undefined;

  return (
    <StepBody>
      <Input
        label="To"
        mono
        autoFocus
        value={input}
        onChange={(e) => onInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && valid && !resolving) onOpenAssets();
        }}
        placeholder="@handle, address, or meta-address"
        spellCheck={false}
        autoComplete="off"
        error={inputError}
        hint="Paste, scan, or start typing"
        suffixNode={resolving ? <Spinner size={14} className="text-content-faint" /> : undefined}
      />
      <span aria-live="polite" className="sr-only">
        {resolving ? "Checking recipient…" : ""}
      </span>

      {!valid && (
        <button
          type="button"
          onClick={() => void paste()}
          className="self-start px-1 text-body-sm text-accent hover:text-accent-hover transition-colors duration-(--motion-fast) ease-standard"
        >
          Paste or start typing
        </button>
      )}

      {valid && resolution.privacy === "public" && (
        <Card role="status" className="px-3 py-2.5">
          <p className="text-body-sm text-content-muted m-0">
            This address isn’t on Kivuli, so the payment is visible on their side. It still won’t
            be linked to you.
          </p>
        </Card>
      )}

      {valid && (
        <button
          type="button"
          onClick={onOpenAssets}
          className="self-start px-1 text-body-sm text-accent hover:text-accent-hover transition-colors duration-(--motion-fast) ease-standard"
        >
          Choose what to send
        </button>
      )}

      {failure && (
        <Banner
          variant={failure.offline ? "warning" : "danger"}
          title={failure.offline ? "You appear to be offline" : "Couldn’t check this recipient"}
          action={
            <Button size="sm" variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
              Retry
            </Button>
          }
        >
          {failure.message}
        </Banner>
      )}

      {!valid && (
        <div>
          <SectionLabel>Recents</SectionLabel>
          {recents.status === "loading" && <SkeletonList rows={2} />}
          {recents.status === "error" && (
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-caption text-content-faint">Couldn’t load recents.</span>
              <Button size="sm" variant="ghost" onClick={() => void loadRecents()}>
                Retry
              </Button>
            </div>
          )}
          {recents.status === "ready" && recents.data.length === 0 && (
            <p className="text-caption text-content-faint px-1 m-0">
              People you pay show up here.
            </p>
          )}
          {recents.status === "ready" &&
            recents.data.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => onInput(r.input)}
                aria-label={`Send to ${r.label}`}
                className="flex items-center gap-3 w-full px-1 py-2 rounded-md text-left transition-colors duration-(--motion-fast) ease-standard hover:bg-surface-hover active:bg-surface-pressed"
              >
                <Avatar address={r.avatarSeed} size={36} />
                <span className="flex-1 min-w-0">
                  <span className="text-body-strong text-content block truncate">{r.label}</span>
                  {r.detail && (
                    <span
                      className="text-mono-caption text-content-muted block truncate mt-0.5"
                      translate="no"
                    >
                      {r.detail}
                    </span>
                  )}
                </span>
              </button>
            ))}
        </div>
      )}
    </StepBody>
  );
}
