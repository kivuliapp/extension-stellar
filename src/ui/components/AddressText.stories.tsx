import type { Meta, StoryObj } from "@storybook/react-vite";
import { fakeContractId, fakeMetaAddress, fakeStellarAddress } from "../services/fixtures";
import { AddressText } from "./AddressText";

const STELLAR = fakeStellarAddress("address-text");
const CONTRACT = fakeContractId("address-text");
const META = fakeMetaAddress("address-text");

const meta = {
  title: "Primitives/AddressText",
  component: AddressText,
  args: { value: STELLAR },
} satisfies Meta<typeof AddressText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Copyable: Story = {};
export const NonCopyable: Story = { args: { copyable: false } };
export const Contract: Story = { args: { value: CONTRACT } };

export const MetaAddress: Story = {
  args: { value: META, head: 10, tail: 6 },
};

export const LongerSlices: Story = {
  args: { value: STELLAR, head: 10, tail: 8 },
};

export const ShortValueUntruncated: Story = {
  args: { value: "@opqtest" },
};
