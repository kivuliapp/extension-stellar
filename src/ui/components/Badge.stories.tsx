import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge, StatusDot, type BadgeVariant } from "./Badge";

const meta = {
  title: "Primitives/Badge",
  component: Badge,
  args: { children: "Persistent" },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Neutral: Story = {};
export const Accent: Story = { args: { variant: "accent" } };
export const Success: Story = { args: { variant: "success", children: "Confirmed" } };
export const Warning: Story = { args: { variant: "warning", children: "Pending" } };
export const Danger: Story = { args: { variant: "danger", children: "Failed" } };
export const Info: Story = { args: { variant: "info", children: "Testnet" } };
export const Flare: Story = { args: { variant: "flare", children: "Ephemeral" } };

const VARIANTS: BadgeVariant[] = ["neutral", "accent", "success", "warning", "danger", "info", "flare"];

export const AllVariants: StoryObj = {
  render: () => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      {VARIANTS.map((v) => (
        <Badge key={v} variant={v}>
          {v}
        </Badge>
      ))}
    </div>
  ),
};

export const StatusDots: StoryObj = {
  render: () => (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {(
        [
          ["success", "Scanner current"],
          ["warning", "Scanner lagging"],
          ["danger", "Scanner stopped"],
          ["neutral", "Scanner idle"],
        ] as const
      ).map(([variant, label]) => (
        <span key={variant} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <StatusDot variant={variant} label={label} />
          <span className="text-body-sm text-content-muted">{label}</span>
        </span>
      ))}
    </div>
  ),
};

export const DotInsideBadge: StoryObj = {
  render: () => (
    <Badge variant="success">
      <StatusDot variant="success" label="Connected" />
      Connected
    </Badge>
  ),
};
