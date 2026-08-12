# Changelog

All notable changes to Kivuli for Stellar. Versions match the manifest (and
the About screen), so a bug report quoting About names an exact entry here.

Beta installs are unpacked and **never auto-update**: every entry below
reaches users only when they re-download and overwrite in place
(see docs/release.md).

## 0.1.0 (2026-08-12)

First release on Stellar, ported from the EVM extension
(https://github.com/kivuliapp/extension). Kivuli for Stellar is a
self-custodial privacy wallet on Stellar testnet, built on the Opaque
protocol's stealth address rails.

Every site you connect gets its own Stellar account, served over a
Freighter-compatible provider (`window.kivuli`, and `window.freighterApi`
when no other wallet has claimed it), so existing Stellar dApps connect
without a code change and no site ever sees a shared account, your balance,
or where else you go. Receiving is private without sender cooperation: the
Receive screen hands out plain `G...` addresses from a seed-derived ladder
that any wallet or exchange can pay, and each payment lands at a one-time
account only your wallet can find and spend. Stealth-aware senders can pay
your meta-address instead; the wallet scans announcements from the stealth
announcer contract and reconstructs the matching keys. Discovered money
sweeps wherever you choose, and sends cover both plain payments and two-leg
stealth sends (fund the one-time account, then publish the announcement),
with the announcement retried until it lands so a crash between the legs
never strands money the recipient cannot find.

Everything stays on your device: one 12-word phrase, verified at backup,
recovers the meta-address, the receive ladder, and every per-site account.
Transaction approvals decode XDR into plain words (operations, fees in XLM,
memos verbatim), dangerous operations like account merges and signer changes
get hard warnings, and a site asking the wallet to sign for an account it was
never granted is called out. This build runs on Stellar testnet only, where
the Opaque protocol contracts are deployed: no real funds are involved, and
mainnet waits on the protocol's security sign-off. Issued assets are shown
but the stealth rail moves XLM only.
