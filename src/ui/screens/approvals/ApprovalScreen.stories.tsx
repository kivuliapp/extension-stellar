import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { APPROVAL_FIXTURES } from "../../services/fixtures";
import { MockWalletService } from "../../services/mock";
import { UiProvider } from "../../state/provider";
import { ApprovalScreen } from "./index";

/** Bridge reality today: no ephemeral wallets — the one-time link stays hidden. */
class BridgeCapsMock extends MockWalletService {
  override async capabilities() {
    return {
      ...(await super.capabilities()),
      ephemeralWallets: false,
      networkChoiceOnConnect: false,
    };
  }
}

/** Approval windows are 360×560 (popup shell is 600). */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="w-(--popup-w) h-[560px] rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
      {children}
    </div>
  );
}

const meta = {
  title: "Screens/Approval",
  component: ApprovalScreen,
  args: { id: APPROVAL_FIXTURES.connect.id },
} satisfies Meta<typeof ApprovalScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** DAPP-01 — StellarX already has a wallet: the card shows the real address. */
export const Connect: Story = {
  render: () => (
    <UiProvider approvals={["connect"]}>
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES.connect.id} />
      </Frame>
    </UiProvider>
  ),
};

/** DAPP-01 — first visit: a fresh wallet is provisioned on approve. */
export const ConnectFresh: Story = {
  render: () => (
    <UiProvider approvals={["connect"]} scenario="empty">
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES.connect.id} />
      </Frame>
    </UiProvider>
  ),
};

/** Capability-gated connect (the real bridge today): no one-time wallet link. */
export const ConnectGated: Story = {
  render: () => (
    <UiProvider service={new BridgeCapsMock({ approvals: ["connect"], scenario: "empty" })}>
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES.connect.id} />
      </Frame>
    </UiProvider>
  ),
};

/** DAPP-02 main frame: decoded payments as rows + memo, source, and fee. */
export const Transaction: Story = {
  render: () => (
    <UiProvider approvals={["transaction"]}>
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES.transaction.id} />
      </Frame>
    </UiProvider>
  ),
};

/** An accountMerge in the operation list — the hard red drain warning. */
export const TransactionDangerous: Story = {
  render: () => (
    <UiProvider approvals={["transaction-dangerous"]}>
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES["transaction-dangerous"].id} />
      </Frame>
    </UiProvider>
  ),
};

/** DAPP-02 — the XDR didn't parse: no preview, approve is an "anyway". */
export const TransactionUndecodable: Story = {
  render: () => (
    <UiProvider approvals={["transaction-undecodable"]}>
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES["transaction-undecodable"].id} />
      </Frame>
    </UiProvider>
  ),
};

/** The signing account can't cover fee + outgoing XLM — approval is gated. */
export const TransactionInsufficient: Story = {
  render: () => (
    <UiProvider approvals={["transaction-insufficient"]}>
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES["transaction-insufficient"].id} />
      </Frame>
    </UiProvider>
  ),
};

/** The tx source is NOT the account this site connected as — red identity banner. */
export const TransactionWrongSource: Story = {
  render: () => (
    <UiProvider approvals={["transaction-mismatch"]}>
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES["transaction-mismatch"].id} />
      </Frame>
    </UiProvider>
  ),
};

/** DAPP-03 — sign_message with the domain / action / wallet decode panel. */
export const Sign: Story = {
  render: () => (
    <UiProvider approvals={["sign"]}>
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES.sign.id} />
      </Frame>
    </UiProvider>
  ),
};

/** Soroban authorization entry: contract, function, invocation count. */
export const AuthEntry: Story = {
  render: () => (
    <UiProvider approvals={["auth-entry"]}>
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES["auth-entry"].id} />
      </Frame>
    </UiProvider>
  ),
};

/** The auth entry couldn't be decoded — hard warning, sign is an "anyway". */
export const AuthEntryUndecodable: Story = {
  render: () => (
    <UiProvider approvals={["auth-entry-undecodable"]}>
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES["auth-entry-undecodable"].id} />
      </Frame>
    </UiProvider>
  ),
};

/** DAPP-07 — flagged origin: full-bleed interstitial gates the connect prompt. */
export const Phishing: Story = {
  render: () => (
    <UiProvider approvals={["connect-suspicious"]}>
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES["connect-suspicious"].id} />
      </Frame>
    </UiProvider>
  ),
};

/** DAPP-08 — unknown id: the request is gone, nothing was signed. */
export const RequestClosed: Story = {
  render: () => (
    <UiProvider>
      <Frame>
        <ApprovalScreen id="apr-untracked" />
      </Frame>
    </UiProvider>
  ),
};

/** Stretched latency — the loading skeleton stays visible for a while. */
export const Slow: Story = {
  render: () => (
    <UiProvider approvals={["connect"]} scenario="slow">
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES.connect.id} />
      </Frame>
    </UiProvider>
  ),
};

/** Service failure while loading — inline banner with retry. */
export const LoadError: Story = {
  render: () => (
    <UiProvider approvals={["connect"]} scenario="error">
      <Frame>
        <ApprovalScreen id={APPROVAL_FIXTURES.connect.id} />
      </Frame>
    </UiProvider>
  ),
};
