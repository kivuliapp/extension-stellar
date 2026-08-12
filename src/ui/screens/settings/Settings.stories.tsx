import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { UiProvider, type UiProviderProps } from "../../state/provider";
import { MockWalletService } from "../../services/mock";
import { Settings } from "./index";

const popup = (options: Omit<UiProviderProps, "children">): Decorator =>
  function PopupFrame(Story) {
    return (
      <UiProvider {...options}>
        <div className="w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
          <Story />
        </div>
      </UiProvider>
    );
  };

/** Bridge reality today: the background can't change the vault passcode. */
class NoPasscodeChangeMock extends MockWalletService {
  override async capabilities() {
    return { ...(await super.capabilities()), passwordChange: false };
  }
}

const meta = {
  title: "Screens/Settings",
  component: Settings,
} satisfies Meta<typeof Settings>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Fully interactive against the mock: the vault passcode is `password123`
 * (Change passcode verifies against it). Currency, language, theme, and
 * auto-lock open bottom option sheets; Advanced hosts the typed-CLEAR
 * clear-this-device flow; "Lock wallet" pins the root footer.
 */
export const Default: Story = {
  decorators: [popup({ vault: "unlocked" })],
};

/**
 * Slow service: pages backed by settings show the skeleton until they arrive,
 * and every save leaves its control disabled until the write lands.
 */
export const Slow: Story = {
  decorators: [popup({ vault: "unlocked", scenario: "slow" })],
};

/**
 * Capability-gated (the real bridge today): the Change passcode page swaps the
 * form for a quiet note — everything else stays.
 */
export const Gated: Story = {
  decorators: [
    // Constructed per render (not at module scope) so every mount starts fresh.
    function GatedFrame(Story) {
      return (
        <UiProvider service={new NoPasscodeChangeMock({ vault: "unlocked" })}>
          <div className="w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
            <Story />
          </div>
        </UiProvider>
      );
    },
  ],
};
