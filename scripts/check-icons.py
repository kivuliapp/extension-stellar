#!/usr/bin/env python3
"""Fail if the toolbar icons are wrong in the ways they have actually been wrong.

The trap this exists for: measuring OPAQUE pixels instead of INKED ones. A canvas
flooded with white is fully opaque, so an alpha-based check reports "100% of the
frame is covered" for an icon that reads as a blank square with a speck in the
corner. Every assertion here is about visible ink.
"""

import sys
from pathlib import Path

from PIL import Image

ICONS = Path(__file__).resolve().parent.parent / "public" / "icons"
PLATE = (9, 20, 19)


def near(a, b, tol=24):
    return all(abs(x - y) <= tol for x, y in zip(a, b))


def check(size: int) -> list[str]:
    img = Image.open(ICONS / f"icon-{size}.png").convert("RGBA")
    if img.size != (size, size):
        return [f"icon-{size}: is {img.size[0]}x{img.size[1]}"]

    px = img.load()
    problems: list[str] = []
    inked = [
        (x, y)
        for y in range(size)
        for x in range(size)
        if px[x, y][3] > 8 and not all(c > 240 for c in px[x, y][:3])
    ]
    if not inked:
        return [f"icon-{size}: no visible ink at all"]

    xs = [p[0] for p in inked]
    ys = [p[1] for p in inked]
    span_x = max(xs) - min(xs) + 1
    span_y = max(ys) - min(ys) + 1

    # The mark must fill its frame, not sit in a corner of it.
    if span_x < size * 0.9 or span_y < size * 0.9:
        problems.append(
            f"icon-{size}: ink spans only {span_x}x{span_y} of {size}x{size} "
            f"(bbox {min(xs)},{min(ys)}-{max(xs)},{max(ys)}) — the mark is not filling the icon"
        )

    # White padding is the signature of a renderer that ignored the output size.
    white = sum(
        1 for y in range(size) for x in range(size) if all(c > 240 for c in px[x, y][:3])
    )
    if white > size * size * 0.05:
        problems.append(f"icon-{size}: {100 * white // (size * size)}% of the canvas is white")

    # The plate is rounded, so the very corner belongs to the page behind it.
    if px[0, 0][3] > 128:
        problems.append(f"icon-{size}: top-left corner is opaque; the rounded plate should not fill it")

    # And the middle must be the mark, not background.
    mid = px[size // 2, size // 2]
    if mid[3] < 200 or near(mid[:3], PLATE):
        problems.append(f"icon-{size}: center pixel {mid} is empty or plate-colored")

    return problems


def main() -> int:
    problems = [p for size in (16, 32, 48, 128) for p in check(size)]
    for p in problems:
        print(f"FAIL {p}")
    if problems:
        return 1
    print("Icons OK: mark fills the frame at 16/32/48/128, no white padding, corners clear")
    return 0


if __name__ == "__main__":
    sys.exit(main())
