import { cx } from "../lib/cx";

/** Shimmering placeholder block. Compose into screen-specific skeletons. */
export function Skeleton({
  className,
  circle = false,
}: {
  className?: string;
  circle?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "block animate-shimmer",
        "bg-[linear-gradient(90deg,var(--surface-hover)_25%,var(--surface-pressed)_50%,var(--surface-hover)_75%)]",
        "bg-[length:200%_100%]",
        circle ? "rounded-full" : "rounded-sm",
        className,
      )}
    />
  );
}

/** List-row-shaped skeleton — matches ListRow metrics so loading doesn't jump. */
export function SkeletonRow({ withAvatar = true }: { withAvatar?: boolean }) {
  return (
    <div className="flex items-center gap-3 px-3 py-2.5" aria-hidden="true">
      {withAvatar && <Skeleton circle className="h-8 w-8" />}
      <div className="flex-1 flex flex-col gap-1.5">
        <Skeleton className="h-3.5 w-2/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
      <div className="flex flex-col items-end gap-1.5">
        <Skeleton className="h-3.5 w-14" />
        <Skeleton className="h-3 w-10" />
      </div>
    </div>
  );
}

/** Full-list loading state with an accessible announcement. */
export function SkeletonList({ rows = 4, withAvatar = true }: { rows?: number; withAvatar?: boolean }) {
  return (
    <div role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <SkeletonRow key={i} withAvatar={withAvatar} />
      ))}
    </div>
  );
}
