import { QRCodeSVG } from "qrcode.react";
import { cx } from "../lib/cx";

/**
 * QR presentation card: always dark-on-light regardless of theme (scanners need
 * contrast), quiet zone included, sized for the 360px popup.
 */
export function QRCard({
  value,
  size = 180,
  label,
  className,
}: {
  value: string;
  size?: number;
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={cx(
        "inline-flex flex-col items-center gap-2 rounded-lg bg-white p-4 shadow-1 border border-border-subtle",
        className,
      )}
      role="img"
      aria-label={label ?? "QR code"}
    >
      {/* QRCodeSVG's default black-on-white keeps hex out of this file (same
          convention as Receive's KivuliQRCard); the bg-white card supplies the
          quiet zone. */}
      <QRCodeSVG value={value} size={size} level="M" />
    </div>
  );
}
