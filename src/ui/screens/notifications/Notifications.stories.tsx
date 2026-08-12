import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "../../components";
import { UiProvider } from "../../state/provider";
import { type MockOptions } from "../../services/mock";
import { Notifications } from "./Notifications";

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
  title: "Screens/Notifications",
  component: Notifications,
} satisfies Meta<typeof Notifications>;

export default meta;
type Story = StoryObj<typeof meta>;

/** HOME-04 (627:9344): TODAY / EARLIER groups; viewing marks everything read. */
export const Default: Story = { decorators: [frame()] };

/** No notifications yet: quiet empty state carrying the footer promise. */
export const Empty: Story = { decorators: [frame({ scenario: "empty" })] };

/** Stretched latency: skeleton rows. */
export const Loading: Story = { decorators: [frame({ scenario: "slow" })] };

/** getNotifications rejects: banner with retry. */
export const ErrorState: Story = {
  name: "Error",
  decorators: [frame({ scenario: "error" })],
};
