import type { Meta, StoryObj } from "@storybook/react-vite";
import { Amount } from "./Amount";

const meta = {
  title: "Primitives/Amount",
  component: Amount,
  args: { raw: "1284000000", decimals: 7, symbol: "XLM", align: "left" },
} satisfies Meta<typeof Amount>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Medium: Story = {};
export const Large: Story = { args: { size: "lg" } };
export const WithFiat: Story = { args: { fiatValue: 41.2 } };
export const LargeWithFiat: Story = { args: { size: "lg", fiatValue: 41.2 } };
export const Incoming: Story = { args: { signed: "+", fiatValue: 41.2 } };
export const Outgoing: Story = { args: { signed: "-", fiatValue: 41.2 } };
export const Hidden: Story = { args: { hidden: true, fiatValue: 41.2 } };
export const HiddenLarge: Story = { args: { hidden: true, size: "lg", fiatValue: 41.2 } };

export const Stroops: Story = {
  args: { raw: "2500000000", decimals: 7, symbol: "XLM", fiatValue: 0.0 },
};

export const DustAmount: Story = {
  args: { raw: "420", decimals: 7, symbol: "XLM" },
};

export const RightAligned: StoryObj = {
  render: () => (
    <div style={{ width: 200, display: "flex", flexDirection: "column", gap: 8 }}>
      <Amount raw="1284000000" decimals={7} symbol="XLM" fiatValue={41.2} />
      <Amount raw="522500000" decimals={7} symbol="USDC" fiatValue={52.25} signed="+" />
      <Amount raw="402500000" decimals={7} symbol="XLM" signed="-" />
    </div>
  ),
};
