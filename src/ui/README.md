# Kivuli — UI layer (mock-data phase)

Production-quality UI for the extension, built **UI-first**: every screen is fully
interactive against `MockWalletService`; wiring to the real background is a later
service swap. The old wired popup (`src/popup/`) is untouched and still ships.

## Ground rules (enforced in review)

1. **Tokens only.** No hardcoded colors, font sizes, spacing, radii, shadows, or
   durations anywhere. Use the semantic Tailwind utilities from
   `src/ui/tokens/theme.css` (`bg-surface-raised`, `text-content-muted`,
   `border-border-subtle`, `text-body-strong`, `rounded-md`, `shadow-1`,
   `duration-(--motion-fast) ease-standard`, …). Spacing: 4px grid for layout
   (`p-1..p-6`, `gap-2`, …); 2px half-steps (`gap-1.5`, `py-2.5`) are allowed for
   intra-component optics — never finer. Raw palette utilities (`bg-ink-800`, `text-teal-300`)
   exist but semantic ones are always preferred. Layout dims via
   `w-(--popup-w) h-(--popup-h)` / `max-w-(--expanded-max-w)`.
2. **Both themes.** Semantic tokens flip with `[data-theme]` automatically — never
   assume dark. Check anything with a fixed color (QR cards are the one sanctioned
   exception) in both themes.
3. **WCAG AA.** Full keyboard operability, visible focus (global `:focus-visible`
   handles it — don't suppress outlines), `aria-label` on every icon-only control,
   `role="alert"`/`aria-live` for errors and async status, labels wired to inputs.
4. **All states.** Every screen handles: loading (skeletons, not spinners, for
   lists), empty, error (inline `Banner` + retry), and offline
   (`ServiceError.code === "offline"`). Buttons show `loading` during async ops
   and disable while invalid.
5. **Original copy.** Sentence case, concise, no exclamation marks, no copy
   borrowed from other wallets. Security copy explains the *threat*, not just the
   rule (see `docs/ux-research.md`).
6. **Popup-first sizing.** Screens must be complete inside 360×600 (the shell
   scrolls the content area, never the window). The expanded view is the same
   screen with room to breathe — avoid fixed pixel widths; use flex/grid.
7. **Addresses & amounts.** Always `AddressText` (mono, middle-truncated, copy)
   and `Amount` (tabular mono, optional fiat). No seed-phrase surfaces exist —
   Kivuli is login-based.

## Building blocks

- **Primitives** (`src/ui/components`): Button/IconButton, Input/PasswordInput/
  PasswordStrength/TextArea, Select, Toggle/Checkbox, Card/Divider/SectionLabel,
  ListRow, Tabs/SegmentedControl, Badge/StatusDot, Banner, Modal/ConfirmDialog
  (sheet mode too), Toast (`useSession().pushToast`), Skeleton/SkeletonList,
  EmptyState, AddressText, Amount, Avatar/TokenIcon, OriginBadge, QRCard,
  StepHeader, KivuliMark/KivuliBrand, Spinner, KeyValueList.
  Extend by composition; add a new primitive only if two screens need it.
- **Services** (`src/ui/services`): `useServices()` → `WalletService`;
  behavior rules of the mock are documented at the top of `mock.ts`
  (`password123`, `@jordan` resolves, amounts ending in `13` fail broadcast, …).
- **Session** (`src/ui/state/provider.tsx`): `useSession(selector)` for vault
  status, accounts, selected account, networks, settings, approvals, and
  `pushToast`. Instance-scoped — Storybook mounts isolated providers.
- **Router** (`src/ui/app/router.tsx`): `useRoute()`, `navigate("/send")`,
  `goBack()`. Multi-step flows keep step state internal (component state), not in
  the route.

## Stories

One `*.stories.tsx` per screen/primitive, colocated. Screens wrap themselves:

```tsx
const meta = {
  title: "Screens/Send",
  component: Send,
  decorators: [
    (S) => (
      <UiProvider vault="unlocked">
        <div className="w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
          <S />
        </div>
      </UiProvider>
    ),
  ],
} satisfies Meta<typeof Send>;
```

Cover the states that matter per flow (default / empty / slow / error via
`UiProvider scenario=…`, vault presets via `vault=…`, approvals via
`approvals={["connect"]}`). The theme toolbar covers dark/light — don't fork
stories per theme.

## Verify locally

```
npx tsc --noEmit        # must stay clean
npm test                # token-sync + vault suites
npx vite build          # extension build incl. ui entry
npm run storybook       # visual review — http://localhost:6006
npm run dev             # click-through: http://localhost:5173/src/ui/index.html?frame=popup
```
