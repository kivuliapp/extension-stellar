import type { Meta, StoryObj } from "@storybook/react-vite";
import { KivuliBrand, KivuliMark } from "./Logo";

const meta = {
  title: "Primitives/Logo",
  component: KivuliMark,
} satisfies Meta<typeof KivuliMark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Mark: Story = {};

export const MarkSizes: StoryObj = {
  render: () => (
    <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
      <KivuliMark size={20} />
      <KivuliMark size={26} />
      <KivuliMark size={40} />
      <KivuliMark size={64} />
    </div>
  ),
};

export const Brand: StoryObj = {
  render: () => <KivuliBrand />,
};

export const BrandLarge: StoryObj = {
  render: () => <KivuliBrand size={40} />,
};
