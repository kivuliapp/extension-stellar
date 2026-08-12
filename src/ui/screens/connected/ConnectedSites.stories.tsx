import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { UiProvider } from "../../state/provider";
import { ConnectedSites } from "./index";

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
      {children}
    </div>
  );
}

const meta = {
  title: "Screens/ConnectedSites",
  component: ConnectedSites,
} satisfies Meta<typeof ConnectedSites>;

export default meta;
type Story = StoryObj<typeof meta>;

/** DAPP-09 — one row per origin, each site with its own wallet, Revoke inline. */
export const Default: Story = {
  render: () => (
    <UiProvider>
      <Frame>
        <ConnectedSites />
      </Frame>
    </UiProvider>
  ),
};

/** Fresh account — no connected sites yet. */
export const Empty: Story = {
  render: () => (
    <UiProvider scenario="empty">
      <Frame>
        <ConnectedSites />
      </Frame>
    </UiProvider>
  ),
};

/** Stretched latency — skeleton rows while the account list loads. */
export const Loading: Story = {
  render: () => (
    <UiProvider scenario="slow">
      <Frame>
        <ConnectedSites />
      </Frame>
    </UiProvider>
  ),
};
