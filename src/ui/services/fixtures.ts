/**
 * Deterministic mock data for the UI phase. Addresses/hashes are fabricated but
 * format-valid; timestamps are offsets from module load so relative times read
 * naturally. Nothing here touches a network or real key material.
 */

import type {
  Account,
  ActivityItem,
  AddressBookEntry,
  AssetBalance,
  ChainKey,
  MetaAddressInfo,
  Network,
  NotificationItem,
  PendingApproval,
  Profile,
  ScannedOutput,
} from "./types";

const NOW = Date.now();
const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

export const MOCK_PASSWORD = "password123";

/**
 * The 12 recovery words behind every mock vault (local-vault flow + settings
 * reveal). A published BIP-39 test vector — checksum-valid, so the backup →
 * restore roundtrip works in Storybook, and unmistakably not a real wallet.
 */
export const MOCK_RECOVERY_WORDS = [
  "legal", "winner", "thank", "year", "wave", "sausage",
  "worth", "useful", "legal", "winner", "thank", "yellow",
];

// --- deterministic fake identifiers ------------------------------------------------------
// Not crypto, just stable strings: the same seed always yields the same value,
// so stories and screenshots stay reproducible while every id passes the shape
// checks real code applies (G/C strkeys, 66-byte meta-addresses, 64-hex hashes).

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const HEX = "0123456789abcdef";

function charStream(seed: string, alphabet: string, length: number): string {
  let h = 2166136261 >>> 0;
  let out = "";
  for (let i = 0; i < length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i % seed.length) ^ (i + 1), 16777619) >>> 0;
    out += alphabet[h % alphabet.length];
  }
  return out;
}

/** Format-valid fake Stellar account: "G" + 55 chars of A-Z2-7. */
export function fakeStellarAddress(seed: string): string {
  return `G${charStream(`addr:${seed}`, BASE32, 55)}`;
}

/** Format-valid fake Soroban contract id: "C" + 55 chars of A-Z2-7. */
export function fakeContractId(seed: string): string {
  return `C${charStream(`contract:${seed}`, BASE32, 55)}`;
}

/** Format-valid fake meta-address: 66 bytes hex, both 33-byte halves led by 02/03. */
export function fakeMetaAddress(seed: string): string {
  return `0x02${charStream(`meta1:${seed}`, HEX, 64)}03${charStream(`meta2:${seed}`, HEX, 64)}`;
}

/** Format-valid fake Stellar tx hash: 64 lowercase hex chars, no 0x. */
export function fakeTxHash(seed: string): string {
  return charStream(`tx:${seed}`, HEX, 64);
}

// --- Kivuli account persona: @maya ----------------------------------------------------

export const MOCK_EMAIL = "maya@example.com";

/** The 6-digit email code the mock accepts; anything else fails with calm copy. */
export const MOCK_SIGNIN_CODE = "482019";

export const MOCK_PROFILE: Profile = {
  handle: "maya",
  kivuliName: "maya.kivuli.xyz",
  payLink: "pay.kivuli.xyz/maya",
  metaAddress: fakeMetaAddress("maya"),
};

/** Taken handles → suggested alternatives; every other handle is available. */
export const TAKEN_HANDLES: Record<string, string[]> = {
  jordan: ["jordan7", "jordanO"],
};

/** @handles that resolve to a meta-address (privacy: private). */
export const HANDLE_FIXTURES: Record<string, string> = {
  jordan: fakeMetaAddress("jordan"),
};

/** Pools the mock mints one-time receive addresses from (then falls back to random). */
export const ONE_TIME_ADDRESSES: Record<ChainKey, string[]> = {
  stellar: [
    fakeStellarAddress("receive-0"),
    fakeStellarAddress("receive-1"),
    fakeStellarAddress("receive-2"),
  ],
};

export const NOTIFICATIONS: NotificationItem[] = [
  {
    id: "ntf-payment",
    type: "payment",
    title: "You got paid",
    body: "@jordan sent you $240.00",
    amountFiat: 240,
    timestamp: NOW - 2 * HOUR,
    read: false,
  },
  {
    id: "ntf-security",
    type: "security",
    title: "New sign-in",
    body: "Your account was signed in on a new device. If this was you, there's nothing to do.",
    timestamp: NOW - 1 * DAY,
    read: false,
  },
  {
    id: "ntf-product",
    type: "product",
    title: "Pay links are here",
    body: "Share pay.kivuli.xyz/maya anywhere: anyone can pay it without installing a thing.",
    timestamp: NOW - 4 * DAY,
    read: true,
  },
];

export const MOCK_META_ADDRESS: MetaAddressInfo = {
  metaAddress: fakeMetaAddress("maya"),
  chains: ["stellar"],
};

export const ACCOUNTS: Account[] = [
  {
    id: "acc-stellarx",
    origin: "https://app.stellarx.com",
    label: "StellarX",
    address: fakeStellarAddress("acc-stellarx"),
    chain: "stellar",
    kind: "dapp-persistent",
    createdAt: NOW - 21 * DAY,
  },
  {
    id: "acc-soroswap",
    origin: "https://app.soroswap.finance",
    label: "Soroswap",
    address: fakeStellarAddress("acc-soroswap"),
    chain: "stellar",
    kind: "dapp-persistent",
    createdAt: NOW - 14 * DAY,
  },
  {
    id: "acc-blend",
    origin: "https://mainnet.blend.capital",
    label: "Blend",
    address: fakeStellarAddress("acc-blend"),
    chain: "stellar",
    kind: "dapp-ephemeral",
    createdAt: NOW - 3 * HOUR,
  },
  {
    id: "acc-main",
    label: "Primary",
    address: fakeStellarAddress("acc-main"),
    chain: "stellar",
    kind: "standalone",
    createdAt: NOW - 30 * DAY,
  },
];

/** Fixture issued assets ("CODE:ISSUER"; issuers are fake but format-valid). */
export const USDC_ISSUER = fakeStellarAddress("issuer-usdc");
export const USDC_ASSET_ID = `USDC:${USDC_ISSUER}`;
export const OPQ_ISSUER = fakeStellarAddress("issuer-opq");
export const OPQ_ASSET_ID = `OPQ:${OPQ_ISSUER}`;

/** Mock fiat quotes (testnet assets have no real market; used behind showTestnetFiat). */
export const FIAT_RATES: Record<string, number> = {
  XLM: 0.4,
  USDC: 1,
  OPQ: 0.85,
};

export const BALANCES: Record<string, AssetBalance[]> = {
  "acc-stellarx": [
    {
      assetId: "xlm",
      symbol: "XLM",
      name: "Stellar Lumens",
      decimals: 7,
      amount: "4125000000",
      fiatValue: 412.5 * 0.4,
      change24hPct: 2.4,
    },
    {
      assetId: USDC_ASSET_ID,
      symbol: "USDC",
      name: "USD Coin (test)",
      decimals: 7,
      amount: "12500000000",
      fiatValue: 1250,
      change24hPct: 0.0,
      address: USDC_ASSET_ID,
    },
    {
      assetId: OPQ_ASSET_ID,
      symbol: "OPQ",
      name: "Kivuli (test)",
      decimals: 7,
      amount: "860000000",
      fiatValue: 86 * 0.85,
      change24hPct: -1.2,
      address: OPQ_ASSET_ID,
    },
  ],
  "acc-soroswap": [
    {
      assetId: "xlm",
      symbol: "XLM",
      name: "Stellar Lumens",
      decimals: 7,
      amount: "880000000",
      fiatValue: 88 * 0.4,
      change24hPct: 2.4,
    },
  ],
  "acc-blend": [
    {
      assetId: "xlm",
      symbol: "XLM",
      name: "Stellar Lumens",
      decimals: 7,
      amount: "120000000",
      fiatValue: 12 * 0.4,
      change24hPct: 2.4,
    },
  ],
  "acc-main": [
    {
      assetId: "xlm",
      symbol: "XLM",
      name: "Stellar Lumens",
      decimals: 7,
      amount: "12580000000",
      fiatValue: 1258 * 0.4,
      change24hPct: 2.4,
    },
  ],
};

export const ACTIVITY: ActivityItem[] = [
  {
    id: "act-01",
    kind: "swap",
    status: "pending",
    chain: "stellar",
    txHash: fakeTxHash("act-01"),
    origin: "https://app.stellarx.com",
    accountId: "acc-stellarx",
    amount: "1500000000",
    decimals: 7,
    assetSymbol: "XLM",
    fiatValue: 150 * 0.4,
    timestamp: NOW - 2 * MIN,
  },
  // Auto-shield: no counterparty, no origin — the row reads "Moved to your private balance".
  {
    id: "act-shield",
    kind: "shield",
    status: "confirmed",
    chain: "stellar",
    txHash: fakeTxHash("act-shield"),
    accountId: "acc-main",
    amount: "1800000000",
    decimals: 7,
    assetSymbol: "XLM",
    fiatValue: 180 * 0.4,
    timestamp: NOW - 55 * MIN,
  },
  {
    id: "act-02",
    kind: "receive",
    status: "confirmed",
    chain: "stellar",
    txHash: fakeTxHash("act-02"),
    counterparty: "Private payment",
    accountId: "acc-stellarx",
    amount: "2500000000",
    decimals: 7,
    assetSymbol: "XLM",
    fiatValue: 250 * 0.4,
    timestamp: NOW - 3 * HOUR,
  },
  {
    id: "act-03",
    kind: "approve",
    status: "confirmed",
    chain: "stellar",
    txHash: fakeTxHash("act-03"),
    counterparty: fakeContractId("stellarx-router"),
    origin: "https://app.stellarx.com",
    accountId: "acc-stellarx",
    assetSymbol: "USDC",
    timestamp: NOW - 3 * HOUR - 4 * MIN,
  },
  {
    id: "act-04",
    kind: "sweep",
    status: "confirmed",
    chain: "stellar",
    txHash: fakeTxHash("act-04"),
    counterparty: "From your inbox",
    accountId: "acc-soroswap",
    amount: "880000000",
    decimals: 7,
    assetSymbol: "XLM",
    fiatValue: 88 * 0.4,
    timestamp: NOW - 1 * DAY,
  },
  {
    id: "act-05",
    kind: "send",
    status: "failed",
    chain: "stellar",
    txHash: fakeTxHash("act-05"),
    counterparty: fakeStellarAddress("bob"),
    accountId: "acc-main",
    amount: "5000000000",
    decimals: 7,
    assetSymbol: "XLM",
    fiatValue: 500 * 0.4,
    timestamp: NOW - 2 * DAY,
  },
  {
    id: "act-06",
    kind: "send",
    status: "confirmed",
    chain: "stellar",
    txHash: fakeTxHash("act-06"),
    counterparty: fakeStellarAddress("merchant"),
    accountId: "acc-stellarx",
    amount: "1200000000",
    decimals: 7,
    assetSymbol: "USDC",
    fiatValue: 120,
    timestamp: NOW - 3 * DAY,
  },
  {
    id: "act-07",
    kind: "contract",
    status: "confirmed",
    chain: "stellar",
    txHash: fakeTxHash("act-07"),
    origin: "https://mainnet.blend.capital",
    accountId: "acc-blend",
    timestamp: NOW - 3 * DAY - 5 * HOUR,
  },
  {
    id: "act-08",
    kind: "receive",
    status: "confirmed",
    chain: "stellar",
    txHash: fakeTxHash("act-08"),
    counterparty: "Private payment",
    accountId: "acc-main",
    amount: "28400000000",
    decimals: 7,
    assetSymbol: "XLM",
    fiatValue: 2840 * 0.4,
    timestamp: NOW - 5 * DAY,
  },
  {
    id: "act-09",
    kind: "send",
    status: "confirmed",
    chain: "stellar",
    // Stealth send whose transfer confirmed but whose announcement is stuck —
    // exercises the "Delivering" badge and the detail sheet's retry notice.
    announcePending: true,
    txHash: fakeTxHash("act-09"),
    counterparty: "@jordan",
    accountId: "acc-main",
    amount: "1200000000",
    decimals: 7,
    assetSymbol: "XLM",
    fiatValue: 120 * 0.4,
    timestamp: NOW - 8 * DAY,
  },
  {
    id: "act-10",
    kind: "sweep",
    status: "confirmed",
    chain: "stellar",
    txHash: fakeTxHash("act-10"),
    counterparty: "From your inbox",
    accountId: "acc-main",
    amount: "23400000000",
    decimals: 7,
    assetSymbol: "XLM",
    fiatValue: 2340 * 0.4,
    timestamp: NOW - 9 * DAY,
  },
  {
    id: "act-11",
    kind: "approve",
    status: "confirmed",
    chain: "stellar",
    txHash: fakeTxHash("act-11"),
    counterparty: fakeContractId("soroswap-router"),
    origin: "https://app.soroswap.finance",
    accountId: "acc-soroswap",
    assetSymbol: "OPQ",
    timestamp: NOW - 12 * DAY,
  },
  {
    id: "act-12",
    kind: "receive",
    status: "confirmed",
    chain: "stellar",
    txHash: fakeTxHash("act-12"),
    counterparty: "Private payment",
    accountId: "acc-main",
    amount: "10000000000",
    decimals: 7,
    assetSymbol: "XLM",
    fiatValue: 1000 * 0.4,
    timestamp: NOW - 21 * DAY,
  },
];

const NOTE_ADDR_1 = fakeStellarAddress("note-1");
const NOTE_ADDR_2 = fakeStellarAddress("note-2");
const NOTE_ADDR_3 = fakeStellarAddress("note-3");

export const INBOX: ScannedOutput[] = [
  {
    id: `stellar:${NOTE_ADDR_1}`,
    chain: "stellar",
    source: "native",
    stealthAddress: NOTE_ADDR_1,
    txHash: fakeTxHash("note-1"),
    balance: "2500000000",
    discoveredAt: NOW - 40 * MIN,
  },
  // Asset money on a note whose XLM can't pay its own sweep: the token-only state.
  {
    id: `stellar:${NOTE_ADDR_2}`,
    chain: "stellar",
    source: "native",
    stealthAddress: NOTE_ADDR_2,
    txHash: fakeTxHash("note-2"),
    balance: "9000000",
    tokenBalances: {
      [USDC_ASSET_ID]: { symbol: "USDC", decimals: 7, raw: "500000000" },
    },
    discoveredAt: NOW - 6 * HOUR,
  },
  {
    id: `stellar:${NOTE_ADDR_3}`,
    chain: "stellar",
    source: "native",
    stealthAddress: NOTE_ADDR_3,
    txHash: fakeTxHash("note-3"),
    balance: "880000000",
    sweptTo: fakeStellarAddress("acc-soroswap"),
    discoveredAt: NOW - 1 * DAY - 2 * HOUR,
  },
];

export const NETWORKS: Network[] = [
  {
    id: "testnet",
    name: "Stellar Testnet",
    chain: "stellar",
    chainRef: "Test SDF Network ; September 2015",
    rpcUrl: "https://soroban-testnet.stellar.org",
    currencySymbol: "XLM",
    explorerUrl: "https://stellar.expert/explorer/testnet",
    kind: "builtin",
    testnet: true,
  },
];

export const CONTACTS: AddressBookEntry[] = [
  {
    id: "ct-alice",
    label: "Alice",
    address: fakeStellarAddress("alice"),
    chain: "stellar",
    memo: "@jordan",
  },
  {
    id: "ct-bob",
    label: "Bob (work)",
    address: fakeStellarAddress("bob"),
    chain: "stellar",
  },
  {
    id: "ct-carol",
    label: "Carol",
    address: fakeStellarAddress("carol"),
    chain: "stellar",
    memo: "testnet only",
  },
];

/**
 * Approval prompts for stories and the showcase. The live mock queue starts empty;
 * MockWalletService.debugEnqueueApproval() clones from here.
 */
export const APPROVAL_FIXTURES: Record<string, PendingApproval> = {
  connect: {
    id: "apr-connect",
    origin: "https://app.stellarx.com",
    createdAt: NOW,
    // Stands in for the per-origin address the real background derives before
    // prompting — the screen renders this verbatim, so it must look like one.
    request: {
      type: "connect",
      address: fakeStellarAddress("connect-stellarx"),
      networkName: "Stellar Testnet",
    },
  },
  "connect-suspicious": {
    id: "apr-connect-sus",
    origin: "https://xn--pple-43d.com",
    createdAt: NOW,
    request: {
      type: "connect",
      address: fakeStellarAddress("connect-sus"),
      networkName: "Stellar Testnet",
    },
  },
  sign: {
    id: "apr-sign",
    origin: "https://app.soroswap.finance",
    createdAt: NOW,
    request: {
      type: "sign_message",
      message: "V2VsY29tZSB0byBTb3Jvc3dhcCEgTm9uY2U6IDQ4MjAxOQ==",
      decoded:
        "Welcome to Soroswap!\n\nClick to sign in and accept the Terms of Service.\n\nNonce: 482019",
    },
  },
  "auth-entry": {
    id: "apr-auth",
    origin: "https://app.soroswap.finance",
    createdAt: NOW,
    request: {
      type: "sign_auth_entry",
      entryXdr: "AAAAAQAAAAAAAAAAc29yb3N3YXAtYXV0aC1lbnRyeS1maXh0dXJl",
      summary: {
        contractId: fakeContractId("soroswap-router"),
        functionName: "swap",
        invocationCount: 3,
      },
    },
  },
  "auth-entry-undecodable": {
    id: "apr-auth-raw",
    origin: "https://app.soroswap.finance",
    createdAt: NOW,
    request: {
      type: "sign_auth_entry",
      entryXdr: "AAAAB3Jhdy1ieXRlcy10aGF0LWRvbid0LXBhcnNl",
      summary: { invocationCount: 0, undecodable: true },
    },
  },
  /** Clean decoded transaction: two payment rows, memo, fee. */
  transaction: {
    id: "apr-tx",
    origin: "https://app.stellarx.com",
    createdAt: NOW,
    request: {
      type: "sign_transaction",
      xdr: "AAAAAgAAAABmb2ItZml4dHVyZS10eC14ZHItcGF5bWVudA==",
      insight: {
        operations: [
          {
            kind: "payment",
            label: `Send 25 XLM to ${fakeStellarAddress("merchant").slice(0, 4)}…${fakeStellarAddress("merchant").slice(-4)}`,
            destination: fakeStellarAddress("merchant"),
            assetCode: "XLM",
            amount: "250000000",
          },
          {
            kind: "payment",
            label: `Send 120 USDC to ${fakeStellarAddress("merchant").slice(0, 4)}…${fakeStellarAddress("merchant").slice(-4)}`,
            destination: fakeStellarAddress("merchant"),
            assetCode: "USDC",
            assetIssuer: USDC_ISSUER,
            amount: "1200000000",
          },
        ],
        fee: "200",
        memo: "order 8241",
        sourceAccount: fakeStellarAddress("acc-stellarx"),
        balance: "4125000000",
        required: "250000200",
        undecodable: false,
      },
    },
  },
  /** An operation that can drain the account outright — the hard red warning. */
  "transaction-dangerous": {
    id: "apr-tx-danger",
    origin: "https://app.stellarx.com",
    createdAt: NOW,
    request: {
      type: "sign_transaction",
      xdr: "AAAAAgAAAABmaXh0dXJlLXR4LXhkci1tZXJnZQ==",
      insight: {
        operations: [
          {
            kind: "accountMerge",
            label: `Merge this ENTIRE account into ${fakeStellarAddress("attacker").slice(0, 4)}…${fakeStellarAddress("attacker").slice(-4)}`,
            destination: fakeStellarAddress("attacker"),
            dangerous: true,
          },
        ],
        fee: "100",
        sourceAccount: fakeStellarAddress("acc-stellarx"),
        undecodable: false,
      },
    },
  },
  /** The XDR didn't parse — "cannot decode, sign at your own risk". */
  "transaction-undecodable": {
    id: "apr-tx-raw",
    origin: "https://mainnet.blend.capital",
    createdAt: NOW,
    request: {
      type: "sign_transaction",
      xdr: "3q2+7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
      insight: {
        operations: [],
        fee: "0",
        sourceAccount: "",
        undecodable: true,
      },
    },
  },
  /** The signing account can't cover fee + outgoing XLM — approval is gated. */
  "transaction-insufficient": {
    id: "apr-tx-poor",
    origin: "https://app.stellarx.com",
    createdAt: NOW,
    request: {
      type: "sign_transaction",
      xdr: "AAAAAgAAAABmaXh0dXJlLXR4LXhkci1wb29y",
      insight: {
        operations: [
          {
            kind: "payment",
            label: `Send 5,000 XLM to ${fakeStellarAddress("merchant").slice(0, 4)}…${fakeStellarAddress("merchant").slice(-4)}`,
            destination: fakeStellarAddress("merchant"),
            assetCode: "XLM",
            amount: "50000000000",
          },
        ],
        fee: "100",
        sourceAccount: fakeStellarAddress("acc-stellarx"),
        balance: "4125000000",
        required: "50000000100",
        insufficientFunds: true,
        undecodable: false,
      },
    },
  },
  /** The tx source is NOT the account this site connected as — identity banner. */
  "transaction-mismatch": {
    id: "apr-tx-mismatch",
    origin: "https://app.stellarx.com",
    createdAt: NOW,
    request: {
      type: "sign_transaction",
      xdr: "AAAAAgAAAABmaXh0dXJlLXR4LXhkci1taXNtYXRjaA==",
      insight: {
        operations: [
          {
            kind: "payment",
            label: `Send 10 XLM to ${fakeStellarAddress("merchant").slice(0, 4)}…${fakeStellarAddress("merchant").slice(-4)}`,
            destination: fakeStellarAddress("merchant"),
            assetCode: "XLM",
            amount: "100000000",
          },
        ],
        fee: "100",
        // acc-main's address, but the request comes from app.stellarx.com.
        sourceAccount: fakeStellarAddress("acc-main"),
        sourceMismatch: true,
        undecodable: false,
      },
    },
  },
};
