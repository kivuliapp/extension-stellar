import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "./Badge";
import { SegmentedControl, Tabs } from "./Tabs";

const meta = {
  title: "Primitives/Tabs",
  component: Tabs,
} satisfies Meta<typeof Tabs>;

export default meta;

export const Underline: StoryObj = {
  render: function UnderlineStory() {
    const [active, setActive] = useState("wallets");
    return (
      <div style={{ width: 328 }}>
        <Tabs
          items={[
            { id: "wallets", label: "Wallets" },
            { id: "activity", label: "Activity" },
            {
              id: "inbox",
              label: "Inbox",
              badge: <Badge variant="accent">3</Badge>,
            },
          ]}
          active={active}
          onChange={setActive}
        />
        <p className="text-body-sm text-content-muted" style={{ padding: "12px 4px" }}>
          Active tab: {active}. Arrow keys, Home, and End move focus.
        </p>
      </div>
    );
  },
};

export const Segmented: StoryObj = {
  render: function SegmentedStory() {
    const [tier, setTier] = useState("normal");
    return (
      <div style={{ width: 328 }}>
        <SegmentedControl
          label="Fee tier"
          items={[
            { id: "slow", label: "Slow" },
            { id: "normal", label: "Normal" },
            { id: "fast", label: "Fast" },
          ]}
          active={tier}
          onChange={setTier}
        />
      </div>
    );
  },
};

export const SegmentedWithBadge: StoryObj = {
  render: function SegmentedBadgeStory() {
    const [chain, setChain] = useState("all");
    return (
      <div style={{ width: 328 }}>
        <SegmentedControl
          label="Asset filter"
          items={[
            { id: "all", label: "All" },
            { id: "xlm", label: "XLM", badge: <Badge variant="neutral">2</Badge> },
            { id: "usdc", label: "USDC", badge: <Badge variant="neutral">1</Badge> },
          ]}
          active={chain}
          onChange={setChain}
        />
      </div>
    );
  },
};
