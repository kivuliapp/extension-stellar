import { cx } from "../lib/cx";

/**
 * The Kivuli mark (same glyph as the website icon): gold disc inside a quiet teal
 * ring, verdigris arc + halo dot. Brand hexes are mode-independent by design.
 */
export function KivuliMark({ size = 26, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      role="img"
      aria-label="Kivuli"
      className={className}
    >
      <rect width="32" height="32" rx="8" fill="#091413" />
      <g transform="translate(4 4) scale(0.2308)">
        <path
          d="M52 91.8667C74.0177 91.8667 91.8666 74.0178 91.8666 52C91.8666 29.9823 74.0177 12.1334 52 12.1334C29.9822 12.1334 12.1333 29.9823 12.1333 52C12.1333 74.0178 29.9822 91.8667 52 91.8667Z"
          stroke="#2C544E"
          strokeWidth="1.73333"
        />
        <path
          d="M52 77.1333C65.8808 77.1333 77.1334 65.8807 77.1334 52C77.1334 38.1192 65.8808 26.8666 52 26.8666C38.1193 26.8666 26.8667 38.1192 26.8667 52C26.8667 65.8807 38.1193 77.1333 52 77.1333Z"
          fill="#F4C97A"
        />
        <path
          d="M52 12.1334C62.5733 12.1334 72.7135 16.3336 80.19 23.81C87.6664 31.2865 91.8667 41.4267 91.8667 52"
          stroke="#34CFB0"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path
          d="M52 16.0333C54.1539 16.0333 55.9 14.2872 55.9 12.1333C55.9 9.97943 54.1539 8.23334 52 8.23334C49.8461 8.23334 48.1 9.97943 48.1 12.1333C48.1 14.2872 49.8461 16.0333 52 16.0333Z"
          fill="#5FDCC3"
        />
      </g>
    </svg>
  );
}

export function KivuliBrand({ size = 26, className }: { size?: number; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2", className)}>
      <KivuliMark size={size} />
      <span className="text-heading text-content">Kivuli</span>
    </span>
  );
}
