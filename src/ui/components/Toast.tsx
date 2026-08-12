import React from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle, X } from "lucide-react";
import { cx } from "../lib/cx";
import { useSession, type ToastItem, type ToastKind } from "../state/provider";

const ICON: Record<ToastKind, React.ReactNode> = {
  success: <CheckCircle2 size={18} aria-hidden="true" className="text-success" />,
  error: <XCircle size={18} aria-hidden="true" className="text-danger" />,
  warning: <AlertTriangle size={18} aria-hidden="true" className="text-warning" />,
  info: <Info size={18} aria-hidden="true" className="text-info" />,
};

function Toast({ toast, onDismiss }: { toast: ToastItem; onDismiss: () => void }) {
  return (
    <div
      // Errors escalate to assertive; everything else is announced by the
      // outlet's polite live region (role on an inserted node is unreliable).
      role={toast.kind === "error" ? "alert" : undefined}
      className={cx(
        "flex items-start gap-2.5 rounded-lg border border-border bg-surface-overlay shadow-2",
        "px-3 py-2.5 animate-toast-in pointer-events-auto",
      )}
    >
      <span className="shrink-0 mt-0.5">{ICON[toast.kind]}</span>
      <div className="flex-1 min-w-0">
        <p className="text-body-strong text-content m-0">{toast.title}</p>
        {toast.message && <p className="text-caption text-content-muted m-0 mt-0.5">{toast.message}</p>}
      </div>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={onDismiss}
        className="shrink-0 text-content-faint hover:text-content-muted p-0.5 rounded-xs transition-colors duration-(--motion-fast)"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Mounted once by the shell; renders the session store's toast queue. The outlet
 * itself is the polite live region — it exists before any toast is inserted, so
 * additions are reliably announced (a live role on the inserted toast is not).
 * Error toasts additionally carry role="alert" for assertive announcement.
 */
export function Toaster() {
  const toasts = useSession((s) => s.toasts);
  const dismissToast = useSession((s) => s.dismissToast);
  return (
    <div
      role="log"
      aria-live="polite"
      aria-relevant="additions"
      className="absolute inset-x-3 bottom-3 z-60 flex flex-col gap-2 pointer-events-none"
    >
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} onDismiss={() => dismissToast(t.id)} />
      ))}
    </div>
  );
}
