import type { Meta, StoryObj } from "@storybook/react-vite";
import { fakeStellarAddress } from "../services/fixtures";
import { AddressText } from "./AddressText";
import { Amount } from "./Amount";
import { Card } from "./Card";
import { KeyValueList } from "./KeyValue";

const meta = {
  title: "Primitives/KeyValueList",
  component: KeyValueList,
  args: {
    items: [
      { label: "Network", value: "Stellar Testnet" },
      { label: "Speed", value: "Normal · ~5s" },
      { label: "Network fee", value: "0.00001 XLM" },
    ],
  },
  decorators: [(S) => <div style={{ width: 328 }}><S /></div>],
} satisfies Meta<typeof KeyValueList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithEmphasisTotal: Story = {
  args: {
    items: [
      { label: "Amount", value: "0.4 XLM" },
      { label: "Network fee", value: "0.00001 XLM" },
      { label: "Total", value: "0.40001 XLM", emphasis: true },
    ],
  },
};

export const RichValues: StoryObj = {
  render: () => (
    <Card style={{ width: 328 }} className="p-3">
      <KeyValueList
        items={[
          { label: "From", value: <AddressText value={fakeStellarAddress("kv-from")} /> },
          { label: "To", value: <AddressText value={fakeStellarAddress("kv-to")} /> },
          { label: "Network fee", value: "0.00001 XLM" },
          {
            label: "Total",
            value: <Amount raw="4000100" decimals={7} symbol="XLM" fiatValue={12.85} />,
            emphasis: true,
          },
        ]}
      />
    </Card>
  ),
};
