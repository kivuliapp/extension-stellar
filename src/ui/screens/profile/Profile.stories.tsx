import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "../../components";
import { UiProvider } from "../../state/provider";
import { type MockOptions } from "../../services/mock";
import { Profile } from "./Profile";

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
  title: "Screens/Profile",
  component: Profile,
} satisfies Meta<typeof Profile>;

export default meta;
type Story = StoryObj<typeof meta>;

/** PROF-01 (628:9512): pay QR, share + manage rows, Sign out. Fully interactive. */
export const Default: Story = { decorators: [frame()] };

/** Stretched latency: QR + identity skeletons. */
export const Loading: Story = { decorators: [frame({ scenario: "slow" })] };

/** getProfile rejects: blocking banner with retry. */
export const ErrorState: Story = {
  name: "Error",
  decorators: [frame({ scenario: "error" })],
};

/** Offline rejections get the warning tone. */
export const Offline: Story = { decorators: [frame({ scenario: "offline" })] };
