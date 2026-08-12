import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ReactNode } from "react";
import type { MockOptions } from "../../services/mock";
import { MOCK_RECOVERY_WORDS } from "../../services/fixtures";
import { UiProvider } from "../../state/provider";
import { OnboardingFlow } from "./OnboardingFlow";
import { TermsStep, WelcomeStep } from "./Intro";
import { EnterCodeStep, FinishInBrowserStep, SignInStep } from "./SignIn";
import { HandleStep, SettingUpStep } from "./Handle";
import { PasscodeStep } from "./Passcode";
import { BackupStep, ImportStep } from "./Recovery";
import { PrefsStep, SuccessStep } from "./Finish";

/**
 * Popup-frame shell. The login flow is fully interactive against the mock:
 * any email works, the emailed code is `482019`, `@jordan` is taken (with
 * suggestions), any other handle is free, and any ≥8-char passcode activates.
 */
function Shell({ children, ...options }: MockOptions & { children: ReactNode }) {
  return (
    <UiProvider vault="uninitialized" session="signed-out" {...options}>
      <div className="w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
        {children}
      </div>
    </UiProvider>
  );
}

const noop = () => {};
const asyncNoop = async () => {};

const meta = {
  title: "Screens/Onboarding",
  component: OnboardingFlow,
} satisfies Meta<typeof OnboardingFlow>;

export default meta;

/** The whole login flow, end to end: welcome → terms → sign-in → … → prefs. */
export const Flow: StoryObj = {
  render: () => (
    <Shell>
      <OnboardingFlow />
    </Shell>
  ),
};

/**
 * Signed in but no vault yet (the popup closed between sign-in and the passcode):
 * the flow resumes directly at the passcode step.
 */
export const FlowResumesAtPasscode: StoryObj = {
  name: "Flow: resume signed-in",
  render: () => (
    <Shell session="signed-in">
      <OnboardingFlow />
    </Shell>
  ),
};

/** Every service call stretches to ~2.2s — spinners on send-code, verify, claim, vault. */
export const FlowSlow: StoryObj = {
  name: "Flow: slow",
  render: () => (
    <Shell scenario="slow">
      <OnboardingFlow />
    </Shell>
  ),
};

/** Every service call rejects — each step surfaces the failure inline. */
export const FlowError: StoryObj = {
  name: "Flow: error",
  render: () => (
    <Shell scenario="error">
      <OnboardingFlow />
    </Shell>
  ),
};

/** Offline: connectivity messages render where the user is, not as dead ends. */
export const FlowOffline: StoryObj = {
  name: "Flow: offline",
  render: () => (
    <Shell scenario="offline">
      <OnboardingFlow />
    </Shell>
  ),
};

/**
 * The local-vault flow the real bridge build runs today (no Kivuli server):
 * welcome → terms → passcode → 12-word backup → success. "I already have a
 * recovery phrase" on the welcome step exercises the import path (any valid
 * BIP-39 phrase passes the inline check; the mock accepts any 12 words after).
 */
export const FlowLocal: StoryObj = {
  name: "Flow: local vault (no sign-in)",
  render: () => (
    <Shell capabilities={{ kivuliLogin: false }}>
      <OnboardingFlow />
    </Shell>
  ),
};

// --- individual steps ------------------------------------------------------------------

export const Welcome: StoryObj = {
  name: "ONB-01 Welcome",
  render: () => (
    <Shell>
      <WelcomeStep onGetStarted={noop} />
    </Shell>
  ),
};

export const Terms: StoryObj = {
  name: "ONB-02 Terms & consent",
  render: () => (
    <Shell>
      <TermsStep onContinue={noop} />
    </Shell>
  ),
};

export const SignIn: StoryObj = {
  name: "ONB-03 Sign in",
  render: () => (
    <Shell>
      <SignInStep initialEmail="" providerError={null} onEmail={asyncNoop} onProvider={noop} />
    </Shell>
  ),
};

/** Wrong code → the incorrect-code state (any code other than 482019). */
export const EnterCode: StoryObj = {
  name: "ONB-05 Enter the code",
  render: () => (
    <Shell>
      <EnterCodeStep
        email="maya@example.com"
        onVerify={async (code) => {
          if (code !== "482019")
            throw new Error("That code didn't match. Check the newest email.");
        }}
        onResend={asyncNoop}
        onChangeEmail={noop}
      />
    </Shell>
  ),
};

/** Live availability against the mock: `jordan` is taken, everything else is free. */
function HandleDemo() {
  const [value, setValue] = useState("");
  return <HandleStep value={value} onChange={setValue} onClaim={noop} claimError={null} />;
}

export const Handle: StoryObj = {
  name: "ONB-06 Choose your @handle",
  render: () => (
    <Shell>
      <HandleDemo />
    </Shell>
  ),
};

export const FinishInBrowser: StoryObj = {
  name: "ONB-07 Finish in browser",
  render: () => (
    <Shell>
      <FinishInBrowserStep provider="google" onCancel={noop} />
    </Shell>
  ),
};

export const SettingUp: StoryObj = {
  name: "ONB-08 Setting up",
  render: () => (
    <Shell>
      <SettingUpStep />
    </Shell>
  ),
};

export const Passcode: StoryObj = {
  name: "ONB-04 Create a passcode",
  render: () => (
    <Shell>
      <PasscodeStep onSubmit={asyncNoop} />
    </Shell>
  ),
};

export const WelcomeLocal: StoryObj = {
  name: "ONB-01L Welcome: local vault",
  render: () => (
    <Shell>
      <WelcomeStep local onGetStarted={noop} onRestore={noop} />
    </Shell>
  ),
};

export const Backup: StoryObj = {
  name: "ONB-09L Write down your recovery phrase",
  render: () => (
    <Shell>
      <BackupStep getWords={async () => [...MOCK_RECOVERY_WORDS]} onConfirm={asyncNoop} />
    </Shell>
  ),
};

/** A phrase that fails the checksum shows the inline validation, not a dead end. */
export const Import: StoryObj = {
  name: "ONB-10L Restore your wallet",
  render: () => (
    <Shell>
      <ImportStep onContinue={noop} onStartFresh={noop} />
    </Shell>
  ),
};

export const Success: StoryObj = {
  name: "ONB-15 Success",
  render: () => (
    <Shell>
      <SuccessStep handle="maya" onContinue={noop} />
    </Shell>
  ),
};

export const Prefs: StoryObj = {
  name: "ONB-16 Pin & preferences",
  render: () => (
    <Shell>
      <PrefsStep onOpenWallet={noop} />
    </Shell>
  ),
};
