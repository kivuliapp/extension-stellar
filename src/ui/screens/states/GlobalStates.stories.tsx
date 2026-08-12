import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "../../components";
import { UiProvider } from "../../state/provider";
import { GlobalStates } from "./GlobalStates";

const meta = {
  title: "Screens/GlobalStates",
  component: GlobalStates,
} satisfies Meta<typeof GlobalStates>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The popup frame — every SYS-01…SYS-08 pattern must read inside 360×600 with
 * scroll. Trigger the toast buttons and dialogs to see the live primitives.
 */
export const Popup: Story = {
  decorators: [
    (S) => (
      <UiProvider vault="unlocked">
        <div className="w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
          <S />
          <Toaster />
        </div>
      </UiProvider>
    ),
  ],
};

/** The expanded-tab presentation of the same screen. */
export const Expanded: Story = {
  decorators: [
    (S) => (
      <UiProvider vault="unlocked">
        <div className="w-full max-w-(--expanded-max-w) h-160 rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
          <S />
          <Toaster />
        </div>
      </UiProvider>
    ),
  ],
};
