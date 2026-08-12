import { useRef } from "react";
import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "../../components";
import { MockWalletService, type MockOptions } from "../../services/mock";
import { ServiceError, type Network, type WalletService } from "../../services/types";
import { UiProvider } from "../../state/provider";
import { Networks } from "./Networks";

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

/** A future curated list (mainnet + testnet) — exercises the switch confirm UI
 *  that a single-row build never reaches. */
const CURATED: Network[] = [
  {
    id: "mainnet",
    name: "Stellar Mainnet",
    chain: "stellar",
    chainRef: "Public Global Stellar Network ; September 2015",
    rpcUrl: "https://soroban.stellar.org",
    currencySymbol: "XLM",
    explorerUrl: "https://stellar.expert/explorer/public",
    kind: "builtin",
    testnet: false,
  },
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

/** Serves the future curated list with mainnet active — the switching frame. */
class CuratedNetworksMock extends MockWalletService {
  private curatedActive = "mainnet";

  override async listNetworks(): Promise<Network[]> {
    await super.listNetworks(); // keep latency + scenario behavior
    return CURATED.map((n) => ({ ...n }));
  }
  override async getActiveNetworkId(): Promise<string> {
    await super.getActiveNetworkId();
    return this.curatedActive;
  }
  override async setActiveNetwork(id: string): Promise<void> {
    await super.getActiveNetworkId(); // latency only — the mock doesn't know these ids
    if (!CURATED.some((n) => n.id === id)) throw new ServiceError("Network not found.", "not-found");
    this.curatedActive = id;
  }
}

const meta = {
  title: "Screens/Networks",
  component: Networks,
} satisfies Meta<typeof Networks>;

export default meta;
type Story = StoryObj<typeof meta>;

/** NET-01 (629:917): a future two-row list, switching confirm and all. */
export const Curated: Story = {
  decorators: [serviceFrame(() => new CuratedNetworksMock())],
};

/** The bridge today: the single built-in Stellar Testnet row. */
export const TestnetOnly: Story = {
  name: "Testnet only (bridge)",
  decorators: [frame()],
};

/** Stretched latency — skeleton list, then slow per-row switching spinners. */
export const Slow: Story = { decorators: [frame({ scenario: "slow" })] };

/** Every call rejects — the blocking banner with retry. */
export const ErrorState: Story = {
  name: "Error",
  decorators: [frame({ scenario: "error" })],
};
