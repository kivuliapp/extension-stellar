import type { Meta, StoryObj } from "@storybook/react-vite";
import { X } from "lucide-react";
import { IconButton } from "./Button";
import { StepHeader } from "./Stepper";

const meta = {
  title: "Primitives/StepHeader",
  component: StepHeader,
  args: { title: "Connected sites" },
  decorators: [
    (S) => (
      <div style={{ width: 360 }} className="bg-surface border border-border-subtle rounded-lg">
        <S />
      </div>
    ),
  ],
} satisfies Meta<typeof StepHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TitleOnly: Story = {};

export const WithBack: Story = { args: { onBack: () => {} } };

export const WithTrailing: Story = {
  args: {
    title: "Profile",
    onBack: () => {},
    trailing: (
      <IconButton label="Close" size="sm">
        <X size={18} aria-hidden="true" />
      </IconButton>
    ),
  },
};

export const LongTitleTruncates: Story = {
  args: {
    title: "A very long screen title that has to truncate inside the popup frame",
    onBack: () => {},
  },
};
