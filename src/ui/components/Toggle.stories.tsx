import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Checkbox, Toggle } from "./Toggle";

const meta = {
  title: "Primitives/Toggle",
  component: Toggle,
} satisfies Meta<typeof Toggle>;

export default meta;

export const Interactive: StoryObj = {
  render: function InteractiveStory() {
    const [on, setOn] = useState(true);
    return (
      <div style={{ width: 328 }}>
        <Toggle
          checked={on}
          onChange={setOn}
          label="Hide balances"
          description="Blur amounts anywhere the screen might be seen."
        />
      </div>
    );
  },
};

export const Off: StoryObj = {
  render: () => (
    <div style={{ width: 328 }}>
      <Toggle checked={false} onChange={() => {}} label="Show fiat estimates" />
    </div>
  ),
};

export const DisabledOn: StoryObj = {
  render: () => (
    <div style={{ width: 328 }}>
      <Toggle
        checked
        disabled
        onChange={() => {}}
        label="Scanning while locked"
        description="The viewing key stays warm so the inbox keeps up; spending always needs unlock."
      />
    </div>
  ),
};

export const DisabledOff: StoryObj = {
  render: () => (
    <div style={{ width: 328 }}>
      <Toggle checked={false} disabled onChange={() => {}} label="Test networks" description="Off until you opt in from developer options." />
    </div>
  ),
};

export const CheckboxInteractive: StoryObj = {
  render: function CheckboxStory() {
    const [checked, setChecked] = useState(false);
    return (
      <div style={{ width: 328 }}>
        <Checkbox
          checked={checked}
          onChange={setChecked}
          label="I agree to the Terms of Use and Privacy Policy."
        />
      </div>
    );
  },
};

export const CheckboxStates: StoryObj = {
  render: () => (
    <div style={{ width: 328, display: "flex", flexDirection: "column", gap: 12 }}>
      <Checkbox checked onChange={() => {}} label="Checked" />
      <Checkbox checked={false} onChange={() => {}} label="Unchecked" />
      <Checkbox checked disabled onChange={() => {}} label="Checked, disabled" />
      <Checkbox checked={false} disabled onChange={() => {}} label="Unchecked, disabled" />
    </div>
  ),
};
