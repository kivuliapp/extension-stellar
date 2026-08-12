import type { Meta, StoryObj } from "@storybook/react-vite";
import { fakeStellarAddress } from "../services/fixtures";
import { Amount } from "./Amount";
import { Avatar, TokenIcon } from "./Avatar";
import { Badge } from "./Badge";
import { Card } from "./Card";
import { ListRow } from "./ListRow";

const ADDR = fakeStellarAddress("listrow-1");

const meta = {
  title: "Primitives/ListRow",
  component: ListRow,
  args: {
    title: "StellarX",
    subtitle: "app.stellarx.com · persistent",
    leading: <Avatar address={ADDR} size={32} />,
  },
  decorators: [(S) => <div style={{ width: 328 }}><S /></div>],
} satisfies Meta<typeof ListRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Static: Story = {};
export const Pressable: Story = { args: { onPress: () => {} } };
export const Selected: Story = { args: { onPress: () => {}, selected: true } };
export const Disabled: Story = { args: { onPress: () => {}, disabled: true } };

export const WithTrailingAmount: Story = {
  args: {
    onPress: () => {},
    trailing: <Amount raw="1284000000" decimals={7} symbol="XLM" fiatValue={41.2} />,
  },
};

export const WithBadgeTrailing: Story = {
  args: {
    title: "Soroswap",
    subtitle: "app.soroswap.finance",
    trailing: <Badge variant="flare">Ephemeral</Badge>,
  },
};

export const TokenRow: Story = {
  args: {
    leading: <TokenIcon symbol="USDC" size={32} />,
    title: "USD Coin",
    subtitle: "USDC",
    trailing: <Amount raw="522500000" decimals={7} symbol="USDC" fiatValue={52.25} />,
    onPress: () => {},
  },
};

export const List: StoryObj = {
  render: () => (
    <Card style={{ width: 328 }} className="p-1">
      <ListRow
        leading={<Avatar address={ADDR} size={32} />}
        title="StellarX"
        subtitle="app.stellarx.com · persistent"
        trailing={<Amount raw="1284000000" decimals={7} symbol="XLM" />}
        onPress={() => {}}
      />
      <ListRow
        leading={<Avatar address={fakeStellarAddress("listrow-2")} size={32} />}
        title="Soroswap"
        subtitle="app.soroswap.finance · ephemeral"
        trailing={<Amount raw="402500000" decimals={7} symbol="XLM" />}
        onPress={() => {}}
        selected
      />
      <ListRow
        leading={<Avatar address={fakeStellarAddress("listrow-3")} size={32} />}
        title="Archived wallet"
        subtitle="blend.capital · archived"
        onPress={() => {}}
        disabled
      />
    </Card>
  ),
};
