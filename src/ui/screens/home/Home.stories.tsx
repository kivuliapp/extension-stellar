import { useRef } from "react";
import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "../../components";
import { UiProvider } from "../../state/provider";
import { MockWalletService, type MockOptions } from "../../services/mock";
import {
  ServiceError,
  type Account,
  type ActivityItem,
  type AssetBalance,
  type ScannerSnapshot,
  type WalletCapabilities,
  type WalletService,
} from "../../services/types";
import { Home } from "./Home";

/**
 * Screen stories mount their own isolated provider + popup frame. The screen is
 * fully interactive against the mock: open the profile chip, toggle the balance
 * blur, and tap through Send/Receive.
 */
function frame(opts: MockOptions = {}): Decorator {
  return function Frame(Story) {
    return (
      <UiProvider vault="unlocked" {...opts}>
        <div className="w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
          <Story />
          <Toaster />
        </div>
      </UiProvider>
    );
  };
}

/** Same frame, but with an injected service — bridge-behavior stories subclass the mock. */
function serviceFrame(make: () => WalletService): Decorator {
  return function Frame(Story) {
    const ref = useRef<WalletService | null>(null);
    if (!ref.current) ref.current = make();
    return (
      <UiProvider service={ref.current}>
        <div className="w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
          <Story />
          <Toaster />
        </div>
      </UiProvider>
    );
  };
}

/**
 * The offline frame (627:635) needs CACHED balances: this service loads normally,
 * then goes offline and pokes every "changed" listener so the silent refresh
 * fails — the screen must keep the last known balances under the banner.
 */
class OfflineAfterLoadService extends MockWalletService {
  private offline = false;
  private cbs = new Set<() => void>();

  constructor() {
    super();
    setTimeout(() => {
      this.offline = true;
      for (const cb of [...this.cbs]) cb();
    }, 2600);
  }

  override on(event: "changed", cb: () => void): () => void {
    this.cbs.add(cb);
    const off = super.on(event, cb);
    return () => {
      this.cbs.delete(cb);
      off();
    };
  }

  private gate(): void {
    if (this.offline)
      throw new ServiceError("You appear to be offline. Check your connection and retry.", "offline");
  }

  override async getBalances(accountId: string): Promise<AssetBalance[]> {
    this.gate();
    return super.getBalances(accountId);
  }
  override async getActivity(accountId?: string): Promise<ActivityItem[]> {
    this.gate();
    return super.getActivity(accountId);
  }
  override async getInbox(): Promise<ScannerSnapshot> {
    this.gate();
    return super.getInbox();
  }
}

/** The real bridge on a fresh account: listAccounts legitimately returns []. */
class WalletlessService extends MockWalletService {
  constructor() {
    super({ scenario: "empty" });
  }
  override async listAccounts(): Promise<Account[]> {
    await super.listAccounts(); // keep latency + lock checks
    return [];
  }
}

/** walletSend off: the Send circle is honestly disabled and explains itself. */
class SendGatedService extends MockWalletService {
  override async capabilities(): Promise<WalletCapabilities> {
    return { ...(await super.capabilities()), walletSend: false };
  }
}

const meta = {
  title: "Screens/Home",
  component: Home,
} satisfies Meta<typeof Home>;

export default meta;
type Story = StoryObj<typeof meta>;

/** HOME-01 (626:511): identity hero, weekly delta, action circles, Tokens | Activity. */
export const Default: Story = { decorators: [frame()] };

/** Empty frame (627:570): $0.00 hero, "Nothing here yet", Add money. */
export const Empty: Story = { decorators: [frame({ scenario: "empty" })] };

/** Loaded-and-genuinely-walletless (fresh real account): same calm empty frame. */
export const Walletless: Story = {
  name: "Walletless (no accounts)",
  decorators: [serviceFrame(() => new WalletlessService())],
};

/** Loading frame (627:597): hero card + row cards shimmering under a live header. */
export const Loading: Story = { decorators: [frame({ scenario: "slow" })] };

/** Offline frame (627:635): loads, then drops — banner over the cached balances. */
export const OfflineCached: Story = {
  name: "Offline (cached balances)",
  decorators: [serviceFrame(() => new OfflineAfterLoadService())],
};

/** Offline from the very first paint: nothing cached, warning banner with retry. */
export const OfflineFresh: Story = {
  name: "Offline (nothing cached)",
  decorators: [frame({ scenario: "offline" })],
};

/** Every service call rejects: blocking banner with retry, degraded network dot. */
export const ErrorState: Story = {
  name: "Error",
  decorators: [frame({ scenario: "error" })],
};

/** Bridge constraint: dApp-initiated sends only — Send stays visible but explains. */
export const SendGated: Story = {
  name: "Send gated",
  decorators: [serviceFrame(() => new SendGatedService())],
};
