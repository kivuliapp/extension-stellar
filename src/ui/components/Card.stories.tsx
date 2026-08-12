import type { Meta, StoryObj } from "@storybook/react-vite";
import { Card, Divider, SectionLabel } from "./Card";
import { ListRow } from "./ListRow";
import { TokenIcon } from "./Avatar";
import { Amount } from "./Amount";

const meta = {
  title: "Primitives/Card",
  component: Card,
} satisfies Meta<typeof Card>;

export default meta;

export const Default: StoryObj = {
  render: () => (
    <Card style={{ width: 328 }} className="p-4">
      <p className="text-body text-content m-0">Elevation-1 container: the workhorse surface.</p>
    </Card>
  ),
};

export const Interactive: StoryObj = {
  render: () => (
    <Card interactive style={{ width: 328 }} className="p-4">
      <p className="text-body text-content m-0">Hover me: interactive cards get a hover wash.</p>
    </Card>
  ),
};

export const Composition: StoryObj = {
  render: () => (
    <div style={{ width: 328 }}>
      <SectionLabel>Assets</SectionLabel>
      <Card className="p-1">
        <ListRow
          leading={<TokenIcon symbol="XLM" size={32} />}
          title="Stellar Lumens"
          trailing={<Amount raw="1284000000" decimals={7} symbol="XLM" fiatValue={41.2} />}
        />
        <Divider className="mx-3" />
        <ListRow
          leading={<TokenIcon symbol="USDC" size={32} />}
          title="USD Coin"
          trailing={<Amount raw="522500000" decimals={7} symbol="USDC" fiatValue={52.25} />}
        />
      </Card>
    </div>
  ),
};
