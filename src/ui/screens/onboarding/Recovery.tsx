/**
 * Local-vault onboarding steps (capabilities.localVault — builds without Kivuli
 * sign-in, where a 12-word recovery phrase is the only way back in):
 *
 *  - BackupStep: the backup ceremony after createVault. Words are fetched from the
 *    unlocked background on mount and live only in this component's state — nothing
 *    is persisted popup-side. Two phases: show the words, then VERIFY them — three
 *    randomly indexed words picked from decoy chips — before confirmBackup() may
 *    run. A checkbox alone proves nothing, and this wallet holds real funds whose
 *    only recovery is the phrase. Closing the popup mid-ceremony leaves an inert
 *    vault the flow resumes into (App's !activated branch remounts us here, back
 *    at the show phase — the words screen is the resume point by design).
 *  - ImportStep: restore from an existing phrase. Checksum-validated inline with
 *    @scure/bip39 — identical rules to the background keyring — so a typo surfaces
 *    here, on the phrase, not on the passcode step that follows it.
 */

import { useEffect, useState } from "react";
import { validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { Banner, Button, Checkbox, Spinner, TextArea } from "../../components";
import { cx } from "../../lib/cx";
import { OnbHeading, OnbScreen, TextLinkButton } from "./chrome";
import { errorMessage } from "./lib";

/** Matches the background keyring: exactly 12 words, wordlist + checksum valid. */
export function normalizePhrase(raw: string): string {
  return raw.trim().toLowerCase().split(/\s+/).filter(Boolean).join(" ");
}

/** Null when the normalized phrase would be accepted by the background keyring. */
export function phraseProblem(normalized: string): string | null {
  const words = normalized === "" ? [] : normalized.split(" ");
  if (words.length !== 12)
    return `A recovery phrase is 12 words. You've entered ${words.length}.`;
  const unknown = words.find((w) => !wordlist.includes(w));
  if (unknown) return `"${unknown}" isn't a recovery word. Check it against your backup.`;
  if (!validateMnemonic(normalized, wordlist))
    return "That's not a valid phrase. One of the words is probably swapped or out of order.";
  return null;
}

// --- backup verification (pure, unit-tested from onboarding-entry.test.ts) -----------

export interface BackupChallenge {
  /** Zero-based position in the phrase the user must confirm. */
  index: number;
  /** Candidate words, exactly one of which is the phrase's word at `index`. */
  options: string[];
}

/** How many words the ceremony spot-checks. */
export const BACKUP_CHALLENGE_COUNT = 3;
const OPTIONS_PER_CHALLENGE = 3;

/** Fisher–Yates over a copy; `random` injected so tests can pin the outcome. */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Spot-check challenges over a freshly shown phrase: three distinct positions
 * (ascending, so the user reads their backup top to bottom), each with the true
 * word hidden among wordlist decoys. Decoys never come from the phrase itself —
 * two words the user really did write down, one "right" and one wrong only by
 * position, reads as a trick question rather than a check.
 */
export function buildBackupChallenges(
  words: string[],
  random: () => number = Math.random,
): BackupChallenge[] {
  const indices = shuffled(words.map((_, i) => i), random)
    .slice(0, BACKUP_CHALLENGE_COUNT)
    .sort((a, b) => a - b);
  const inPhrase = new Set(words);
  const decoyPool = wordlist.filter((w) => !inPhrase.has(w));
  return indices.map((index) => {
    const decoys = shuffled(decoyPool, random).slice(0, OPTIONS_PER_CHALLENGE - 1);
    return { index, options: shuffled([words[index], ...decoys], random) };
  });
}

/** True only when every challenge has the phrase's own word picked. */
export function challengesPassed(
  words: string[],
  challenges: BackupChallenge[],
  picks: ReadonlyArray<string | null>,
): boolean {
  return (
    challenges.length > 0 &&
    challenges.every((c, i) => picks[i] != null && picks[i] === words[c.index])
  );
}

export function BackupStep({
  getWords,
  onConfirm,
}: {
  /** Fetches the 12 words from the unlocked background (never cached elsewhere). */
  getWords: () => Promise<string[]>;
  /** confirmBackup(): activates the wallet; the flow advances on resolve. */
  onConfirm: () => Promise<void>;
}) {
  const [words, setWords] = useState<string[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  /** show: the words + checkbox. verify: prove the backup before activation. */
  const [phase, setPhase] = useState<"show" | "verify">("show");
  const [challenges, setChallenges] = useState<BackupChallenge[]>([]);
  const [picks, setPicks] = useState<Array<string | null>>([]);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const load = () => {
    setLoadError(null);
    getWords().then(
      (w) => setWords(w),
      (err: unknown) => setLoadError(errorMessage(err)),
    );
  };
  // getWords is a stable closure from the flow; run once on mount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, []);

  const startVerify = () => {
    if (!saved || !words) return;
    setChallenges(buildBackupChallenges(words));
    setPicks(Array<string | null>(BACKUP_CHALLENGE_COUNT).fill(null));
    setVerifyError(null);
    setConfirmError(null);
    setPhase("verify");
  };

  const backToWords = () => {
    setPhase("show");
    setVerifyError(null);
  };

  const confirm = async () => {
    if (busy || !words) return;
    // The gate this step exists for: a wrong pick means the backup on paper does
    // not match the wallet, and activating anyway ships unrecoverable funds.
    // Fresh challenges each miss — re-picking by elimination proves nothing.
    if (!challengesPassed(words, challenges, picks)) {
      setChallenges(buildBackupChallenges(words));
      setPicks(Array<string | null>(BACKUP_CHALLENGE_COUNT).fill(null));
      setVerifyError(
        "That doesn't match your phrase. Check what you wrote down (the order matters) and try these instead.",
      );
      return;
    }
    setBusy(true);
    setConfirmError(null);
    try {
      // Re-read before activating. A second UI context (popup + expanded tab) that
      // ran createVault meanwhile would have reset this still-inactive vault and
      // generated fresh entropy; activating blind would bind a wallet whose words
      // the user never saw — unrecoverable, and silent. Show the new words instead.
      const current = await getWords();
      if (current.join(" ") !== words.join(" ")) {
        setWords(current);
        setSaved(false);
        setPhase("show");
        setConfirmError(
          "Your wallet was re-created in another window, so these words changed. Write down the new ones above. The old list no longer opens this wallet.",
        );
        setBusy(false);
        return;
      }
      await onConfirm();
    } catch (err) {
      setConfirmError(errorMessage(err));
      setBusy(false);
    }
    // On success the flow unmounts this step — no state update needed (or safe).
  };

  if (loadError) {
    return (
      <OnbScreen step={2} total={2}>
        <OnbHeading title="Write down your recovery phrase" />
        <Banner variant="danger" title="Couldn't load your phrase" className="w-full">
          {loadError}
        </Banner>
        <Button onClick={load}>Try again</Button>
      </OnbScreen>
    );
  }

  if (!words) {
    return (
      <OnbScreen step={2} total={2}>
        <OnbHeading title="Write down your recovery phrase" />
        <div className="flex items-center gap-2 text-content-muted" role="status">
          <Spinner size={16} />
          <span className="text-body-sm">Preparing your phrase</span>
        </div>
      </OnbScreen>
    );
  }

  if (phase === "verify") {
    const allPicked = picks.length === challenges.length && picks.every((p) => p != null);
    return (
      <OnbScreen step={2} total={2}>
        <OnbHeading
          title="Check your backup"
          subtitle="Pick the right word for each spot, straight from what you wrote down."
        />
        <div className="w-full flex flex-col gap-4">
          {challenges.map((challenge, i) => (
            <div
              key={`${challenge.index}-${challenge.options.join(":")}`}
              role="group"
              aria-label={`Word ${challenge.index + 1}`}
              className="flex flex-col gap-2"
            >
              <span className="text-body-sm text-content-muted">
                Word <span className="font-medium text-content">#{challenge.index + 1}</span>
              </span>
              <div className="flex flex-wrap gap-2">
                {challenge.options.map((option) => {
                  const active = picks[i] === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setPicks((prev) => prev.map((p, j) => (j === i ? option : p)));
                        setVerifyError(null);
                      }}
                      className={cx(
                        "inline-flex items-center justify-center h-8 px-3.5 rounded-full text-body-sm whitespace-nowrap",
                        "transition-colors duration-(--motion-fast) ease-standard",
                        active
                          ? "bg-accent-soft border border-accent text-accent"
                          : "bg-surface-raised border border-border text-content-muted hover:text-content hover:bg-surface-hover",
                      )}
                    >
                      {option}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        {verifyError && (
          <Banner variant="danger" title="Not quite" className="w-full">
            {verifyError}
          </Banner>
        )}
        {confirmError && (
          <Banner variant="danger" title="Couldn't finish" className="w-full">
            {confirmError}
          </Banner>
        )}
        <Button loading={busy} disabled={!allPicked} onClick={() => void confirm()}>
          Confirm backup
        </Button>
        <TextLinkButton onClick={backToWords}>Show my words again</TextLinkButton>
      </OnbScreen>
    );
  }

  return (
    <OnbScreen step={2} total={2}>
      <OnbHeading
        title="Write down your recovery phrase"
        subtitle="These 12 words are the only way to restore your wallet on a new device. Write them down, in order, somewhere offline."
      />
      <ol className="w-full grid grid-cols-2 gap-2 m-0 p-0 list-none">
        {words.map((word, i) => (
          <li
            key={`${i}-${word}`}
            className="flex items-center gap-2 rounded-md border border-border bg-surface-raised px-3 py-2"
          >
            <span aria-hidden="true" className="text-caption text-content-faint w-4 text-right tabular-nums">
              {i + 1}
            </span>
            <span className="text-body-sm text-content font-medium">{word}</span>
          </li>
        ))}
      </ol>
      <Banner variant="warning" title="Keep them secret" className="w-full">
        Anyone with these words can take your money. Kivuli will never ask for them.
      </Banner>
      {confirmError && (
        <Banner variant="danger" title="Couldn't finish" className="w-full">
          {confirmError}
        </Banner>
      )}
      <div className="w-full max-w-80 flex flex-col gap-4">
        <Checkbox
          checked={saved}
          onChange={setSaved}
          label="I've written these words down somewhere safe."
        />
      </div>
      <Button disabled={!saved} onClick={startVerify}>
        Continue
      </Button>
    </OnbScreen>
  );
}

export function ImportStep({
  onContinue,
  onStartFresh,
  onCancel,
}: {
  /** Receives the normalized (single-spaced, lowercase) 12-word phrase. */
  onContinue: (phrase: string) => void;
  /**
   * Way back to the lock screen, for the locked-out entry: a user who remembers
   * their passcode halfway through must not have to close the popup to use it.
   */
  onCancel?: () => void;
  /**
   * Escape hatch back to creating a new wallet instead. Absent when a wallet
   * already lives on this device (the locked-out restore): starting fresh there
   * means destroying it, which belongs to the lock screen's erase ceremony and
   * not to a link on a phrase form.
   */
  onStartFresh?: () => void;
}) {
  const [raw, setRaw] = useState("");
  const [error, setError] = useState<string | null>(null);

  const normalized = normalizePhrase(raw);
  const wordCount = normalized === "" ? 0 : normalized.split(" ").length;

  const submit = () => {
    const problem = phraseProblem(normalized);
    if (problem) {
      setError(problem);
      return;
    }
    onContinue(normalized);
  };

  return (
    <OnbScreen step={1} total={2}>
      <OnbHeading
        title="Restore your wallet"
        subtitle="Enter your 12-word recovery phrase, separated by spaces. Order matters."
      />
      <div className="w-full flex flex-col gap-1.5">
        <TextArea
          label="Recovery phrase"
          placeholder="witch collapse practice feed shame open despair creek road again ice least"
          rows={3}
          autoFocus
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value);
            setError(null);
          }}
          error={error ?? undefined}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        <span className="text-caption text-content-faint" aria-live="polite">
          {wordCount} of 12 words
        </span>
      </div>
      <Button disabled={wordCount === 0} onClick={submit}>
        Continue
      </Button>
      {onStartFresh && (
        <TextLinkButton onClick={onStartFresh}>Start fresh instead</TextLinkButton>
      )}
      {onCancel && (
        <TextLinkButton onClick={onCancel}>I remembered my passcode</TextLinkButton>
      )}
    </OnbScreen>
  );
}
