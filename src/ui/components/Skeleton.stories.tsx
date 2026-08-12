import type { Meta, StoryObj } from "@storybook/react-vite";
import { Skeleton, SkeletonList, SkeletonRow } from "./Skeleton";

const meta = {
  title: "Primitives/Skeleton",
  component: Skeleton,
  args: { className: "h-3.5 w-40" },
} satisfies Meta<typeof Skeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Bar: Story = {};
export const Circle: Story = { args: { circle: true, className: "h-8 w-8" } };
export const Block: Story = { args: { className: "h-20 w-60" } };

export const Shapes: StoryObj = {
  render: () => (
    <div style={{ display: "flex", alignItems: "center", gap: 12, width: 328 }}>
      <Skeleton circle className="h-8 w-8" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
        <Skeleton className="h-3.5 w-2/5" />
        <Skeleton className="h-3 w-4/5" />
      </div>
      <Skeleton className="h-8 w-16" />
    </div>
  ),
};

export const Row: StoryObj = {
  render: () => (
    <div style={{ width: 328 }}>
      <SkeletonRow />
    </div>
  ),
};

export const RowNoAvatar: StoryObj = {
  render: () => (
    <div style={{ width: 328 }}>
      <SkeletonRow withAvatar={false} />
    </div>
  ),
};

export const FullList: StoryObj = {
  render: () => (
    <div style={{ width: 328 }}>
      <SkeletonList rows={4} />
    </div>
  ),
};
