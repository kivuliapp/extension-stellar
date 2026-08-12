import type { Meta, StoryObj } from "@storybook/react-vite";
import { Inbox, Users, Wallet } from "lucide-react";
import { Button } from "./Button";
import { EmptyState } from "./EmptyState";

const meta = {
  title: "Primitives/EmptyState",
  component: EmptyState,
  args: {
    icon: <Inbox size={22} aria-hidden="true" />,
    title: "Inbox is empty",
    body: "Payments sent to your meta-address land here, unlinkable to your other wallets.",
  },
  decorators: [(S) => <div style={{ width: 328 }}><S /></div>],
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithAction: Story = {
  args: {
    action: (
      <Button size="sm" variant="secondary">
        Share meta-address
      </Button>
    ),
  },
};

export const TitleOnly: Story = {
  args: {
    icon: <Users size={22} aria-hidden="true" />,
    title: "No saved contacts",
    body: undefined,
  },
};

export const NoWallets: Story = {
  args: {
    icon: <Wallet size={22} aria-hidden="true" />,
    title: "No dApp wallets yet",
    body: "Connect to a dApp and Kivuli provisions a fresh, unlinkable wallet for it.",
    action: (
      <Button size="sm" variant="secondary">
        How connections work
      </Button>
    ),
  },
};
