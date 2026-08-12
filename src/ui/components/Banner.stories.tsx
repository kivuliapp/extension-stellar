import type { Meta, StoryObj } from "@storybook/react-vite";
import { Banner, type BannerVariant } from "./Banner";
import { Button } from "./Button";

const meta = {
  title: "Primitives/Banner",
  component: Banner,
  args: { children: "Balances refresh once the connection returns." },
  decorators: [(S) => <div style={{ width: 328 }}><S /></div>],
} satisfies Meta<typeof Banner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InfoBody: Story = {};
export const SuccessBody: Story = {
  args: { variant: "success", children: "Passcode updated. Use it from your next unlock." },
};
export const WarningBody: Story = {
  args: { variant: "warning", children: "Last scan was 12 minutes ago; the inbox may lag." },
};
export const DangerBody: Story = {
  args: { variant: "danger", children: "This transaction would link two of your wallets on-chain." },
};

export const WithTitle: Story = {
  args: {
    variant: "warning",
    title: "You're offline",
    children: "Showing the last data we had.",
  },
};

export const TitleOnly: Story = {
  args: { variant: "success", title: "Passcode updated", children: undefined },
};

export const WithAction: Story = {
  args: {
    variant: "warning",
    title: "Couldn't load activity",
    children: "The request failed before anything was sent.",
    action: (
      <Button size="sm" variant="secondary">
        Retry
      </Button>
    ),
  },
};

const VARIANTS: BannerVariant[] = ["info", "success", "warning", "danger"];

export const AllVariants: StoryObj = {
  render: () => (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, width: 328 }}>
      {VARIANTS.map((v) => (
        <Banner key={v} variant={v} title={v}>
          Variant body copy for {v}.
        </Banner>
      ))}
    </div>
  ),
};
