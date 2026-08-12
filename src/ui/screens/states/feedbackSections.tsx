/** Sections: Toasts (SYS-01), Dialog & sheet chrome (SYS-02), Banners (SYS-03). */

import { useState } from "react";
import { Banner, Button, Card, ConfirmDialog, Modal } from "../../components";
import { useSession } from "../../state/provider";
import { Section } from "./shared";

export function ToastsSection() {
  const pushToast = useSession((s) => s.pushToast);
  return (
    <Section
      title="Toasts"
      caption="A toast confirms an outcome without stopping you: one calm line that leaves on its own. Anything that needs a decision gets a dialog or a note instead."
    >
      <Card className="p-3">
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" variant="secondary" onClick={() => pushToast("success", "Sent")}>
            Sent
          </Button>
          <Button size="sm" variant="secondary" onClick={() => pushToast("error", "Couldn’t send")}>
            Couldn’t send
          </Button>
          <Button size="sm" variant="secondary" onClick={() => pushToast("info", "Address copied")}>
            Address copied
          </Button>
          <Button size="sm" variant="secondary" onClick={() => pushToast("info", "Submitting…")}>
            Submitting…
          </Button>
        </div>
      </Card>
    </Section>
  );
}

export function DialogsSection() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <Section
      title="Dialogs & sheets"
      caption="A dialog interrupts only when Kivuli needs an answer before going on. Cancel sits on the left, the action on the right, and Escape always backs out."
    >
      <Card className="p-3">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setDialogOpen(true)}>
            Open dialog
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setSheetOpen(true)}>
            Open sheet
          </Button>
          <Button size="sm" variant="danger" onClick={() => setConfirmOpen(true)}>
            Forget device
          </Button>
        </div>
      </Card>

      <Modal
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Switch network?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => setDialogOpen(false)}>Switch</Button>
          </>
        }
      >
        <p className="text-body text-content-muted m-0">
          Balances, your inbox, and history will show Stellar Mainnet activity only.
        </p>
      </Modal>

      <Modal open={sheetOpen} onClose={() => setSheetOpen(false)} title="Bottom sheet" sheet>
        <p className="text-body text-content-muted m-0">
          The popup-native presentation: slides up from the bottom edge and keeps the screen behind
          it in view. Use it for pickers and short sub-flows inside the 360px frame.
        </p>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => setConfirmOpen(false)}
        title="Forget this device?"
        body="This clears Kivuli from this device. Your money stays with your @handle. Sign in again any time to bring everything back."
        confirmLabel="Forget device"
        destructive
      />
    </Section>
  );
}

export function BannersSection() {
  return (
    <Section
      title="Banners"
      caption="A note stays on screen until the situation changes. Color climbs with urgency, and red is saved for the one moment you should stop."
    >
      <Card className="p-3">
        <div className="flex flex-col gap-2">
          <Banner variant="info" title="Heads up">
            Prices were last updated 6 minutes ago.
          </Banner>
          <Banner variant="warning" title="Check this first">
            This token isn’t on any verified list yet.
          </Banner>
          <Banner variant="danger" title="Don’t continue">
            This site is flagged for stealing wallet funds.
          </Banner>
          <Banner variant="warning" title="Network connection is struggling">
            Switched to a backup RPC. Balances may lag a little.
          </Banner>
        </div>
      </Card>
    </Section>
  );
}
