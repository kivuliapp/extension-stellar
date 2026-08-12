# WalletService delta: Kivuli model (post AR-01…AR-13)

> Design record carried over from the EVM extension
> (https://github.com/kivuliapp/extension). The addendum's invariants still
> govern this build's onboarding and restore flows. Chain-specific artifacts
> in the login-model spec below (ENS-style names, `.sol` handles, hex fixture
> addresses) are part of that history and predate the Stellar port; the live
> service contract is `src/ui/services/types.ts`.

Applies to `src/ui/services/types.ts`, `mock.ts`, `fixtures.ts`, `bridge.ts`,
`src/ui/app/router.tsx`, `src/ui/app/App.tsx`. Keep everything green
(`npx tsc --noEmit` + `npm test` + `npx vite build`).

## Principles

- The extension is a **Kivuli client**: login-based (email OTP / Google / Apple /
  passkey), one @handle identity, no seed phrase anywhere in the UI. The local
  password becomes a **passcode** (copy-level; method names stay `unlock`/
  `createVault`/`changePassword`/`resetVault` for wiring compatibility).
- `BridgeWalletService` cannot support login until Kivuli server endpoints exist:
  implement the new methods as `throw new ServiceError("Not available in this build yet", "internal")`
  and report `kivuliLogin: false` in capabilities. `MockWalletService` implements
  everything (happy path + error cases; keep the `Scenario` behaviors).

## types.ts changes

REMOVE from `WalletService` (no phrase surfaces exist in the design):
`getRecoveryPhrase`, `confirmBackup`, `restoreVault`, `revealPhrase`.
(Bridge may keep private helpers; they just leave the interface.)

ADD types:

```ts
export type SessionState = "signed-out" | "signing-in" | "signed-in";
export interface SessionInfo {
  state: SessionState;
  email?: string;
  handle?: string;        // "@maya" (leading @ included in display helpers, stored bare)
  kivuliName?: string;    // "maya.kivuli.eth"
}
export type SignInProvider = "google" | "apple" | "passkey";

export interface Profile {
  handle: string;         // "maya"
  kivuliName: string;     // "maya.kivuli.eth"
  payLink: string;        // "pay.kivuli.xyz/maya"
  metaAddress: string;
}

export type ReceiveIdentityKind = "handle" | "kivuli-name" | "one-time";
export interface ReceiveIdentity {
  kind: ReceiveIdentityKind;
  /** What the QR encodes (pay link, name, or concrete address). */
  qrValue: string;
  /** Human display line under the QR. */
  display: string;
  /** Concrete chain + address for one-time identities. */
  chain?: ChainKey;
  address?: string;
  /** Calm guidance line ("Anyone can pay this: …" / "Only send X on Y…"). */
  note: string;
}

export interface NotificationItem {
  id: string;
  type: "payment" | "security" | "product";
  title: string;
  body?: string;
  amountFiat?: number;
  timestamp: number;
  read: boolean;
}
```

MODIFY:

- `RecipientKind` → `"address" | "ens" | "sol-name" | "handle" | "meta-address"`.
- `RecipientResolution` gains `privacy?: "private" | "public"` (private = recipient
  has a meta-address → end-to-end; public = raw address, visible on their side)
  and `displayName?: string` ("@jordan", "amara.eth").
- `ActivityKind` gains `"shield"` (auto-shield: "Moved to your private balance").
- `WalletCapabilities` gains `kivuliLogin: boolean` and `notifications: boolean`.
- `UiSettings` gains `notifyPayments: boolean; notifySecurity: boolean; notifyProduct: boolean`.

ADD to `WalletService`:

```ts
// --- session / identity (Kivuli account) ---------------------------------------------
getSession(): Promise<SessionInfo>;
startEmailSignIn(email: string): Promise<void>;              // sends the 6-digit code
verifyEmailCode(code: string): Promise<{ needsHandle: boolean }>;
signInWithProvider(p: SignInProvider): Promise<{ needsHandle: boolean }>; // opens tab; resolves on return
checkHandle(handle: string): Promise<{ available: boolean; suggestions: string[] }>;
claimHandle(handle: string): Promise<void>;                  // resolves when provisioning completes
signOut(): Promise<void>;                                    // keeps device data, ends session
getProfile(): Promise<Profile>;

// --- receive -------------------------------------------------------------------------
getReceiveIdentity(kind: ReceiveIdentityKind, chain?: ChainKey): Promise<ReceiveIdentity>;
refreshOneTimeAddress(chain: ChainKey): Promise<ReceiveIdentity>;

// --- notifications -------------------------------------------------------------------
getNotifications(): Promise<NotificationItem[]>;
markNotificationsRead(): Promise<void>;
```

## mock.ts / fixtures.ts

- Persona: user **@maya** / maya.kivuli.eth / pay.kivuli.xyz/maya; counterparties
  **amara.eth** (0x8B2f…9D44), **@jordan**, **jordan.sol** (5Njw…7vjY).
- `startEmailSignIn` accepts any email; `verifyEmailCode("482019")` succeeds
  (anything else → ServiceError "invalid-password" with copy-friendly message);
  first sign-in → `needsHandle: true`.
- `checkHandle("jordan")` → taken with suggestions ["jordan7", "jordanO"]; others available.
- `claimHandle` waits ~1.2s (the Setting-up screen), then session becomes signed-in.
- `signInWithProvider` resolves after ~1.5s (simulated tab round-trip).
- One-time receive: `refreshOneTimeAddress` mints a new fixture address each call;
  previous ones stay valid (note copy reflects that).
- Activity fixtures include one `shield` item ("Moved to your private balance",
  counterparty absent, origin absent).
- Notifications fixtures: payment (+$240 from @jordan), security sign-in, product.
- Keep Scenario behaviors: `empty` (fresh account), `slow`, `error`, `offline`.
- Password rules stay (password123 unlocks; amounts ending "13" fail broadcast).

## bridge.ts

- New methods: throw `ServiceError("Not available in this build yet", "internal")`.
- `capabilities()` adds `kivuliLogin: false, notifications: false`.
- Remove interface-dead phrase methods from the public surface (keep whatever the
  background still needs as private).

## router.tsx / App.tsx

Routes (hash router, keep existing pattern):
`#/onboarding` (welcome→terms→sign-in→code→handle→setting-up→passcode→success→prefs),
`#/lock`, `#/locked-out`, `#/home` (tabs tokens|activity), `#/asset/:id`,
`#/notifications`, `#/profile`, `#/networks`, `#/send`, `#/receive`,
`#/activity/:id`, `#/activity-filters`, `#/approval/:id`, `#/connected-sites`,
`#/settings/*` (general, security, advanced, notifications, experimental, about,
help, contacts, auto-lock, change-passcode, clear-device), `#/states`.

App gate order: capabilities → session/vault status → route. If vault
uninitialized AND `kivuliLogin` is false (bridge build): render a quiet dev
notice ("Sign-in isn't wired in this build yet") instead of onboarding, never a
dead login form.

---

## Addendum (2026-08-03): local-vault onboarding restored behind `localVault`

The dev-notice dead end above made the real build uninstallable: no server → no
sign-in → no way to even create the vault the background fully supports. The
phrase surfaces removed earlier return, but **capability-gated** so the login
model above stays untouched wherever `kivuliLogin` is true.

- `WalletCapabilities` gains `localVault: boolean`. Bridge: `kivuliLogin: false,
  localVault: true` (runs the local flow). Mock: both true (login flow wins);
  stories override via `MockOptions.capabilities` (e.g. `{ kivuliLogin: false }`).
- `WalletService` regains, named for the UI contract: `getRecoveryPhrase()`
  (backup ceremony, unlocked pre-activation), `revealRecoveryPhrase(password)`
  (SRP-reveal contract: passcode re-entry even while unlocked),
  `importVault(recovery, password)` (restore; activates immediately),
  `confirmBackup()` (what activates a created vault). Bridge maps them 1:1 onto
  the existing `vault:*` background messages; **bridge `createVault` no longer
  auto-confirms**: activation is the backup step's job in the local flow.
- OnboardingFlow variants (chosen by capability):
  login: unchanged; local: welcome → terms → passcode → 12-word backup →
  success → prefs; restore: welcome ("I already have a recovery phrase") →
  terms → import (checksum-validated inline with @scure/bip39, same rules as the
  background keyring) → passcode → success. `?start=import` (post-erase restore)
  begins at the phrase entry, mirroring `?start=signin`. An initialized +
  unlocked + unactivated vault resumes at the backup step.
- Lock screen: local model's locked-out view hands off to the onboarding restore
  behind an explicit "I have my 12 words" checkbox (`?start=recover`) and
  **destroys nothing itself**: `restoreVault` replaces the vault in one step, so
  the keys survive until a valid phrase and a new passcode are both accepted.
  Losing the phrase is a separate admission ("I don't have my recovery phrase")
  that reveals its own erase panel; the no-capability honest dead end remains for
  builds with neither model.
- Settings: Security gains a "Recovery phrase" row (`#/settings/recovery-phrase`,
  local builds only) → passcode-gated reveal page. Advanced clear-device copy
  gets a third variant: recoverable, but only with the phrase.

### Invariants the review pass pinned down (keep these true)

`importVault` maps to the background's `restoreVault`, which, unlike
`createVault`, overwrites the vault record **unconditionally**. The UI is the
only guard on that, so:

- **Entry precedence lives in one pure, tested function**, `initialStepFor`
  (tests/ui/onboarding-entry.test.ts): an interrupted backup outranks any start
  query (queries are never consumed, so a stale one must not divert a mid-create
  user); `?start=import` is honored **only** over a non-activated vault; a query
  for a model this build lacks is ignored rather than rendered as a dead-end flow.
  A regression here silently destroys live wallets. Change it with a test.
- **The gate runs again at submit time**, `importRefusalReason`, because this
  flow can sit open in a second context while a wallet is created elsewhere, and
  a mount-time answer goes stale. `?start=recover` (the lock screen's ceremony)
  is the only entry allowed over an activated vault, and only while that vault is
  **locked**: URLs outlive ceremonies (tab restore, bookmarks), so a wallet that
  has since been unlocked is never replaced by one.
- **Restoring is an identity swap, not a passcode change.** `vault:restore`
  rejects pending approvals, drops the cached OpaqueClient and dappRoot (it does
  not lock, so nothing else would), clears connections, tokens, scan state,
  contacts and prefs, and tells connected pages their accounts are gone. Anything
  left behind belongs to the wallet that was replaced.
- **Every entry anchors on `/onboarding`.** A mount that didn't come through
  `getStarted`/`startRestore` (popup reopening onto `/` mid-backup) sits on a
  route the shell stops rendering the instant activation flips, which would
  unmount the flow mid-success. "Start fresh instead" re-navigates for the same
  reason: to drop the stale `?start=import`.
- **BackupStep re-reads the phrase before activating** and refuses to activate
  if it changed: a second UI context running `createVault` resets a still-inactive
  vault (bridge retry path), which would otherwise activate a wallet whose words
  the user never saw.
- **`revealRecovery` shares `unlock`'s attempt counter** (keyring.ts): same
  password, strictly higher prize, so an unthrottled reveal would be a free
  oracle routing around the unlock screen's lockout. The page mirrors the
  cooldown UI.
- **`resetVault` clears the popup-side contacts and prefs** too: the background
  only clears what it owns, and leaving them lets one wallet's counterparties
  reappear inside a different restored wallet.
