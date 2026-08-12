import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./Button";
import { ConfirmDialog, Modal } from "./Modal";

const meta = {
  title: "Primitives/Modal",
  component: Modal,
} satisfies Meta<typeof Modal>;

export default meta;

/** Modals portal to document.body; stories drive them with a launcher button. */
export const Dialog: StoryObj = {
  render: function DialogStory() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Open dialog</Button>
        <Modal
          open={open}
          onClose={() => setOpen(false)}
          title="Dialog title"
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => setOpen(false)}>Confirm</Button>
            </>
          }
        >
          <p className="text-body text-content-muted m-0">
            Centered dialog with focus trap, Escape to close, and scrim dismiss.
          </p>
        </Modal>
      </>
    );
  },
};

export const Sheet: StoryObj = {
  render: function SheetStory() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Open sheet</Button>
        <Modal open={open} onClose={() => setOpen(false)} title="Bottom sheet" sheet>
          <p className="text-body text-content-muted m-0">
            Popup-native presentation: slides from the bottom edge.
          </p>
        </Modal>
      </>
    );
  },
};

export const Confirm: StoryObj = {
  render: function ConfirmStory() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button variant="danger" onClick={() => setOpen(true)}>
          Remove network
        </Button>
        <ConfirmDialog
          open={open}
          onClose={() => setOpen(false)}
          onConfirm={() => setOpen(false)}
          title="Remove this network?"
          body="Your accounts are unaffected. You can add the network again at any time."
          confirmLabel="Remove"
          destructive
        />
      </>
    );
  },
};
