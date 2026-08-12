import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "../../components";
import { UiProvider, type UiProviderProps } from "../../state/provider";
import { Receive } from "./Receive";

const frame = (opts: Partial<UiProviderProps> = {}): Decorator =>
  function Frame(Story) {
    return (
      <UiProvider vault="unlocked" {...opts}>
        <div className="w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
          <Story />
          <Toaster />
        </div>
      </UiProvider>
    );
  };

const meta = {
  title: "Screens/Receive",
  component: Receive,
} satisfies Meta<typeof Receive>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * RCV-01: identity chips (@maya | maya.kivuli.xyz | One-time), pay-link QR,
 * copy icon. No chain toggle, no amount request — identities are chain-agnostic.
 */
export const Default: Story = { decorators: [frame()] };

/** The name identity — same shell, QR encodes maya.kivuli.xyz. */
export const KivuliName: Story = {
  args: { initialKind: "kivuli-name" },
  decorators: [frame()],
};

/**
 * RCV-03: One-time — network notice ("Use this address… on Stellar Testnet"),
 * a fresh concrete address, copy icon, refresh icon (earlier addresses keep
 * working; the mock mints deterministically).
 */
export const OneTime: Story = {
  args: { initialKind: "one-time" },
  decorators: [frame()],
};

/** Stretched latency — chip + QR-shaped skeletons hold the layout. */
export const Slow: Story = { decorators: [frame({ scenario: "slow" })] };

/** Every service call rejects — danger banner with retry. */
export const ErrorScenario: Story = { decorators: [frame({ scenario: "error" })] };

/** Offline — warning-tier banner names connectivity, offers retry. */
export const Offline: Story = { decorators: [frame({ scenario: "offline" })] };
