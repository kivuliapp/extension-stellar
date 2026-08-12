import type { Meta, StoryObj } from "@storybook/react-vite";
import { fakeStellarAddress } from "../services/fixtures";
import { Avatar, TokenIcon } from "./Avatar";

const ADDRS = [
  fakeStellarAddress("avatar-1"),
  fakeStellarAddress("avatar-2"),
  fakeStellarAddress("avatar-3"),
  fakeStellarAddress("avatar-4"),
];

const meta = {
  title: "Primitives/Avatar",
  component: Avatar,
  args: { address: ADDRS[0] },
} satisfies Meta<typeof Avatar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Sizes: StoryObj = {
  render: () => (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <Avatar address={ADDRS[0]} size={20} />
      <Avatar address={ADDRS[0]} size={32} />
      <Avatar address={ADDRS[0]} size={48} />
    </div>
  ),
};

/** Same address always renders the same gradient — a cheap anti-spoof signal. */
export const Deterministic: StoryObj = {
  render: () => (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {ADDRS.map((a) => (
        <span key={a} style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
          <Avatar address={a} size={32} />
          <Avatar address={a} size={32} />
          <code className="text-mono-caption text-content-muted">{a.slice(0, 12)}…</code>
        </span>
      ))}
    </div>
  ),
};

export const TokenIcons: StoryObj = {
  render: () => (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <TokenIcon symbol="XLM" size={24} />
      <TokenIcon symbol="OPQ" size={32} />
      <TokenIcon symbol="USDC" size={40} />
      <TokenIcon symbol="yxlm" size={48} />
    </div>
  ),
};
