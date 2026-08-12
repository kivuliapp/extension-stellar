/**
 * Add/edit contact (SET-08) — a full page, not a sheet. The "To" field takes
 * an address, a meta-address, or an @handle; it verifies live through the same
 * recipient resolution the Send flow uses, and the resolved address shows
 * under the field with a check.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Check } from "lucide-react";
import { Banner, Button, ConfirmDialog, Input } from "../../components";
import { truncateMiddle } from "../../lib/format";
import type {
  AddressBookEntry,
  ChainKey,
  RecipientResolution,
} from "../../services/types";
import { useServices, useSession } from "../../state/provider";
import { isOffline, messageOf, PageHeader } from "./common";

type ResolveState =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "done"; result: RecipientResolution; chain: ChainKey }
  | { phase: "failed"; message: string; offline: boolean };

/** Prefill the To field with the saved name when the memo holds one. */
function looksLikeName(value?: string): value is string {
  return !!value && value.startsWith("@");
}

export function ContactForm({
  contact,
  onClose,
}: {
  /** Present → edit mode (with delete); absent → add mode. */
  contact?: AddressBookEntry;
  onClose: () => void;
}) {
  const service = useServices();
  const pushToast = useSession((s) => s.pushToast);

  const [name, setName] = useState(contact?.label ?? "");
  const [to, setTo] = useState(
    contact ? (looksLikeName(contact.memo) ? contact.memo : contact.address) : "",
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removing, setRemoving] = useState(false);

  // --- live verification (debounced, stale-guarded, retryable, chain-inferred) ---------
  const [resolve, setResolve] = useState<ResolveState>({ phase: "idle" });
  const [attempt, setAttempt] = useState(0);
  const seqRef = useRef(0);
  /** Live-region id for the checking/verified feedback under the To field. */
  const verifyStatusId = useId();

  useEffect(() => {
    const trimmed = to.trim();
    const id = ++seqRef.current;
    if (!trimmed) {
      setResolve({ phase: "idle" });
      return;
    }
    setResolve({ phase: "checking" });
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const result = await service.resolveRecipient(trimmed, "stellar");
          const picked: { result: RecipientResolution; chain: ChainKey } = {
            result,
            chain: "stellar",
          };
          if (seqRef.current === id) setResolve({ phase: "done", ...picked });
        } catch (err) {
          if (seqRef.current === id)
            setResolve({ phase: "failed", message: messageOf(err), offline: isOffline(err) });
        }
      })();
    }, 350);
    return () => clearTimeout(timer);
  }, [to, attempt, service]);

  const done = resolve.phase === "done" ? resolve : null;
  const valid = done?.result.status === "valid";
  const resolvedAddress = valid ? (done.result.resolved ?? to.trim()) : null;
  const canSave = name.trim().length > 0 && valid && !saving;

  const save = async () => {
    if (!canSave || !done || !resolvedAddress) return;
    setSaving(true);
    setSaveError(null);
    const typed = to.trim();
    const named = done.result.kind !== undefined && done.result.kind !== "address";
    try {
      const saved = await service.saveContact({
        id: contact?.id,
        label: name.trim(),
        address: resolvedAddress,
        chain: done.chain,
        // Keep the typed name for the list line; preserve an existing note when
        // the address didn't change.
        memo: named ? typed : contact?.address === resolvedAddress ? contact?.memo : undefined,
      });
      pushToast("success", contact ? "Contact updated" : "Contact saved", saved.label);
      onClose();
    } catch (err) {
      setSaveError(messageOf(err));
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!contact) return;
    setRemoving(true);
    try {
      await service.removeContact(contact.id);
      pushToast("success", "Contact deleted", `${contact.label} is gone from your contacts.`);
      onClose();
    } catch (err) {
      setRemoving(false);
      setRemoveOpen(false);
      pushToast("error", "Couldn't delete contact", messageOf(err));
    }
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader title={contact ? "Edit contact" : "Add contact"} onBack={onClose} />

      <form
        id="contact-form"
        className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {saveError && (
          <Banner variant="danger" title="Couldn't save contact">
            {saveError}
          </Banner>
        )}

        <Input
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          disabled={saving}
        />

        <div className="flex flex-col gap-2">
          <Input
            label="To"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="Address, name, or @handle"
            spellCheck={false}
            autoComplete="off"
            disabled={saving}
            error={
              done && !valid
                ? (done.result.reason ?? "This address can't be used.")
                : undefined
            }
            // Tie the live feedback to the field — but never clobber the error
            // association Input builds internally when the check failed.
            {...(done && !valid ? {} : { "aria-describedby": verifyStatusId })}
          />
          {/* Always-mounted polite region so "Checking…" and the verified
              address are announced, not just painted green. */}
          <div id={verifyStatusId} role="status">
            {resolve.phase === "checking" && (
              <p className="text-caption text-content-faint m-0">Checking…</p>
            )}
            {valid && resolvedAddress && (
              <p className="m-0 inline-flex items-center gap-1.5 text-success">
                <Check size={14} aria-hidden="true" />
                <span className="text-caption">Verified:</span>
                <span className="text-mono-body">{truncateMiddle(resolvedAddress, 8, 6)}</span>
              </p>
            )}
          </div>
          {resolve.phase === "failed" && (
            <Banner
              variant={resolve.offline ? "warning" : "danger"}
              title={resolve.offline ? "You're offline" : "Couldn't check this address"}
              action={
                <Button size="sm" variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
                  Retry
                </Button>
              }
            >
              {resolve.message}
            </Banner>
          )}
        </div>

        {contact && (
          <button
            type="button"
            onClick={() => setRemoveOpen(true)}
            disabled={saving}
            className="self-start text-body text-danger text-left transition-opacity duration-(--motion-fast) hover:opacity-85 disabled:opacity-45"
          >
            Delete contact
          </button>
        )}
      </form>

      <div className="shrink-0 px-3 pb-3 pt-1">
        <Button
          type="submit"
          form="contact-form"
          size="lg"
          full
          loading={saving}
          disabled={!canSave}
          className="rounded-full! justify-start! px-6!"
        >
          Save
        </Button>
      </div>

      {contact && (
        <ConfirmDialog
          open={removeOpen}
          onClose={() => setRemoveOpen(false)}
          onConfirm={() => void remove()}
          title={`Delete ${contact.label}?`}
          body="This only deletes the saved name. It doesn't touch your money or activity."
          confirmLabel="Delete"
          destructive
          loading={removing}
        />
      )}
    </div>
  );
}
