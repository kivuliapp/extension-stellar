# Competitive UX Research: Wallet Extension Patterns

**Sources:** flow-by-flow teardowns of six shipping browser-extension wallets (MetaMask (v12+), Rabby, Rainbow, Coinbase Wallet, Trust Wallet, Phantom) across 15 flows each (onboarding through global states).

**Method:** for each flow we extracted the convergent pattern, the threat model or failure mode it defends against, and the meaningful divergences. This document is a design brief, not a spec.

**Ground rule:** we extract *patterns* (structure, sequencing, state models, threat defenses). We do not clone pixels, copy, or layouts from any competitor.

**Kivuli deltas to keep in mind throughout:** Kivuli is not a generic wallet. It provisions a distinct, unlinkable wallet per dApp origin (persistent or ephemeral), funded over stealth-address rails. "Receive" is a shareable stealth meta-address, not a plain address. Incoming stealth outputs land in an Inbox and are swept into spendable per-dApp wallets. Recovery is a single 12-word BIP-39 phrase. Testnet-only today (Stellar testnet). MV3 extension, 360×600 popup plus expanded tab view.

---

## 1. Onboarding chooser

**Shared pattern.** All six open a full browser tab on install (never the popup) and present a binary fork: create new vs. bring existing. The import branch fans out into sub-methods on the next screen (phrase, key, hardware, watch, migration). Legal consent is gated once, up front. Nothing persists until a keyring plus password exists; abandoning mid-flow leaves no orphan secrets (Rainbow explicitly wipes incomplete vaults on welcome-mount).

**Why it exists.** A 600px popup dismisses on focus loss: fatal mid-seed-ceremony. The fork-first structure keeps each path short and prevents importers from accidentally minting a throwaway wallet. One decision per screen is the universal pacing rule.

**Divergences worth knowing.** Phantom and MetaMask lead with seedless/social custody as the mainstream default (conversion over purity). Rabby optimizes the import fan-out for power-user migration. Rainbow generates the wallet *before* any decision, deferring password to the end. Trust offers QR-sync from its mobile app so the seed never touches the keyboard.

**Kivuli adaptation.** Full-tab onboarding, two-fork chooser: create / restore from phrase. No social-login branch: it contradicts the privacy thesis. Add one (and only one) extra screen unique to Kivuli: a 3-panel explainer of the model (*one phrase → many unlinkable per-dApp wallets → funded via your stealth Inbox*), because no imported mental model covers this. Testnet-only status disclosed on the chooser itself, not buried. Guarantee the Rainbow invariant: abandoned onboarding leaves zero decryptable state.

## 2. Create password

**Shared pattern.** Single screen, password + confirm, show/hide toggles, ~8-char minimum, CTA disabled until valid + matching (inline validation on blur, never error-on-submit). Universally framed as a *device-local unlock credential, not a recovery mechanism*, usually with a mandatory "cannot be recovered" acknowledgment. Sequenced before secrets exist so the vault is encrypted before any seed is generated or revealed.

**Why it exists.** Defends against the #1 support catastrophe: users assuming password reset exists and therefore skipping seed backup. Strength meters are advisory everywhere (Rainbow's four-tier nudge); only length blocks: the industry consensus is the seed is the real secret, so password ceremony should not cost conversions.

**Divergences worth knowing.** Rainbow puts password *last* (after backup): commitment to the seed first. Trust enforces composition rules instead of a meter. All are defensible; password-before-secrets is the safer default because plaintext seed material never awaits a later step.

**Kivuli adaptation.** Password first, before seed generation. The acknowledgment copy carries extra weight here: the one phrase recovers *every* per-dApp wallet and all stealth funds. Say so on this screen, because it makes the phrase's blast radius legible early. No strength theater; length gate + advisory tier only.

## 3. Seed backup

**Shared pattern.** Warning interstitial first (anyone with this controls funds; we will never ask for it), then explicit click-to-reveal: the 12 words are never painted to screen without a deliberate action. Numbered grid, copy affordance, "I've saved it" gate. Post-onboarding re-reveal always re-gated behind password. Skipping is allowed by most, but skipping sets a *persisted backup-debt flag* that drives a recurring banner/sheet until resolved.

**Why it exists.** Hidden-by-default defends against shoulder-surfing and passive screen capture. The interstitial-before-reveal sequencing forces the threat model to be read before the secret exists on screen, and the "we will never ask" line pre-inoculates against the dominant real-world attack: social-engineering re-entry of the phrase later. Deferral-with-debt beats forced backup because blocking produces fake backups.

**Divergences worth knowing.** Coinbase makes backup mandatory in the extension (no skip). MetaMask adds a scam-awareness quiz + hold-to-reveal for later reveals (anti-clickjack, anti-social-engineering). Rainbow marks seed words `translate="no"` so browser auto-translate can't corrupt them. Copy this detail.

**Kivuli adaptation.** Full pattern as-is: interstitial → reveal → gate, skip allowed with persistent debt banner (testnet stakes are low; activation matters now). Frame the phrase's scope explicitly: it restores the meta-address keys, the Inbox scanning capability, and every per-dApp wallet. For mainnet, adopt MetaMask's hold-to-reveal + password re-gate for any later reveal.

## 4. Seed confirm

**Shared pattern.** There is no consensus: this flow is a *spectrum*, and every position on it ships in a top-tier wallet: Trust (full ordered reconstruction) → MetaMask (fill-in-the-blanks) → Rainbow (3 sampled positions, skippable, tracked) → Coinbase (hard attestation gate) → Phantom (pure self-attestation, no quiz at all).

**Why it exists.** The quiz defends against the top loss vector (clicking through backup without recording anything), but it only verifies short-term recall, not durable offline storage, and it is a major abandonment point. The market leader (Phantom) dropped it entirely; MetaMask *reduced* it from full reorder to partial slots. The trend line points toward lighter.

**Divergences worth knowing.** Rainbow's version is the best-balanced: sample 3 fixed positions from shuffled chips, multi-sensory pass/fail feedback, always-present skip, outcome analytics. Reusing the same quiz component for later settings-reveal doubles its value.

**Kivuli adaptation.** Rainbow's position: 3-slot sampled quiz, skippable, skip recorded as backup debt. On testnet, err toward conversion. Revisit for mainnet: with real funds and Kivuli's one-phrase-restores-everything model, the assurance argument strengthens; keep the quiz component reusable so the settings-reveal path can invoke it.

## 5. Import wallet

**Shared pattern.** Paste-first phrase entry (whole-phrase paste splits across per-word inputs), per-word BIP-39 validation with granular errors, 12/24 toggle, checksum validated before the CTA enables. The critical convergent step: after a valid secret, wallets *derive and preview accounts with balances* before importing. Never silently import index 0. Watch-only and imported-key accounts are permanently badged with their security properties.

**Why it exists.** Derived-account preview kills the classic "imported my seed, funds are gone" support avalanche (wrong derivation path). Per-word masking defends the single most dangerous input in the product against shoulder-surfing and capture. Badging defends against users believing the phrase restores everything.

**Divergences worth knowing.** Rainbow auto-detects phrase vs. private key in one input. Rabby/Rainbow offer watch-mode as a first-class zero-risk demo path. Hardware breadth varies (Rabby widest); Coinbase drops private-key import entirely.

**Kivuli adaptation.** Phrase entry per the shared pattern. The "derived preview" step transforms into Kivuli's signature restore moment: after phrase validation, run a visible **rediscovery scan**: stealth-announcement scanning repopulates the Inbox, and previously used per-dApp wallets re-materialize (they're deterministically derived from seed + origin, so show recovered origins with balances as they're found). This must be a first-class progressive state (found N outputs, M dApp wallets, last scanned ledger), not a spinner. Skip private-key import and watch-mode for v1; they complicate the derivation story.

## 6. Lock / unlock

**Shared pattern.** Locked state replaces the entire popup with a single password field; wrong password = inline error, unlimited retries (offline brute force is accepted: the vault is local). "Forgot password" is honestly framed as wipe-and-restore-from-phrase, never recovery. Auto-lock is a settings-driven inactivity timer enforced in the *background process* (survives popup death); manual lock in the global menu. Unlock restores the exact prior route: lock is a pause, not a reset. dApp requests arriving while locked queue behind the unlock screen.

**Why it exists.** Reset-not-recover preserves the invariant that the password is only a local encryption key, and doubles as a recurring backup audit. Queue-behind-unlock stops dApps triggering signing UI on an unattended session. Background enforcement is the only correct MV3 implementation.

**Divergences worth knowing.** Defaults range from short idle (MetaMask lineage) to 24h (Coinbase, deliberate mainstream stance). Floor option "Immediately" serves shared machines.

**Kivuli adaptation.** Adopt wholesale, plus one Kivuli-specific decision: split the keyring. Keep the **viewing key hot** in the background worker so Inbox scanning continues while locked (scanning is Kivuli's heartbeat; pausing it on lock silently breaks the product), while **spending keys** stay behind the password. Surface this honestly in settings ("scanning continues while locked; spending always requires unlock"). Queue dApp connect/sign requests behind unlock as standard.

## 7. Home dashboard

**Shared pattern.** Header: identity/account switcher + connection state + menu. Hero: single aggregated fiat balance with a privacy blur toggle. Fixed primary-action row (Send / Receive + 1–2 more) directly under the hero. Tabbed body (assets / activity / etc.). Chain is metadata (badges on rows), not a mode. Skeleton loaders, never blocking spinners; per-source partial degradation.

**Why it exists.** Aggregation kills the "wrong network, balance looks empty" class. Actions-as-fixed-row keeps money verbs one tap from launch. Balance blur is shoulder-surf/streamer defense. Ambient connection state makes phishing awareness passive.

**Divergences worth knowing.** Rabby/Phantom are fully chain-abstracted (no network selector anywhere on home); MetaMask arrived there later. Spam suppression by default (Coinbase, Phantom) beats show-then-warn.

**Kivuli adaptation.** Home is *not* a token list. Restructure around Kivuli's two balance states: hero shows **Spendable** (across per-dApp wallets) with **In Inbox** (unswept stealth outputs) as a visually distinct second figure with a one-tap Sweep action. Primary row: **Receive** (meta-address), **Sweep**, **Send**. Body tabs: **Wallets** (per-dApp wallet list: origin favicon, persistent/ephemeral badge, balance, chain badges) and **Activity**. An Inbox badge count in the header is the product's pulse. Balance blur toggle is on-brand and mandatory. Testnet banner persistent but quiet.

## 8. Send flow

**Shared pattern.** Asset-first or recipient-first stepper ending in a consolidated review before an irreversible act. Recipient field accepts address + name-service with the *resolved address echoed back*; layered risk-tiering on recipients (block malformed / warn on contract addresses, first-time sends, flagged addresses / allow). Amount with fiat toggle and fee-aware Max. Review shows recipient, amount both denominations, network, fee. Post-submit: popup can close; tx lives as a pending Activity row (speed-up/cancel on EVM), OS notification on finality.

**Why it exists.** Asset-first sequencing infers the network, killing wrong-chain sends. Echo-back resolution defeats lookalike names and clipboard-swap. Max-minus-gas prevents the stuck insufficient-gas loop. Threat-specific friction (Rainbow's token-contract explainer, L2 checkboxes; Rabby's whitelist + first-send confirm) beats generic "are you sure".

**Divergences worth knowing.** Rabby runs the same simulated, risk-checked signing surface for internal sends as for dApp txs: no dumbed-down path. Trust's gas sponsorship removes the have-token-no-gas dead end.

**Kivuli adaptation.** Two send shapes. (a) **Stealth send** to someone's meta-address: paste/QR meta-address with format validation per chain, resolved fingerprint echoed back, review shows which per-dApp wallet (or swept funds) sources it. (b) **Plain send** from a per-dApp wallet (its dApp context). Replace scam-warnings with **linkability warnings** as the Kivuli-native risk tier: warn when an action would link two per-dApp wallets on-chain (e.g., funding one directly from another) and offer the stealth-rail route instead. Follow Rabby: no dumbed-down internal path. Sends get the same confirmation surface as dApp txs.

## 9. Receive flow

**Shared pattern.** Deliberately minimal everywhere: chain/asset choice first (so the right address format is shown), then large locally-generated QR + full address + one-tap copy with visible confirmation (toast/checkmark). No payment-request URIs, no amount builders. Five of six treat receive as an address-display problem, not a flow.

**Why it exists.** Chain-first sequencing defends the top receive-side loss: deposits on the wrong chain to a valid-looking address. Copy confirmation defends against clipboard-hijack uncertainty. Local QR works offline.

**Divergences worth knowing.** Coinbase is the outlier that matters for Kivuli: it pushes a *human-shareable identity* (cb.id username) as the receiving artifact instead of a raw address, reducing address exposure entirely.

**Kivuli adaptation.** This is Kivuli's hero flow and its biggest divergence: the shareable artifact is the **stealth meta-address**: long, chain-scoped, and *safe to share publicly*. Keep the minimal anatomy (chain-first → QR → copy → toast) but invert the messaging: where competitors warn about address exposure, Kivuli teaches "share this anywhere; every payment to it arrives unlinkable, in your Inbox." One short inline explainer on first visit (payments land in Inbox → you sweep them), never repeated. Never expose a raw per-dApp wallet address on this surface.

## 10. Connect modal

**Shared pattern.** Dedicated approval window (not in-page overlay: anti-clickjack), origin rendered prominently and *separately from dApp-supplied branding* (favicon + hostname). Plain-language permission statement including what connection does NOT grant. Automated origin reputation (blocklists/reputation feeds) injecting warnings before user judgment; flagged origins get demoted/renamed approve buttons or full interstitials. Per-origin connection state, listed and revocable afterward; requests queue behind lock.

**Why it exists.** Origin-first display fights lookalike-domain phishing; reputation infrastructure moves defense off user vigilance (Phantom's blocklist collapses flagged-site connect rates to near zero). Account scoping defends against portfolio enumeration: a *privacy* threat every competitor mitigates only partially.

**Divergences worth knowing.** MetaMask: itemized account+network permission editing (CAIP-25 style). Rabby: current-account grant + per-dApp chain memory. Rainbow: wallet/network pickers embedded in the prompt itself, killing the connect-retry loop.

**Kivuli adaptation.** This is where Kivuli's thesis becomes UI. The connect modal's job is not "which accounts to expose". It's **provisioning**: origin at top, then the choice that defines the product: **use this origin's existing wallet** (if one exists), or **create one, persistent or ephemeral**, with a one-line unlinkability statement (this dApp sees only this wallet; it cannot see your other wallets, Inbox, or meta-address). Default: fresh persistent wallet per new origin. If the new wallet needs funding, chain directly into the sweep/fund step rather than dead-ending. Per-origin management (view, disconnect, archive ephemeral) lives behind a header connection indicator, MetaMask-style. Portfolio enumeration isn't a scoping option to configure: it's structurally impossible; say so.

## 11. Transaction confirmation

**Shared pattern.** Simulation-first, unanimously: the primary surface is the predicted *outcome*: estimated balance changes (assets leaving/entering, approval scope changes), with decoded calldata, raw hex, and fee editing behind progressive-disclosure layers. Origin + plain-language intent heading at top. Risk verdicts escalate friction proportionally: normal → warning banner → per-warning acknowledgment or demoted "Proceed Anyway". Approvals get special treatment (unlimited flagged, caps editable in-flow). Simulation failure is itself a surfaced warning state, never silently omitted.

**Why it exists.** Users cannot audit calldata; they can audit "this removes all your NFTs". Simulation-first is the anti-drainer pattern with documented efficacy (MetaMask/Blockaid's Ledger-Connect-Kit result). Contract provenance (age, verification, interaction history: Rabby/Rainbow) defends against fresh drainer deployments. Reserved, escalating friction preserves alarm value.

**Divergences worth knowing.** Rabby's forced per-warning checkboxes and in-flow allowance editing are the deepest implementation; Trust leans on a color-coded verdict instead of decode depth; Rainbow's "No Changes Detected" as an explicit outcome is a strong detail.

**Kivuli adaptation.** Keep the full stack: simulation-first balance diff, layered detail, escalating risk friction. Add a persistent **identity line**: which per-dApp wallet is signing, for which origin. The confirmation is where the compartmentalization promise is either kept or broken, so a mismatch (dApp requesting a signature from a wallet not bound to its origin) is a *red-tier* violation, not a warning. Insufficient fee balance in a per-dApp wallet must not dead-end: offer an inline stealth-rail top-up (Trust's gas top-up, privacy-preserving version). Testnet simulation infra permitting, degrade gracefully with an explicit "could not simulate" state.

## 12. Network switcher

**Shared pattern.** The industry has structurally moved off "one global active network": chains are always-on metadata (Rabby, Phantom, Trust, Coinbase aggregate by default; MetaMask followed), network context is per-dApp-connection, and dApp-initiated add/switch requests surface as origin-labeled approval prompts. Custom-network forms, where they exist, validate chain ID against the RPC's reported ID.

**Why it exists.** Removing global network state removes the acting-on-the-wrong-chain error class. Custom-RPC entry is a real attack surface (a malicious RPC lies about balances and censors), which is why the strictest position exists.

**Divergences worth knowing.** Phantom is the pole: a fixed curated chain set, *no custom RPC at all*, accepting the lost segment in exchange for guaranteed simulation/spam quality. MetaMask is the opposite pole (full custom-network editor with layered validation).

**Kivuli adaptation.** Take Phantom's position, harder: a single curated network (Stellar testnet), no custom RPC, no network switcher on home: chain is an attribute of assets, Inbox outputs, and per-dApp wallets. For Kivuli the argument is stronger than Phantom's: a user-supplied RPC is also a **deanonymization vector** (it observes scanning queries and per-wallet activity from one IP), so RPC curation is a privacy control, not just a safety one. Document that stance in settings rather than offering the toggle.

## 13. Account management

**Shared pattern.** Account list grouped by *key source* with security properties always legible (badges: imported, hardware, watch-only), aggregate balance per row, inline rename, copy/QR/explorer per account. The universally correct asymmetry: seed-derived accounts can be **hidden, never deleted** (the phrase still controls them); only imported/external ones are removable. Secret export (key/phrase) always re-gated behind password + warnings. Search/pin/reorder for long lists.

**Why it exists.** Hide-not-delete prevents the "removed my account, thought funds were gone" failure and its inverse ("deleted it, lost my key"). Source grouping keeps each address's signing model obvious. Re-auth before secret reveal defends the unlocked-unattended browser.

**Divergences worth knowing.** Rainbow's seed-scoped "wallet groups" make HD derivation the visible mental model. Phantom bundles multichain addresses into one account object, and its guidance promotes account-per-risk-context: the closest existing pattern to Kivuli's whole product.

**Kivuli adaptation.** The account list *is* the per-dApp wallet list (same surface as home's Wallets tab, expanded). Group by origin; badge persistent vs. ephemeral; names default to origin (auto-labeled, renameable). All wallets are seed-derived, so the rule is uniform: **archive/hide, never delete**: an emptied ephemeral wallet auto-offers archival after sweep-out. Per-wallet detail: origin binding, chain addresses, explorer links, activity. No manual "add account" fan-out: wallets are born from connect (or an explicit "new wallet for a dApp" utility), which is the model difference to teach, not hide.

## 14. Settings

**Shared pattern.** Sectioned settings with a dedicated Security & Privacy area carrying the weight: auto-lock timer, change password, secret reveal (re-gated: password, sometimes quiz + hold-to-reveal), connected-dApps management, analytics opt-out. Dangerous actions individually re-authenticated, never trusting that settings is "inside" the wallet. Preferences (currency, theme, language) instant-apply.

**Why it exists.** Per-action re-auth defends momentary access to an unlocked session. MetaMask's granular privacy page (every convenience feature that phones home individually toggleable, with plain-language data-leaves-device explanations) is the transparency benchmark because every remote call is a metadata leak.

**Divergences worth knowing.** Phantom's settings *minimalism* (no custom RPC, no gas defaults, no nonce editing) is product identity, not laziness. Rainbow elevates approval hygiene (revoke manager) to top level. Address books are dying (Coinbase, Phantom rely on names/recents).

**Kivuli adaptation.** Phantom's minimalism + MetaMask's privacy transparency. Sections: Security (auto-lock, change password, reveal phrase behind password + hold-to-reveal), Privacy (every remote endpoint the extension touches: RPC, scanner, price feeds, enumerated with what each learns; analytics absent or off-by-default: a privacy wallet that phones home is dead on arrival), dApp Wallets (per-origin management, archive), Scanning (status, last-scanned cursors per chain, manual rescan), About (testnet status, version). No address book, no custom networks, no gas defaults.

## 15. Global states

**Shared pattern.** A consistent severity hierarchy everywhere: toast (transient confirmation) < inline field error < persistent banner (unresolved condition, e.g. backup debt) < sheet/interstitial (teachable moment / security gate) < full error boundary. Skeletons mirror real row layouts; spinners live inside buttons, never replacing context. Stale-while-revalidate for balances. Empty states are task-oriented CTAs, never blanks. Failure domains are partitioned: one dead RPC degrades its rows, never the app. Async finality handled by pending Activity rows + OS notifications, since the popup closes before resolution. Red is *reserved* for the threat tier.

**Why it exists.** Popup sessions are 3-second glances; cold spinners would dominate the product. Persistent banners encode unresolved security debt as UI state. If everything is red, nothing is.

**Divergences worth knowing.** MetaMask's crash screen with downloadable state log is an unusually good support loop. Rainbow's discipline: every interrupted flow (mid-task lock, pre-onboarding dApp request, abandoned onboarding) has an explicit recovery path.

**Kivuli adaptation.** Adopt the full hierarchy, plus two Kivuli-native ambient states: (1) **scanner status**: last-scanned ledger per chain, quietly visible (footer/inbox header), with lag surfaced as a degraded state, because "is my Inbox current?" is Kivuli's version of "is my balance right?"; (2) **Inbox arrivals** as OS notifications (payment received → sweep prompt) and **sweep lifecycle** as pending Activity rows. Empty Inbox → "share your meta-address" CTA; empty wallet list → "connect to a dApp" CTA. Red reserved exclusively for security/linkability violations.

---

## Cross-cutting principles

1. **Full tab for ceremonies, popup for glances.** Anything involving secrets, provisioning, or multi-step commitment runs in the expanded tab; the 360×600 popup is for status, approvals, and quick actions.
2. **Progressive disclosure, outcome-first.** Lead with what will *happen* (balance diff, provisioned wallet, received payment); mechanics (calldata, fees, derivation) live behind layers. One decision per screen in ceremonies.
3. **Secrets are never ambient.** Hidden until explicit reveal; warned before shown; re-gated (password, hold-to-reveal) on every later access; encrypted before they exist.
4. **Proof-of-backup as tracked debt, not a wall.** Allow deferral, persist the debt, resurface until resolved. Light verification (sampled quiz) over heavy ceremony; revisit at mainnet.
5. **Origin is the trust anchor.** Every dApp-initiated surface leads with the verified origin, rendered independently of dApp-supplied branding, and in Kivuli, origin is also the *identity boundary* that names and scopes each wallet.
6. **Structural safety beats configurable safety.** Curate chains and RPCs (no custom entry), make cross-wallet leakage impossible rather than warned-about, suppress spam by infrastructure. For Kivuli, curation is a privacy control.
7. **Reserve the alarm channel.** Escalating friction proportional to risk; red exclusively for threats and linkability violations, never for mundane errors.
8. **Never strand the user.** Every failure, interruption, and empty state has a next action: lock resumes the prior route, insufficient fees offer top-up, empty Inbox offers the meta-address, pending work survives popup death via Activity + notifications.
9. **Honest self-custody language.** Password unlocks, phrase recovers, forgetting means wipe-and-restore: stated at creation, enforced everywhere, never softened.
