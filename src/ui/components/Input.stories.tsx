import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Search } from "lucide-react";
import { fakeStellarAddress } from "../services/fixtures";
import { Input, PasswordInput, PasswordStrength } from "./Input";

const meta = {
  title: "Primitives/Input",
  component: Input,
  args: { label: "Label", placeholder: "Placeholder" },
  decorators: [(S) => <div style={{ width: 320 }}><S /></div>],
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const WithHint: Story = { args: { hint: "Helper text lives here." } };
export const WithError: Story = {
  args: { error: "That doesn't look right.", defaultValue: "bad value" },
};
export const WithSuccess: Story = {
  args: { success: "Resolved to GBBD…3C21", defaultValue: "@jordan" },
};
export const WithPrefix: Story = {
  args: { prefixNode: <Search size={16} aria-hidden="true" />, placeholder: "Search" },
};
export const Monospace: Story = {
  args: { mono: true, defaultValue: fakeStellarAddress("input-story") },
};
export const Disabled: Story = { args: { disabled: true, defaultValue: "Locked value" } };

export const Password: StoryObj = {
  render: function PasswordStory() {
    const [value, setValue] = useState("hunter2!");
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8, width: 320 }}>
        <PasswordInput
          label="Passcode"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <PasswordStrength password={value} />
      </div>
    );
  },
};
