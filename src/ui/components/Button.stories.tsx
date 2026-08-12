import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowUpRight, Plus } from "lucide-react";
import { Button, IconButton } from "./Button";

const meta = {
  title: "Primitives/Button",
  component: Button,
  args: { children: "Continue" },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = {};
export const Secondary: Story = { args: { variant: "secondary" } };
export const Ghost: Story = { args: { variant: "ghost" } };
export const Soft: Story = { args: { variant: "soft" } };
export const Danger: Story = { args: { variant: "danger", children: "Disconnect" } };
export const DangerSolid: Story = { args: { variant: "danger-solid", children: "Reset wallet" } };
export const Small: Story = { args: { size: "sm" } };
export const Large: Story = { args: { size: "lg" } };
export const Loading: Story = { args: { loading: true } };
export const Disabled: Story = { args: { disabled: true } };
export const FullWidth: Story = {
  args: { full: true },
  decorators: [(S) => <div style={{ width: 320 }}><S /></div>],
};
export const WithIcons: Story = {
  args: { iconLeft: <Plus size={16} />, iconRight: <ArrowUpRight size={16} />, children: "Send" },
};

export const IconOnly: StoryObj = {
  render: () => (
    <IconButton label="Add token">
      <Plus size={18} aria-hidden="true" />
    </IconButton>
  ),
};

export const AllVariants: StoryObj = {
  render: () => (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, width: 280 }}>
      {(["primary", "secondary", "ghost", "soft", "danger", "danger-solid"] as const).map((v) => (
        <div key={v} style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Button variant={v}>Label</Button>
          <Button variant={v} loading>
            Label
          </Button>
          <Button variant={v} disabled>
            Label
          </Button>
        </div>
      ))}
    </div>
  ),
};
