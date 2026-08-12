import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "../../components";
import { UiProvider, type UiProviderProps } from "../../state/provider";
import { Activity } from "./Activity";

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
  title: "Screens/Activity",
  component: Activity,
} satisfies Meta<typeof Activity>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * ACT-01: the day-grouped stream across every wallet — money-in fiat in gold,
 * the auto-shield "Moved to your private balance · Automatic" row, pending and
 * failed badges, and the accent filter summary row.
 */
export const Default: Story = { decorators: [frame()] };

/** ACT-01 empty: rings illustration, "No activity yet", Send money. */
export const Empty: Story = { decorators: [frame({ scenario: "empty" })] };

/** ACT-02: the Filter activity sheet with Type / Asset / Status chip groups. */
export const Filters: Story = {
  args: { initialFiltersOpen: true },
  decorators: [frame()],
};

/** ACT-03: transaction detail — hero amount, key-values, explorer link. */
export const Detail: Story = {
  args: { initialDetailId: "act-02" },
  decorators: [frame()],
};

/** Stretched latency — row skeletons under the filter row. */
export const Loading: Story = { decorators: [frame({ scenario: "slow" })] };

/** Every service call rejects — danger banner with retry. */
export const ErrorScenario: Story = {
  name: "Error",
  decorators: [frame({ scenario: "error" })],
};

/** Offline — warning-tier banner names connectivity. */
export const Offline: Story = { decorators: [frame({ scenario: "offline" })] };
