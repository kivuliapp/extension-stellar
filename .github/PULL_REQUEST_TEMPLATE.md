## What and why

<!-- What changes, and the problem it solves. Link the issue if one exists. -->

## How it was tested

<!-- Commands run, plus any manual checks. For wallet-behavior changes, note
     which parts of docs/runtime-qa.md you exercised. -->

## Checklist

- [ ] `npm run typecheck`, `npm test`, and `npm run build` all pass locally.
- [ ] Behavior changes come with tests.
- [ ] `WalletService` changes are mirrored in `services/mock.ts` (dev UI and Storybook still work).
- [ ] No em dashes in user-facing copy or docs (the guard test enforces this).
- [ ] User-visible changes are reflected in `CHANGELOG.md` and, where relevant, the docs.
