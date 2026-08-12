#!/usr/bin/env python3
"""Render the Kivuli toolbar icons.

Why this draws the mark instead of rasterizing public/icons/mark.svg: macOS ships
no SVG rasterizer that respects an output size. qlmanage renders the artwork at
its intrinsic scale into the top-left of a white canvas, which is how the icon
ended up as a speck of gold in the corner of a white square — twice. Drawing the
geometry directly removes the renderer from the equation entirely.

The geometry mirrors KivuliMark in src/ui/components/Logo.tsx, converted out of
its 32-unit viewBox: keep the two in step, or the toolbar stops matching the app.

Verify after running (scripts/check-icons.py): ink has to reach the edges of the
frame, and the corners have to be transparent.
"""

from PIL import Image, ImageDraw

# Brand hexes are mode-independent by design (Foxfire tokens).
PLATE = (9, 20, 19, 255)  # #091413
RING = (44, 84, 78, 255)  # #2C544E
GOLD = (244, 201, 122, 255)  # #F4C97A
ARC = (52, 207, 176, 255)  # #34CFB0
HALO = (95, 220, 195, 255)  # #5FDCC3

# In the 32-unit design space the SVG uses.
CENTER = 16.0
PLATE_RADIUS = 8.0
RING_R, RING_W = 9.2, 0.40
DISC_R = 5.80
ARC_R, ARC_W = 9.2, 0.74
HALO_C, HALO_R = (16.0, 6.80), 0.90

# Supersample, then downscale: PIL's arcs are not antialiased on their own, and
# at 16px an aliased ring reads as a dashed smudge.
SS = 8


def render(size: int) -> Image.Image:
    px = size * SS
    scale = px / 32.0
    img = Image.new("RGBA", (px, px), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def box(cx: float, cy: float, r: float):
        return [
            (cx - r) * scale,
            (cy - r) * scale,
            (cx + r) * scale,
            (cy + r) * scale,
        ]

    # The plate fills the frame; rounded, not circular, so it reads as an app
    # icon rather than a floating dot.
    d.rounded_rectangle([0, 0, px - 1, px - 1], radius=PLATE_RADIUS * scale, fill=PLATE)
    d.ellipse(box(CENTER, CENTER, RING_R), outline=RING, width=max(1, round(RING_W * scale)))
    d.ellipse(box(CENTER, CENTER, DISC_R), fill=GOLD)
    # 12 o'clock round to 3 o'clock: PIL measures from 3 o'clock, clockwise.
    d.arc(box(CENTER, CENTER, ARC_R), start=270, end=360, fill=ARC, width=max(1, round(ARC_W * scale)))
    d.ellipse(box(HALO_C[0], HALO_C[1], HALO_R), fill=HALO)

    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    from pathlib import Path

    out = Path(__file__).resolve().parent.parent / "public" / "icons"
    for size in (16, 32, 48, 128):
        render(size).save(out / f"icon-{size}.png")
    print(f"Wrote icon-{{16,32,48,128}}.png to {out}")


if __name__ == "__main__":
    main()
