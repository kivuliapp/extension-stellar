/**
 * Circular primary-action row (HOME-01): Send / Receive. Swap and Buy were
 * removed rather than left as "coming soon" toasts — an action that only ever
 * apologizes is worse than no action.
 *
 * Send stays capability-gated: on a build whose backend only does dApp-initiated
 * sends the action remains visible but explains itself, instead of routing into
 * a flow that cannot finish.
 */

import { type ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { navigate } from "../../app/router";
import { cx } from "../../lib/cx";
import { useSession } from "../../state/provider";

function CircleAction({
  label,
  icon,
  onClick,
  disabled = false,
  ariaLabel,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  /** Kept focusable and pressable — activation explains why via the onClick handler. */
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel ?? label}
      aria-disabled={disabled || undefined}
      className="group flex flex-col items-center gap-2 rounded-lg p-0.5"
    >
      <span
        aria-hidden="true"
        className={cx(
          "inline-flex h-14 w-14 items-center justify-center rounded-full",
          "transition-colors duration-(--motion-fast) ease-standard",
          disabled
            ? "bg-surface-raised text-content-faint"
            : "bg-surface-raised text-content group-hover:bg-surface-overlay group-active:bg-surface-pressed",
        )}
      >
        {icon}
      </span>
      <span
        className={cx(
          "text-caption transition-colors duration-(--motion-fast) ease-standard",
          disabled ? "text-content-faint" : "text-content-muted group-hover:text-content",
        )}
      >
        {label}
      </span>
    </button>
  );
}

export function ActionRow({
  sendEnabled = true,
}: {
  /** capabilities().walletSend — false means sends are dApp-initiated only. */
  sendEnabled?: boolean;
}) {
  const pushToast = useSession((s) => s.pushToast);

  const onSend = () => {
    if (!sendEnabled) {
      pushToast(
        "info",
        "Sends happen inside dApps for now",
        "Spend from a dApp using its connected wallet. Incoming money still lands here.",
      );
      return;
    }
    navigate("/send");
  };

  return (
    <div className="flex items-start justify-center gap-14 px-6 py-4">
      <CircleAction
        label="Send"
        icon={<ArrowUpRight size={20} />}
        onClick={onSend}
        disabled={!sendEnabled}
        ariaLabel={sendEnabled ? undefined : "Send, unavailable. Sends happen inside dApps for now"}
      />
      <CircleAction label="Receive" icon={<ArrowDownLeft size={20} />} onClick={() => navigate("/receive")} />
    </div>
  );
}
