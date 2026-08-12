import type { Meta, StoryObj } from "@storybook/react-vite";
import { Spinner } from "./Spinner";

const meta = {
  title: "Primitives/Spinner",
  component: Spinner,
} satisfies Meta<typeof Spinner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Sizes: StoryObj = {
  render: () => (
    <div style={{ display: "flex", alignItems: "center", gap: 16 }} className="text-content-muted">
      <Spinner size={14} />
      <Spinner size={20} />
      <Spinner size={28} />
    </div>
  ),
};

/** Inherits currentColor — tint via a text token, never a raw palette value. */
export const Accent: Story = {
  args: { size: 24, className: "text-accent" },
};
