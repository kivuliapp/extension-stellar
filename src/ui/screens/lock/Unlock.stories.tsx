import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { UiProvider } from "../../state/provider";
import type { MockOptions } from "../../services/mock";
import { Unlock } from "./index";

const popup = (options: MockOptions): Decorator =>
  function PopupFrame(Story) {
    return (
      <UiProvider {...options}>
        <div className="w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
          <Story />
        </div>
      </UiProvider>
    );
  };

const meta = {
  title: "Screens/Unlock",
  component: Unlock,
} satisfies Meta<typeof Unlock>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Fully interactive: the mock passcode is `password123`. A wrong passcode is an
 * inline error; from the third miss the service's cooldown hint renders as the
 * "Too many tries" banner (field cleared, Unlock disabled until the wait passes).
 * "Forgot passcode?" opens the locked-out screen.
 */
export const Default: Story = {
  decorators: [popup({ vault: "locked" })],
};

/**
 * LOCK-02: sign in again to unlock — clears the local vault and restarts sign-in.
 * The story stays put after the reset because the route gate lives in the app shell.
 */
export const LockedOut: Story = {
  args: { initialView: "locked-out" },
  decorators: [popup({ vault: "locked" })],
};

/** Every service call rejects — an unlock attempt surfaces the failure inline. */
export const ErrorScenario: Story = {
  decorators: [popup({ vault: "locked", scenario: "error" })],
};

/** Offline: the ServiceError's connectivity message renders under the field. */
export const Offline: Story = {
  decorators: [popup({ vault: "locked", scenario: "offline" })],
};
