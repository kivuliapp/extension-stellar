import { useState, type ReactNode } from "react";
import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { OverlayRootContext, Toaster } from "../../components";
import { UiProvider, type UiProviderProps } from "../../state/provider";
import { fakeMetaAddress, fakeStellarAddress, fakeTxHash, USDC_ASSET_ID } from "../../services/fixtures";
import { MockWalletService } from "../../services/mock";
import { ServiceError, type AddressBookEntry, type RecipientResolution } from "../../services/types";
import { Send } from "./Send";

const FRAME =
  "w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface";

/** Popup frame that also hosts overlays (the asset sheet) inside its own bounds. */
function Frame({ children }: { children: ReactNode }) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  return (
    <div ref={setRoot} className={FRAME}>
      <OverlayRootContext.Provider value={root}>
        {children}
        <Toaster />
      </OverlayRootContext.Provider>
    </div>
  );
}

const frame = (opts: Partial<UiProviderProps> = {}): Decorator =>
  function FrameDecorator(Story) {
    return (
      <UiProvider vault="unlocked" {...opts}>
        <Frame>
          <Story />
        </Frame>
      </UiProvider>
    );
  };

const meta = {
  title: "Screens/Send",
  component: Send,
} satisfies Meta<typeof Send>;

export default meta;
type Story = StoryObj<typeof meta>;

// --- shared fixtures -------------------------------------------------------------------

const AMARA_ADDRESS = fakeStellarAddress("amara");

/** Amara as a plain visible G address (SEND-01 public-recipient frame). */
const AMARA: RecipientResolution = {
  input: AMARA_ADDRESS,
  status: "valid",
  kind: "address",
  resolved: AMARA_ADDRESS,
  privacy: "public",
  warnings: [],
};

/** @jordan as a Kivuli-private recipient (meta-address behind the handle). */
const HANDLE: RecipientResolution = {
  input: "@jordan",
  status: "valid",
  kind: "handle",
  resolved: fakeMetaAddress("jordan"),
  privacy: "private",
  displayName: "@jordan",
  warnings: [],
};

/**
 * Fully interactive against the mock. Try: `@jordan` (on Kivuli, end-to-end),
 * a raw G address (visible-side note), a meta-address (with or without `st:`),
 * `GBBD123` (invalid), `@nobody` (unclaimed). A valid recipient opens the
 * asset sheet; then USD-first amount (switch, MAX), quiet review, Send. A USDC
 * amount of `1.1000013` fails at broadcast — the Couldn't-send screen.
 */
export const Default: Story = { decorators: [frame()] };

/** SEND-01 recents exactly as framed: Amara Okafor and Jordan with name · address. */
class FigmaRecentsMock extends MockWalletService {
  override async listContacts(): Promise<AddressBookEntry[]> {
    return [
      {
        id: "ct-amara",
        label: "Amara Okafor",
        address: AMARA_ADDRESS,
        chain: "stellar",
      },
      {
        id: "ct-jordan",
        label: "Jordan",
        address: fakeStellarAddress("jordan"),
        chain: "stellar",
        memo: "@jordan",
      },
    ];
  }
  override async getActivity() {
    return [];
  }
}

export const Recipient: Story = {
  decorators: [frame({ service: new FigmaRecentsMock({ vault: "unlocked" }) })],
};

/** SEND-01 invalid — the error line replaces the helper under the field. */
export const InvalidRecipient: Story = {
  decorators: [frame()],
  args: {
    initial: {
      recipientInput: "GBBD123",
      resolution: {
        input: "GBBD123",
        status: "invalid",
        warnings: [],
        reason: "That’s not a valid address. Check it and try again.",
      },
    },
  },
};

/** SEND-01 public recipient — the visible-on-their-side note, no alarm. */
export const PublicRecipient: Story = {
  decorators: [frame()],
  args: {
    initial: { recipientInput: AMARA_ADDRESS, resolution: AMARA },
  },
};

/** SEND-03 — "Choose what to send". The token picked sets the network. */
export const ChooseAsset: Story = {
  decorators: [frame()],
  args: {
    initial: { recipientInput: "@jordan", resolution: HANDLE, assetOpen: true },
  },
};

/** SEND-04 — USD-first amount with token switch, MAX, and the quiet fee line. */
export const Amount: Story = {
  decorators: [frame()],
  args: {
    initial: {
      stage: "amount",
      recipientInput: "@jordan",
      resolution: HANDLE,
      accountId: "acc-stellarx",
      assetId: USDC_ASSET_ID,
      entry: "120",
      entryMode: "fiat",
    },
  },
};

/** SEND-04 insufficient — "You have $1,250.00 — add $750.00 to send this." */
export const AmountInsufficient: Story = {
  decorators: [frame()],
  args: {
    initial: {
      stage: "amount",
      recipientInput: "@jordan",
      resolution: HANDLE,
      accountId: "acc-stellarx",
      assetId: USDC_ASSET_ID,
      entry: "2000",
      entryMode: "fiat",
    },
  },
};

/** SEND-06 — private recipient, Private end-to-end note, quiet network fee. */
export const Review: Story = {
  decorators: [frame()],
  args: {
    initial: {
      stage: "review",
      recipientInput: "@jordan",
      resolution: HANDLE,
      accountId: "acc-stellarx",
      assetId: USDC_ASSET_ID,
      entry: "240",
      entryMode: "fiat",
    },
  },
};

/** SEND-06 (native) — address card, visible-side note, XLM amount. */
export const ReviewXlm: Story = {
  decorators: [frame()],
  args: {
    initial: {
      stage: "review",
      recipientInput: AMARA_ADDRESS,
      resolution: AMARA,
      accountId: "acc-main",
      assetId: "xlm",
      entry: "95",
      entryMode: "fiat",
    },
  },
};

/** SEND-08 — "Sending…". Close the popup and it finishes in the background. */
export const Sending: Story = {
  decorators: [frame()],
  args: {
    initial: {
      stage: "sending",
      recipientInput: "@jordan",
      resolution: HANDLE,
      accountId: "acc-stellarx",
      assetId: USDC_ASSET_ID,
      entry: "240",
      entryMode: "fiat",
    },
  },
};

/** SEND-09 — "Sent": emblem, amount echo, explorer link, pill Done. */
export const Sent: Story = {
  decorators: [frame()],
  args: {
    initial: {
      stage: "done",
      recipientInput: "@jordan",
      resolution: HANDLE,
      accountId: "acc-stellarx",
      assetId: USDC_ASSET_ID,
      entry: "240",
      entryMode: "fiat",
      outcome: {
        ok: true,
        chain: "stellar",
        txHash: fakeTxHash("story-sent"),
      },
    },
  },
};

/** SEND-10 — "Couldn’t send": safety line, quiet reason, Try again + Get help. */
export const Failed: Story = {
  decorators: [frame()],
  args: {
    initial: {
      stage: "failed",
      recipientInput: "@jordan",
      resolution: HANDLE,
      accountId: "acc-stellarx",
      assetId: USDC_ASSET_ID,
      entry: "240",
      entryMode: "fiat",
      outcome: {
        ok: false,
        message: "Broadcast failed: the network rejected the transaction",
      },
    },
  },
};

/**
 * The honest MV3 offline model: the vault is local, but every network-shaped call
 * fails. Typing a recipient surfaces a retryable offline banner; recents degrade
 * inline; the asset sheet, amount, and review show retryable offline banners.
 */
class OfflineNetworkMock extends MockWalletService {
  private async offlineFail(): Promise<never> {
    await new Promise((resolve) => setTimeout(resolve, 600));
    throw new ServiceError("You appear to be offline. Check your connection and retry.", "offline");
  }
  override resolveRecipient() {
    return this.offlineFail();
  }
  override listContacts() {
    return this.offlineFail();
  }
  override getActivity() {
    return this.offlineFail();
  }
  override getBalances() {
    return this.offlineFail();
  }
  override getSendQuote() {
    return this.offlineFail();
  }
  override submitSend() {
    return this.offlineFail();
  }
}

export const Offline: Story = {
  decorators: [frame({ service: new OfflineNetworkMock({ vault: "unlocked" }) })],
};
