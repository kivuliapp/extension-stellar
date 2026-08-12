import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "../../components";
import { UiProvider } from "../../state/provider";
import { USDC_ASSET_ID } from "../../services/fixtures";
import { type MockOptions } from "../../services/mock";
import { AssetDetail } from "./AssetDetail";

/** Props override the route, so stories never touch the hash router. */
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

const meta = {
  title: "Screens/AssetDetail",
  component: AssetDetail,
} satisfies Meta<typeof AssetDetail>;

export default meta;
type Story = StoryObj<typeof meta>;

/** HOME-03 (627:9372): USDC — asset-id row, StellarExpert link, full action set. */
export const USDC: Story = {
  args: { chain: "stellar", assetId: USDC_ASSET_ID },
  decorators: [frame()],
};

/** Native XLM: no asset-id row, gold sparkline, amounts summed across wallets. */
export const XLM: Story = {
  args: { chain: "stellar", assetId: "xlm" },
  decorators: [frame()],
};

/** Stretched latency: hero/sparkline skeletons. */
export const Loading: Story = {
  args: { chain: "stellar", assetId: USDC_ASSET_ID },
  decorators: [frame({ scenario: "slow" })],
};

/** Balance fetch rejects: blocking banner with retry. */
export const ErrorState: Story = {
  name: "Error",
  args: { chain: "stellar", assetId: USDC_ASSET_ID },
  decorators: [frame({ scenario: "error" })],
};

/** Unknown token (bad link or hidden mid-session): quiet not-found state. */
export const NotFound: Story = {
  args: { chain: "stellar", assetId: "nope" },
  decorators: [frame()],
};
