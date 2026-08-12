import type { Meta, StoryObj } from "@storybook/react-vite";
import { fakeMetaAddress } from "../services/fixtures";
import { QRCard } from "./QRCode";

const META = fakeMetaAddress("qr-story");

const meta = {
  title: "Primitives/QRCard",
  component: QRCard,
  args: { value: META, label: "Kivuli meta-address QR code" },
} satisfies Meta<typeof QRCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Always dark-on-light regardless of theme — scanners need the contrast. */
export const MetaAddress: Story = {};

export const Small: Story = { args: { size: 140 } };

export const ShortValue: Story = {
  args: { value: "https://kivuli.xyz", size: 160, label: "Link QR code" },
};
