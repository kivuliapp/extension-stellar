/**
 * Kivuli onboarding — one stateful flow, no routes between steps. Two variants,
 * chosen by capability:
 *
 *  Login model (capabilities.kivuliLogin — mock/future server builds):
 *   welcome → terms → sign-in → (email: code | provider: finish-in-browser)
 *     → handle (first sign-in only) → setting-up → passcode → success → prefs → home
 *
 *  Local model (capabilities.localVault — the bridge build today; no server):
 *   welcome → terms → passcode → backup (12 words + confirm) → success → prefs → home
 *   welcome "I already have a wallet" → terms → import → passcode → success → prefs
 *
 * Route notes: the shell mounts this component for every route while the vault is
 * uninitialized. Every entry re-anchors the flow on /onboarding (see anchor()) so
 * the shell's flow-route rule keeps it mounted after createVault flips the vault
 * to initialized — the later steps then finish and navigate to /home themselves.
 * Queries: `?start=signin` (locked-out re-entry, login model) begins at sign-in;
 * `?start=import` (fresh-device restore, local model) begins at the phrase entry;
 * `?start=recover` is the same entry sanctioned by the lock screen's ceremony, and
 * is the ONLY one allowed to replace a wallet that is already live here.
 *
 * Entry precedence (initialStepFor) is deliberate and load-bearing:
 *  1. An interrupted backup wins over any start query — an initialized+unlocked+
 *     unactivated local vault means the ceremony was cut short, and a stale query
 *     in the URL (never consumed after first use) must not divert the user.
 *  2. `?start=import` is honored ONLY over a non-activated vault. importVault maps
 *     to the background's restoreVault, which overwrites unconditionally; every
 *     other path that can destroy an activated wallet's keys demands an explicit
 *     ceremony (lock-screen checkbox, Settings typed CLEAR), so this one refuses
 *     rather than silently replacing a live wallet.
 *  3. A start query for a model this build lacks is ignored, never rendered as a
 *     flow whose every call would dead-end.
 *
 * The same rule is re-applied at SUBMIT time (importRefusalReason), not just at
 * mount: this flow can sit open in a second context — the expanded tab — while a
 * wallet is created, backed up and used in the popup. A gate that only ran when
 * the screen mounted would still be holding "there is no wallet here" from
 * minutes ago, and restoreVault overwrites without asking.
 */

import { useEffect, useRef, useState } from "react";
import { navigate, parseRoute } from "../../app/router";
import type { SignInProvider } from "../../services/types";
import { useServices, useSession } from "../../state/provider";
import { SuccessStep, PrefsStep } from "./Finish";
import { HandleStep, SettingUpStep } from "./Handle";
import { TermsStep, WelcomeStep } from "./Intro";
import { PasscodeStep } from "./Passcode";
import { BackupStep, ImportStep } from "./Recovery";
import { EnterCodeStep, FinishInBrowserStep, SignInStep } from "./SignIn";
import { errorMessage } from "./lib";

type FlowStep =
  | "welcome"
  | "terms"
  | "signin"
  | "code"
  | "provider"
  | "handle"
  | "setting-up"
  | "passcode"
  | "backup"
  | "import"
  | "success"
  | "prefs";

type FlowMode = "create" | "import";

/** Routes the shell keeps this flow mounted on (App.tsx's flow-route rule). */
const FLOW_ROUTES = new Set(["onboarding", "create", "import"]);

/**
 * Where a fresh mount begins — see the entry-precedence note in the file header.
 * Pure (the caller supplies the `start` query) because this is the gate that keeps
 * a restore from landing on a live wallet; it is unit-tested directly.
 */
export function initialStepFor(
  loginModel: boolean,
  vault: { initialized: boolean; unlocked: boolean; activated: boolean } | null,
  start: string | null,
): FlowStep {
  // 1. An interrupted local backup outranks any (possibly stale) start query.
  if (!loginModel && vault?.initialized && vault.unlocked && !vault.activated) return "backup";
  // 3. Ignore queries for a model this build doesn't have.
  if (start === "signin" && loginModel) return "signin";
  // The locked-out ceremony: the user asserted they hold their phrase, so this
  // one entry may restore over a live wallet. Nothing is destroyed until the
  // phrase and a new passcode are both accepted.
  if (start === "recover" && !loginModel) return "import";
  // 2. Never restore over a live wallet — that would overwrite its keys silently.
  if (start === "import" && !loginModel && !vault?.activated) return "import";
  return "welcome";
}

/**
 * Why this import must not proceed, checked against vault status read at SUBMIT
 * time. Replacing a live wallet is legitimate only through the lock screen's
 * ceremony; every other route into this step promised there was nothing here.
 */
export function importRefusalReason(
  vault: { activated: boolean; unlocked: boolean } | null | "unknown",
  sanctioned: boolean,
): string | null {
  // A status read that FAILED is not the same as "there is no wallet here", and
  // conflating them turns a dropped message — routine when the service worker is
  // being torn down — into permission to overwrite a live vault.
  if (vault === "unknown") {
    return "Kivuli couldn’t check this device’s wallet just now. Try again in a moment.";
  }
  if (!vault?.activated) return null;
  if (!sanctioned) {
    return "This device already has a wallet. Restoring would replace it. Unlock it first, or use “Forgot passcode?” on the lock screen.";
  }
  // ?start=recover is a URL, and URLs outlive the ceremony that produced one:
  // Chrome restores tabs, people bookmark, popups reopen. The ceremony is only
  // meaningful for the wallet it was started from — a LOCKED one. If the wallet
  // has been unlocked since, whoever is here can reach the ordinary erase in
  // Settings, and this route must not quietly replace a wallet in active use.
  if (vault.unlocked) {
    return "This wallet is unlocked. Restoring here would replace it. Use Settings → Advanced to clear this device first.";
  }
  return null;
}

export function OnboardingFlow() {
  const services = useServices();
  const capabilities = useSession((s) => s.capabilities);
  const vault = useSession((s) => s.vault);

  // Capabilities load in the same boot() call as vault status, so both are settled
  // by the time the shell mounts us. Unknown defaults to local — the variant whose
  // every step works without a server.
  const loginModel = capabilities?.kivuliLogin === true;

  const [step, setStep] = useState<FlowStep>(() =>
    initialStepFor(loginModel, vault, parseRoute().query.get("start")),
  );
  const [mode, setMode] = useState<FlowMode>(() =>
    initialStepFor(loginModel, vault, parseRoute().query.get("start")) === "import"
      ? "import"
      : "create",
  );
  /**
   * Captured at mount, not read from the URL later: entries re-anchor on
   * /onboarding and drop the query, and this decides whether a live wallet may
   * be replaced.
   */
  const [sanctionedRestore] = useState(() => parseRoute().query.get("start") === "recover");
  const [email, setEmail] = useState("");
  const [provider, setProvider] = useState<SignInProvider>("google");
  const [providerError, setProviderError] = useState<string | null>(null);
  const [handleDraft, setHandleDraft] = useState("");
  const [claimError, setClaimError] = useState<string | null>(null);
  const [handle, setHandle] = useState<string | null>(null);
  /** Import path: the validated phrase, held only until importVault consumes it. */
  const phraseRef = useRef<string | null>(null);
  /** Invalidates an in-flight provider round-trip when the user cancels. */
  const providerRun = useRef(0);

  // Anchor every entry on a flow route. Without this, a mount that did NOT come
  // through getStarted/startRestore — the popup reopening onto "/" mid-backup —
  // leaves the flow on a route the shell stops rendering the moment activation
  // flips, unmounting us mid-success instead of letting success/prefs finish.
  useEffect(() => {
    if (!FLOW_ROUTES.has(parseRoute().segments[0] ?? "")) navigate("/onboarding", { replace: true });
  }, []);

  // An activated wallet has no onboarding left to run: a cold mount that lands on
  // "welcome" (deep link, stale tab) must go home rather than offer a Get-started
  // whose createVault could only fail. Steps mid-ceremony are untouched — the
  // success/prefs tail legitimately runs after activation.
  useEffect(() => {
    if (vault?.activated && step === "welcome") navigate("/home", { replace: true });
  }, [vault?.activated, step]);

  // Resume (login model): a signed-in session with an uninitialized vault means the
  // popup closed between sign-in and the passcode — pick the ceremony back up there.
  useEffect(() => {
    if (!loginModel) return;
    let alive = true;
    services
      .getSession()
      .then((session) => {
        if (!alive || session.state !== "signed-in") return;
        if (session.handle) setHandle(session.handle);
        setStep((prev) =>
          prev === "welcome" || prev === "terms" || prev === "signin" ? "passcode" : prev,
        );
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [services, loginModel]);

  /** Shared tail of both sign-in paths: first-timers still owe a handle. */
  const finishSignIn = async (needsHandle: boolean) => {
    if (needsHandle) {
      setStep("handle");
      return;
    }
    const session = await services.getSession().catch(() => null);
    if (session?.handle) setHandle(session.handle);
    setStep("passcode");
  };

  const getStarted = () => {
    navigate("/onboarding", { replace: true });
    setMode("create");
    setStep("terms");
  };

  const startRestore = () => {
    navigate("/onboarding", { replace: true });
    setMode("import");
    setStep("terms");
  };

  const afterTerms = () => {
    if (loginModel) setStep("signin");
    else setStep(mode === "import" ? "import" : "passcode");
  };

  const startEmail = async (value: string) => {
    await services.startEmailSignIn(value); // throws → SignInStep renders it inline
    setEmail(value);
    setProviderError(null);
    setStep("code");
  };

  const verifyCode = async (code: string) => {
    const { needsHandle } = await services.verifyEmailCode(code);
    await finishSignIn(needsHandle);
  };

  const startProvider = (p: SignInProvider) => {
    const run = ++providerRun.current;
    setProvider(p);
    setProviderError(null);
    setStep("provider");
    services.signInWithProvider(p).then(
      ({ needsHandle }) => {
        if (providerRun.current === run) void finishSignIn(needsHandle);
      },
      (err: unknown) => {
        if (providerRun.current !== run) return;
        setProviderError(errorMessage(err));
        setStep("signin");
      },
    );
  };

  const cancelProvider = () => {
    providerRun.current += 1; // a late resolution must not yank the user forward
    setStep("signin");
  };

  const claim = (bare: string) => {
    setClaimError(null);
    setStep("setting-up");
    services.claimHandle(bare).then(
      () => {
        setHandle(bare);
        setStep("passcode");
      },
      (err: unknown) => {
        setClaimError(errorMessage(err));
        setStep("handle");
      },
    );
  };

  const createPasscode = async (passcode: string) => {
    // Errors throw back into PasscodeStep's inline rendering in every branch.
    if (!loginModel && mode === "import") {
      const phrase = phraseRef.current;
      if (!phrase) {
        // Shouldn't happen (import step precedes us) — recover instead of stranding.
        setStep("import");
        return;
      }
      // Re-read status here rather than trusting the snapshot this flow mounted
      // with: a second context may have created and activated a wallet since.
      const current = await services.getVaultStatus().catch(() => "unknown" as const);
      const refusal = importRefusalReason(current, sanctionedRestore);
      if (refusal) throw new Error(refusal); // PasscodeStep renders it inline
      await services.importVault(phrase, passcode);
      phraseRef.current = null;
      setStep("success");
      return;
    }
    await services.createVault(passcode);
    // Login model: the account is the recovery path — the passcode activates the
    // device. Local model: activation waits for the backup ceremony.
    setStep(loginModel ? "success" : "backup");
  };

  const confirmBackup = async () => {
    await services.confirmBackup();
    setStep("success");
  };

  switch (step) {
    case "welcome":
      // Activated wallets are redirected home by the effect above; render nothing
      // for the frame in between rather than flashing a Get-started they can't use.
      if (vault?.activated) return null;
      return (
        <WelcomeStep
          local={!loginModel}
          onGetStarted={getStarted}
          onRestore={loginModel ? undefined : startRestore}
        />
      );
    case "terms":
      return <TermsStep onContinue={afterTerms} />;
    case "signin":
      return (
        <SignInStep
          initialEmail={email}
          providerError={providerError}
          onEmail={startEmail}
          onProvider={startProvider}
        />
      );
    case "code":
      return (
        <EnterCodeStep
          email={email}
          onVerify={verifyCode}
          onResend={() => services.startEmailSignIn(email)}
          // Mistyped address escape hatch — email state is preserved for editing.
          onChangeEmail={() => setStep("signin")}
        />
      );
    case "provider":
      return <FinishInBrowserStep provider={provider} onCancel={cancelProvider} />;
    case "handle":
      return (
        <HandleStep
          value={handleDraft}
          onChange={(bare) => {
            setHandleDraft(bare);
            setClaimError(null);
          }}
          onClaim={claim}
          claimError={claimError}
        />
      );
    case "setting-up":
      return <SettingUpStep />;
    case "passcode":
      return loginModel ? (
        <PasscodeStep onSubmit={createPasscode} />
      ) : (
        <PasscodeStep
          onSubmit={createPasscode}
          step={mode === "import" ? 2 : 1}
          total={2}
          subtitle={
            mode === "import"
              ? "It unlocks Kivuli on this device. If you forget it, restore again with your recovery phrase."
              : "It unlocks Kivuli on this device. Your recovery phrase (next step) is the only way back in if you forget it."
          }
        />
      );
    case "backup":
      return (
        <BackupStep getWords={() => services.getRecoveryPhrase()} onConfirm={confirmBackup} />
      );
    case "import":
      return (
        <ImportStep
          onContinue={(phrase) => {
            phraseRef.current = phrase;
            setStep("passcode");
          }}
          // The locked-out entry gets a way back to the passcode instead of
          // "start fresh": there is a wallet on this device, and discarding it
          // is the lock screen's erase ceremony, not a link here. (createVault
          // would refuse it anyway.)
          onCancel={sanctionedRestore ? () => navigate("/", { replace: true }) : undefined}
          onStartFresh={sanctionedRestore ? undefined : () => {
            phraseRef.current = null;
            // Drop the ?start=import that brought us here: it is never consumed,
            // and a later remount would otherwise divert this create back to the
            // import screen (which a start-fresh user has no phrase for).
            navigate("/onboarding", { replace: true });
            setMode("create");
            setStep("passcode");
          }}
        />
      );
    case "success":
      return <SuccessStep handle={handle} onContinue={() => setStep("prefs")} />;
    case "prefs":
      return <PrefsStep onOpenWallet={() => navigate("/home", { replace: true })} />;
  }
}
