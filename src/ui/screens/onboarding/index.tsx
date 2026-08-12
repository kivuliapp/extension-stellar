/**
 * Onboarding is one login flow now (no seed phrase anywhere). The shell mounts
 * it for every pre-vault route and keeps it mounted on "/onboarding" (plus the
 * legacy "/create" / "/import" aliases) after the vault flips; the legacy
 * export names (Welcome / CreateWallet / ImportWallet) all point at the flow.
 */

export {
  OnboardingFlow,
  OnboardingFlow as Welcome,
  OnboardingFlow as CreateWallet,
  OnboardingFlow as ImportWallet,
} from "./OnboardingFlow";
