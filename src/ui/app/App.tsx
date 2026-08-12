import React, { useState } from "react";
import { Banner, Button, KivuliMark, OverlayRootContext, Spinner, Toaster } from "../components";
import { useSession } from "../state/provider";
import { useRoute } from "./router";

import { OnboardingFlow } from "../screens/onboarding";
import { Unlock } from "../screens/lock";
import { AssetDetail, Home } from "../screens/home";
import { Notifications } from "../screens/notifications";
import { Profile } from "../screens/profile";
import { Networks } from "../screens/networks";
import { Send } from "../screens/send";
import { Receive } from "../screens/receive";
import { Activity } from "../screens/activity";
import { ApprovalScreen } from "../screens/approvals";
import { ConnectedSites } from "../screens/connected";
import { Contacts } from "../screens/contacts";
import { Settings } from "../screens/settings";
import { GlobalStates } from "../screens/states";

function BootSplash() {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-4 bg-surface">
      <KivuliMark size={48} />
      <Spinner size={20} className="text-content-faint" />
    </div>
  );
}

function BootError({ message }: { message: string }) {
  const boot = useSession((s) => s.boot);
  return (
    <div className="h-full flex flex-col items-center justify-center gap-4 bg-surface p-6">
      <KivuliMark size={40} />
      <Banner variant="danger" title="Couldn't start Kivuli" className="w-full">
        {message}
      </Banner>
      <Button variant="secondary" onClick={() => void boot()}>
        Try again
      </Button>
    </div>
  );
}

/** A build with NO onboarding path at all (no sign-in and no local vault — not a
 *  shipping configuration): a quiet dev notice beats a flow that can only dead-end. */
function SignInNotWired() {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-4 bg-surface p-6 text-center">
      <KivuliMark size={40} />
      <p className="text-body text-content-muted m-0">Sign-in isn't wired in this build yet.</p>
    </div>
  );
}

/** OnboardingFlow can run iff some model is available: Kivuli login or local vault. */
function canOnboard(c: { kivuliLogin: boolean; localVault: boolean } | null): boolean {
  return !c || c.kivuliLogin || c.localVault;
}

/**
 * Route gate. Order matters (docs/service-delta.md):
 *  1. capabilities → no vault → the login onboarding flow (or the dev notice when
 *     this build can't sign in); locked → unlock — dApp approval prompts queue
 *     BEHIND the unlock screen (ux-research §6/§10: a dApp must never surface
 *     signing UI on a locked, unattended session)
 *  2. unlocked → main routes, including /approval/:id prompts
 */
export function App() {
  const route = useRoute();
  const vault = useSession((s) => s.vault);
  const capabilities = useSession((s) => s.capabilities);
  const bootError = useSession((s) => s.bootError);

  if (bootError) return <BootError message={bootError} />;
  if (!vault) return <BootSplash />;

  if (!vault.initialized) {
    if (!canOnboard(capabilities)) {
      return (
        <Frame>
          <SignInNotWired />
        </Frame>
      );
    }
    // The flow keeps its own step state; every pre-vault route lands on it
    // (it reads ?start=signin / ?start=import itself for the re-entry paths).
    return (
      <Frame>
        <OnboardingFlow />
      </Frame>
    );
  }

  if (!vault.unlocked) {
    // One exception to "everything queues behind the unlock screen": the restore
    // the lock screen itself hands off to. It replaces the wallet rather than
    // reading it, and the 12 words it demands are strictly stronger proof than
    // the passcode they stand in for — while forcing an erase first (the only
    // way to reach this before) meant losing the keys to find out the phrase was
    // mistyped. Reached only from the locked-out ceremony's own button.
    // Only over a LOCKED wallet, which is all this branch ever sees — the
    // matching submit-time check in importRefusalReason refuses the same route
    // once the wallet is unlocked, so a restored tab cannot replace a live one.
    const recovering =
      route.segments[0] === "onboarding" &&
      route.query.get("start") === "recover" &&
      capabilities?.localVault === true;
    if (recovering) {
      return (
        <Frame>
          <OnboardingFlow />
        </Frame>
      );
    }
    const lockedOut = route.path === "/locked-out";
    return (
      <Frame>
        <Unlock key={lockedOut ? "locked-out" : "unlock"} initialView={lockedOut ? "locked-out" : "unlock"} />
      </Frame>
    );
  }

  // Initialized + unlocked but never activated: the popup closed mid-onboarding.
  // Remount the flow — it resumes at the right step (login: from session state;
  // local: the backup ceremony). Same capability gate as the uninitialized branch.
  if (!vault.activated) {
    if (!canOnboard(capabilities)) {
      return (
        <Frame>
          <SignInNotWired />
        </Frame>
      );
    }
    return (
      <Frame>
        <OnboardingFlow />
      </Frame>
    );
  }

  const screen = (() => {
    switch (route.segments[0]) {
      case "approval":
        return route.segments[1] ? <ApprovalScreen id={route.segments[1]} /> : <Home />;
      // Flow routes stay mounted after activation flips so their success steps can
      // finish and navigate to /home themselves ("create"/"import" are legacy aliases).
      // Deep-linking them on a build with no onboarding model gets the dev notice too.
      case "onboarding":
      case "create":
      case "import":
        if (!canOnboard(capabilities)) return <SignInNotWired />;
        return <OnboardingFlow />;
      case "asset":
        // AssetDetail reads /asset/:chain/:assetId from the route itself.
        return <AssetDetail key={route.path} />;
      case "notifications":
        return <Notifications />;
      case "profile":
        return <Profile />;
      case "networks":
        return <Networks />;
      case "send": {
        // Documented deep link ("#/send?asset=eth", used by AssetDetail): seed the
        // flow with the wanted asset so the send surface starts scoped to it.
        const wantedAsset = route.query.get("asset");
        return <Send initial={wantedAsset ? { assetId: wantedAsset } : undefined} />;
      }
      case "receive":
        return <Receive />;
      case "activity":
        return <Activity key={route.path} initialDetailId={route.segments[1]} />;
      case "activity-filters":
        return <Activity key="activity-filters" initialFiltersOpen />;
      case "connected-sites":
        return <ConnectedSites />;
      case "contacts":
        return <Contacts />;
      case "settings":
        // /settings/contacts is its own screen; other subroutes deep-link into
        // the settings stack (incl. auto-lock, change-passcode, clear-device).
        return route.segments[1] === "contacts" ? (
          <Contacts />
        ) : (
          <Settings key={route.segments[1] ?? "root"} initialPage={route.segments[1]} />
        );
      case "states":
        return <GlobalStates />;
      default:
        // "/", "/home", "/lock" (already unlocked) — the anchor screen.
        return <Home />;
    }
  })();

  return <Frame>{screen}</Frame>;
}

/** Screen chrome shared by every route: full-height column + toast/overlay outlet. */
function Frame({ children }: { children: React.ReactNode }) {
  const [overlayRoot, setOverlayRoot] = useState<HTMLElement | null>(null);
  return (
    <div
      ref={setOverlayRoot}
      className="relative h-full flex flex-col bg-surface text-content overflow-hidden"
    >
      <OverlayRootContext.Provider value={overlayRoot}>
        {children}
        <Toaster />
      </OverlayRootContext.Provider>
    </div>
  );
}
