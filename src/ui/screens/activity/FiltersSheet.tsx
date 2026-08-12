/**
 * ACT-02 — "Filter activity" bottom sheet: Type / Asset / Status chip groups with
 * a single Apply. Selections are drafted locally and only committed on Apply, so
 * dismissing the sheet never half-applies a filter.
 */

import { useEffect, useState, type ReactNode } from "react";
import { Button, Modal, SectionLabel } from "../../components";
import { cx } from "../../lib/cx";
import {
  ASSET_OPTIONS,
  STATUS_OPTIONS,
  TYPE_OPTIONS,
  type ActivityFilters,
} from "./lib";

export function FiltersSheet({
  open,
  value,
  onClose,
  onApply,
}: {
  open: boolean;
  value: ActivityFilters;
  onClose: () => void;
  onApply: (next: ActivityFilters) => void;
}) {
  const [draft, setDraft] = useState<ActivityFilters>(value);
  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Filter activity"
      sheet
      footer={
        <Button
          size="lg"
          full
          className="rounded-full"
          onClick={() => {
            onApply(draft);
            onClose();
          }}
        >
          Apply
        </Button>
      }
    >
      <div className="flex flex-col pb-1">
        <SectionLabel className="px-0">Type</SectionLabel>
        <ChipGroup label="Type">
          {TYPE_OPTIONS.map((o) => (
            <FilterChip
              key={o.id}
              active={draft.type === o.id}
              onClick={() => setDraft({ ...draft, type: o.id })}
            >
              {o.label}
            </FilterChip>
          ))}
        </ChipGroup>

        <SectionLabel className="px-0">Asset</SectionLabel>
        <ChipGroup label="Asset">
          {ASSET_OPTIONS.map((o) => (
            <FilterChip
              key={o.id}
              active={draft.asset === o.id}
              onClick={() => setDraft({ ...draft, asset: o.id })}
            >
              {o.label}
            </FilterChip>
          ))}
        </ChipGroup>

        <SectionLabel className="px-0">Status</SectionLabel>
        <ChipGroup label="Status">
          {STATUS_OPTIONS.map((o) => (
            <FilterChip
              key={o.id}
              active={draft.status === o.id}
              onClick={() => setDraft({ ...draft, status: o.id })}
            >
              {o.label}
            </FilterChip>
          ))}
        </ChipGroup>
      </div>
    </Modal>
  );
}

function ChipGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2 pb-2">
      {children}
    </div>
  );
}

/** Plain toggle buttons (aria-pressed), not radios: every chip is a Tab stop and
 *  Space/Enter selects, so the keyboard contract matches the semantics. */
function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        "inline-flex items-center justify-center h-8 px-3.5 rounded-full text-body-sm whitespace-nowrap",
        "transition-colors duration-(--motion-fast) ease-standard",
        active
          ? "bg-accent-soft border border-accent text-accent"
          : "bg-surface-raised border border-transparent text-content-muted hover:text-content hover:bg-surface-hover",
      )}
    >
      {children}
    </button>
  );
}
