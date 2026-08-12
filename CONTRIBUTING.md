# Contributing to Kivuli for Stellar

Thanks for looking at the code. Kivuli is a privacy wallet, which makes the
bar unusual in one way: a well-meaning change that quietly weakens an
isolation boundary is worse here than a bug that crashes the popup. When in
doubt, ask first in an issue.

## Setup

Node 20 (pinned in `.nvmrc`, enforced by `engines`). Then:

```sh
npm ci
npm run dev        # vite dev server: the popup UI on mock data at /src/ui/index.html
npm test           # full vitest suite
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + production build + finalize-dist hardening
npm run storybook  # component workbench
npm run demo:dev   # the test bench (the counterparty page) at :5173
```

Load `dist/` as an unpacked extension via `chrome://extensions` (Developer
mode) to run the real thing. Everything runs against Stellar testnet, and
friendbot funds the bench wallet, so the full loop is free. `python3` is only
needed if you regenerate icons (`npm run icons`).

## How the code is arranged

- `src/background/`: the MV3 service worker. Approvals queue, XDR decoding,
  origin tracking, Horizon access, announcement scanning, the receive
  ladder, send rails, the keyring. All key material lives here and only here.
- `src/content/` + `src/inpage/`: the Freighter-compatible provider bridge.
  These are re-bundled as self-contained IIFEs by
  `scripts/finalize-dist.mjs`; read that file before touching them.
- `src/ui/`: popup, side panel, and approval UI over the `WalletService`
  seam. `services/bridge.ts` is the real implementation;
  `services/mock.ts` powers `npm run dev` and Storybook. A UI change that
  needs new service behavior must land in both, or the mock and reality
  drift.
- `demo/`: the standalone test bench (its own vite root,
  `vite.demo.config.ts`). It is the counterparty that pays the wallet and
  the dApp that exercises the provider.
- `tests/` and `tests/ui/`: vitest suites. `docs/` holds the runtime QA
  runbook, the release process, and design records.

## What a change needs

1. **Green pipeline.** `npm run typecheck`, `npm test`, and `npm run build`
   must all pass; CI runs exactly these plus the release packaging step.
2. **Tests with behavior.** A behavior change without a test is a regression
   waiting for a release. Pure copy or docs changes are exempt.
3. **The mock tracks the bridge.** If you extend `WalletService`, update
   `services/mock.ts` so `npm run dev` and Storybook keep working.
4. **Runtime QA for wallet behavior.** Anything touching approvals, keys,
   scanning, sends, or the provider should be checked against
   `docs/runtime-qa.md` before review. The whole runbook is free on testnet.

## Privacy invariants (the short list)

Some properties are load-bearing enough to call out. A change that touches
one of these needs to say so in the PR description:

- Per-origin derivation is deterministic and records nothing before consent.
- The receive ladder never re-issues an address that was shown to someone.
- A stealth send writes its pending announcement before any value moves.
- Ephemeral send indices are never reused within a wallet identity.
- The scan cache, origin map, and vault stay encrypted at rest; locked
  means unreadable.
- The extension exposes no probeable surface to pages
  (no web-accessible resources) and proxies no reads for unconnected sites.

## Copy rules (user-facing text)

- Plain sentences, no jargon dumps: errors reach the screen as short
  human sentences (see `src/ui/lib` and the user-error tests).
- **No em dashes anywhere in user-facing copy or docs.** Use commas,
  periods, or colons instead. This is enforced by
  `tests/no-em-dash.test.ts` across `src/`, `demo/`, the README, the
  changelog, and `docs/`.
- Warnings about money must say what actually happens. XLM amounts show
  their reserve and fee consequences plainly.

## Commit style

- Imperative, present-tense subject lines ("Add X", "Fix Y"), reasoning in
  the body when the change is not obvious.
- Small, incremental commits that each keep the pipeline green.
- No attribution trailers, sign-offs, or tool banners in commit messages.

## Pull requests

Fill in the PR template: what changed, why, how it was tested. CI must be
green. A maintainer review is required; see the branch protection below for
what the repository expects.

## Recommended branch protection (maintainers)

GitHub cannot read this from a file, so it is documented here and must be
set in Settings → Branches for `main`:

- Require a pull request before merging; require one approving review.
- Require status checks to pass: "Typecheck, test, build, package" and
  "Bench builds".
- Require branches to be up to date before merging.
- No force pushes, no deletions.
- Do not allow bypassing the above for administrators except in emergencies.

## Security issues

Never open a public issue for a vulnerability. See `SECURITY.md` for the
private reporting path.

## License

GPL-3.0-or-later. By contributing you agree your contribution is licensed
under the same terms.
