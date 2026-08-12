import React, { createContext, useCallback, useContext, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cx } from "../lib/cx";
import { Button, IconButton } from "./Button";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Portal target for overlays. The app shell's Frame (and story decorators that
 * want contained sheets) registers its `relative overflow-hidden` element here so
 * scrim + sheet resolve to the popup frame, not the page. Falls back to body.
 */
export const OverlayRootContext = createContext<HTMLElement | null>(null);

function useDialogBehavior(open: boolean, onClose: () => void, dismissable: boolean) {
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    restoreRef.current = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const first = panel?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel)?.focus();
    return () => restoreRef.current?.focus?.();
  }, [open]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (dismissable) onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [onClose, dismissable],
  );

  return { panelRef, onKeyDown };
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** Bottom sheet instead of centered dialog — the popup-native presentation. */
  sheet?: boolean;
  /** Suppress the scrim-click dismiss for must-decide dialogs. */
  dismissable?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  sheet = false,
  dismissable = true,
  children,
  footer,
}: ModalProps) {
  const { panelRef, onKeyDown } = useDialogBehavior(open, onClose, dismissable);
  const overlayRoot = useContext(OverlayRootContext);
  if (!open) return null;

  return createPortal(
    <div
      className={cx(
        // Contained (a Frame registered itself as overlay root): absolute, so
        // scrim + sheet stay inside that frame. Portaled to document.body
        // (no root registered): fixed, so a shell that forgot its height chain
        // can never re-introduce the mid-viewport sheet anchor.
        overlayRoot ? "absolute" : "fixed",
        "inset-0 z-50 flex bg-scrim animate-fade-in",
        sheet ? "items-end" : "items-center justify-center p-4",
      )}
      onMouseDown={(e) => {
        if (dismissable && e.target === e.currentTarget) onClose();
      }}
      onKeyDown={onKeyDown}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cx(
          "bg-surface-overlay border border-border shadow-3 flex flex-col max-h-full min-h-0 outline-none",
          sheet
            ? "w-full rounded-t-xl animate-slide-up"
            : "w-full max-w-80 rounded-xl animate-scale-in",
        )}
      >
        {(title || dismissable) && (
          <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2 shrink-0">
            <h2 className="text-heading text-content m-0">{title}</h2>
            {dismissable && (
              <IconButton label="Close" size="sm" onClick={onClose} className="-mr-1.5">
                <X size={18} aria-hidden="true" />
              </IconButton>
            )}
          </div>
        )}
        <div className="px-4 pb-4 overflow-y-auto min-h-0">{children}</div>
        {footer && (
          <div className="px-4 pb-4 pt-3 flex gap-2 shrink-0 border-t border-border-subtle [&>*]:flex-1">
            {footer}
          </div>
        )}
      </div>
    </div>,
    overlayRoot ?? document.body,
  );
}

/** Confirmation dialog for destructive or irreversible actions. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  body,
  confirmLabel = "Confirm",
  destructive = false,
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  body: React.ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  loading?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      dismissable={!loading}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant={destructive ? "danger-solid" : "primary"}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-body text-content-muted">{body}</div>
    </Modal>
  );
}
