import type { Meta, StoryObj } from "@storybook/react-vite";
import { Select } from "./Select";

const NETWORKS = [
  { value: "testnet", label: "Stellar Testnet" },
  { value: "mainnet", label: "Stellar Mainnet" },
];

const meta = {
  title: "Primitives/Select",
  component: Select,
  args: { label: "Network", options: NETWORKS, defaultValue: "testnet" },
  decorators: [(S) => <div style={{ width: 328 }}><S /></div>],
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithHint: Story = {
  args: { hint: "Testnet-only build: the two curated networks are the whole list." },
};

export const NoLabel: Story = { args: { label: undefined } };

export const Disabled: Story = { args: { disabled: true } };

export const DisabledOption: Story = {
  args: {
    label: "Destination wallet",
    options: [
      { value: "stellarx", label: "StellarX · 128.4 XLM" },
      { value: "soroswap", label: "Soroswap · 40.25 XLM" },
      { value: "archived", label: "Archived wallet", disabled: true },
    ],
    defaultValue: "stellarx",
  },
};
