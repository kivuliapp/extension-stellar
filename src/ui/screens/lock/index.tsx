/**
 * LOCK-01 Welcome back — the locked-vault gate. Replaces the whole popup until the
 * passcode decrypts the vault. Wrong passcode is an inline error with the service's
 * message verbatim; repeated misses surface the service's cooldown as the
 * "Too many tries" banner (field cleared, Unlock disabled until the wait passes).
 *
 * LOCK-02 Let's get you back in — "Forgot your passcode?" in the login model is not
 * data loss: signing in again re-provisions this device, so the way back is to clear
 * the local vault and restart sign-in. Money is unaffected and the copy says so.
 *
 * Capability gate: that promise only holds when this build actually has Kivuli
 * sign-in. When capabilities.kivuliLogin is false but localVault is true (the
 * bridge build today), the way back is the recovery phrase: hand off to the
 * onboarding restore, which replaces the vault only once 12 valid words and a
 * new passcode are in hand. This screen destroys nothing — the "I have my
 * phrase" checkbox gates the hand-off, not an erase.
 * With neither capability, the locked-out view (still reachable via /locked-out)
 * explains honestly that the passcode is the only way in.
 */

import { useEffect, useRef, useState, type FormEvent } from "react";
import { navigate } from "../../app/router";
import { Banner, Button, Checkbox, KivuliMark, PasswordInput, Spinner } from "../../components";
import { errorMessage } from "../../lib/errors";
import { useServices, useSession } from "../../state/provider";

/** Matches the service's escalated cooldown hint, e.g. "Try again in 30s." */
const THROTTLE_RE = /try again in (\d+)\s*s/i;

type LockView = "unlock" | "locked-out";

export function Unlock({ initialView = "unlock" }: { initialView?: LockView }) {
  const services = useServices();
  const unlock = useSession((s) => s.unlock);
  const vault = useSession((s) => s.vault);
  const capabilities = useSession((s) => s.capabilities);
  const pushToast = useSession((s) => s.pushToast);

  // Signing in again is only a real recovery path when this build has Kivuli
  // sign-in; without it, resetVault would erase the only copy of the keys.
  // null (capabilities not loaded) is treated as "no" — never offer erasure blind.
  const canSignInAgain = capabilities?.kivuliLogin === true;
  // Local model: the phrase is the recovery path — erase + restore, explicitly
  // gated on the user asserting they hold their 12 words.
  const canRestoreFromPhrase = !canSignInAgain && capabilities?.localVault === true;

  const [view, setView] = useState<LockView>(initialView);
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [resetting, setResetting] = useState(false);
  const [hasPhrase, setHasPhrase] = useState(false);
  /** The lost-phrase admission: reveals the erase panel, which is otherwise hidden. */
  const [noPhrase, setNoPhrase] = useState(false);
  const [acceptLoss, setAcceptLoss] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Cooldown ticks down live; at zero the banner clears and Unlock re-enables.
  useEffect(() => {
    if (waitSeconds <= 0) return;
    const t = setTimeout(() => setWaitSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [waitSeconds]);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (passcode.length === 0 || busy || waitSeconds > 0) return;
    setBusy(true);
    setError(null);
    try {
      await unlock(passcode);
      // The route gate swaps this screen out once vault status refreshes.
    } catch (err) {
      const message =
        errorMessage(err, "That passcode isn't right. Try again.");
      const throttled = THROTTLE_RE.exec(message);
      if (throttled) {
        setWaitSeconds(Number(throttled[1]));
        setPasscode("");
      } else {
        setError(message);
        requestAnimationFrame(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const signInAgain = async () => {
    setResetting(true);
    try {
      // Clearing the device restarts sign-in; the account (and the money) lives on.
      await services.resetVault();
      navigate("/onboarding?start=signin", { replace: true });
      // The route gate mounts onboarding at the sign-in step once vault status refreshes.
    } catch (err) {
      pushToast(
        "error",
        "Couldn't start sign-in",
        errorMessage(err),
      );
    } finally {
      setResetting(false);
    }
  };

  const eraseDevice = async () => {
    setResetting(true);
    try {
      await services.resetVault();
      navigate("/onboarding", { replace: true });
    } catch (err) {
      pushToast(
        "error",
        "Couldn't erase this device",
        errorMessage(err),
      );
    } finally {
      setResetting(false);
    }
  };

  const restoreFromPhrase = () => {
    // Deliberately destroys nothing here. Restoring overwrites the vault in one
    // step, so the keys can stay until a phrase that actually checks out arrives
    // — erasing first meant a mistyped backup word was discovered one screen too
    // late, with the only copy of the wallet already gone.
    navigate("/onboarding?start=recover", { replace: true });
  };

  // Brief transition frame between a successful unlock and the route swap.
  if (vault?.unlocked) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-4 px-6">
        <KivuliMark size={44} />
        <div className="flex items-center gap-2 text-content-muted" role="status">
          <Spinner size={16} />
          <span className="text-body-sm">Opening your wallet</span>
        </div>
      </div>
    );
  }

  if (view === "locked-out") {
    return (
      <div className="h-full overflow-y-auto">
        <div className="min-h-full flex flex-col items-center justify-center px-6 py-10">
          <div className="w-full max-w-96 flex flex-col items-center gap-6">
            <KivuliMark size={48} />
            {canSignInAgain ? (
              <>
                <div className="flex flex-col items-center gap-2.5 text-center">
                  <h1 className="text-heading-lg text-content m-0">Let's get you back in</h1>
                  <p className="text-body text-content-muted m-0">
                    Sign in again to unlock Kivuli on this device. Your money is exactly where you
                    left it.
                  </p>
                </div>
                <Button full size="lg" loading={resetting} onClick={() => void signInAgain()}>
                  Sign in again
                </Button>
                <p className="text-body-sm text-accent text-center m-0">
                  Signing in again won't change your balances.
                </p>
              </>
            ) : canRestoreFromPhrase ? (
              // Local model: the phrase is the way back — but erasing without it
              // is loss, so the destructive step sits behind an explicit assertion.
              <>
                <div className="flex flex-col items-center gap-2.5 text-center">
                  <h1 className="text-heading-lg text-content m-0">Let's get you back in</h1>
                  <p className="text-body text-content-muted m-0">
                    Your passcode can't be recovered. If you have your 12-word recovery phrase,
                    you can restore your wallet on this device and set a new passcode.
                  </p>
                </div>
                <Banner variant="warning" title="Your phrase has to be exact" className="w-full">
                  Nothing is erased until you enter it. Restoring replaces this device's wallet
                  with the one your 12 words unlock, and without those words, the money in this
                  one cannot be recovered.
                </Banner>
                <div className="w-full max-w-80 flex flex-col gap-4">
                  <Checkbox
                    checked={hasPhrase}
                    onChange={setHasPhrase}
                    label="I have my 12 recovery words written down."
                  />
                </div>
                <Button full size="lg" disabled={!hasPhrase} onClick={restoreFromPhrase}>
                  Enter my recovery phrase
                </Button>
                <Button full size="lg" variant="secondary" onClick={() => setView("unlock")}>
                  Try my passcode again
                </Button>

                {/* Without the phrase there is nothing to restore, so the only
                    way to make this device usable again is to give the wallet
                    up. Kept available — but as its own admission, never as the
                    thing that happens on the way to a restore. */}
                {noPhrase ? (
                  <div className="w-full flex flex-col gap-4 pt-2 border-t border-border-subtle">
                    <Banner variant="danger" title="This cannot be undone" className="w-full">
                      Erasing removes the only copy of this wallet's keys on this device. Without
                      the 12 words, the money in it is gone for good.
                    </Banner>
                    <Checkbox
                      checked={acceptLoss}
                      onChange={setAcceptLoss}
                      label="I understand this wallet and its money will be lost."
                    />
                    <Button
                      full
                      size="lg"
                      variant="danger-solid"
                      loading={resetting}
                      disabled={!acceptLoss}
                      onClick={() => void eraseDevice()}
                    >
                      Erase this device
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setNoPhrase(true)}
                    className="text-body-sm text-content-muted hover:text-content transition-colors duration-(--motion-fast)"
                  >
                    I don't have my recovery phrase
                  </button>
                )}
              </>
            ) : (
              // Neither sign-in nor a local phrase in this build → no way to
              // restore after a reset, so no reset is offered. Honest dead end.
              <>
                <div className="flex flex-col items-center gap-2.5 text-center">
                  <h1 className="text-heading-lg text-content m-0">Let's get you back in</h1>
                  <p className="text-body text-content-muted m-0">
                    Sign-in isn't available in this build yet, so your passcode is the only way to
                    unlock Kivuli on this device. Take your time: you can try it as often as you
                    need.
                  </p>
                </div>
                <Button full size="lg" onClick={() => setView("unlock")}>
                  Try your passcode again
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="min-h-full flex flex-col items-center justify-center px-6 py-10">
        <div className="w-full max-w-96 flex flex-col items-center gap-6">
          <KivuliMark size={48} />
          <h1 className="text-heading-lg text-content m-0 text-center">Welcome back</h1>
          {waitSeconds > 0 && (
            <Banner variant="warning" title="Too many tries" className="w-full">
              Wait {waitSeconds} {waitSeconds === 1 ? "second" : "seconds"}, then try again. Your
              money is safe.
            </Banner>
          )}
          <form onSubmit={submit} className="w-full flex flex-col gap-4" noValidate>
            <PasswordInput
              ref={inputRef}
              label="Passcode"
              placeholder="At least 8 characters"
              autoFocus
              value={passcode}
              onChange={(e) => {
                setPasscode(e.target.value);
                setError(null);
              }}
              error={error ?? undefined}
              disabled={busy}
            />
            <Button
              type="submit"
              full
              size="lg"
              loading={busy}
              disabled={passcode.length === 0 || waitSeconds > 0}
            >
              Unlock
            </Button>
          </form>
          {(canSignInAgain || canRestoreFromPhrase) && (
            <button
              type="button"
              onClick={() => setView("locked-out")}
              className="text-body text-accent hover:text-accent-hover transition-colors duration-(--motion-fast)"
            >
              Forgot passcode?
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
