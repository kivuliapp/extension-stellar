import type { Meta, StoryObj } from "@storybook/react-vite";
import { UiProvider, useSession } from "../state/provider";
import { Button } from "./Button";
import { Toaster } from "./Toast";

const meta = {
  title: "Primitives/Toast",
  component: Toaster,
} satisfies Meta<typeof Toaster>;

export default meta;

function Triggers() {
  const pushToast = useSession((s) => s.pushToast);
  return (
    <div className="p-4 flex flex-col gap-2">
      <p className="text-body-sm text-content-muted m-0">
        Toasts render at the popup's bottom edge. The queue keeps the last three; errors stay longer.
      </p>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => pushToast("success", "Payment sent", "0.4 XLM left your StellarX wallet.")}
      >
        Success
      </Button>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => pushToast("error", "Broadcast failed", "The network rejected it. Nothing was spent.")}
      >
        Error
      </Button>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => pushToast("warning", "Scanner behind", "Last scan was 12 minutes ago.")}
      >
        Warning
      </Button>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => pushToast("info", "Sweep queued", "It shows in activity once confirmed.")}
      >
        Info
      </Button>
      <Button size="sm" variant="ghost" onClick={() => pushToast("info", "Title-only toast")}>
        Title only
      </Button>
    </div>
  );
}

/** Toaster positions absolutely, so it mounts inside the relative popup frame. */
export const Playground: StoryObj = {
  render: () => (
    <UiProvider vault="unlocked">
      <div className="w-(--popup-w) h-(--popup-h) rounded-xl overflow-hidden border border-border shadow-3 relative flex flex-col bg-surface">
        <Triggers />
        <Toaster />
      </div>
    </UiProvider>
  ),
};
