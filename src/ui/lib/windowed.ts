/**
 * Dependency-free fixed-height list windowing.
 *
 * The send flow's source sheet lists one row per funded (address, asset) pair,
 * and a busy wallet holds a thousand of those. Rendering them all makes the
 * sheet unusable exactly when the wallet is most used; a windowing library is
 * a dependency this repo deliberately does not take. Rows here are fixed
 * height, which makes windowing arithmetic: render the visible slice plus an
 * overscan margin, and pad the scroll area to the full height so the scrollbar
 * stays honest.
 */

import { useCallback, useEffect, useRef, useState } from "react";

export interface WindowSlice {
  /** First rendered index. */
  start: number;
  /** One past the last rendered index. */
  end: number;
  /** Pixels of spacer above/below the rendered slice. */
  topPad: number;
  bottomPad: number;
}

/** Pure slice math, exported for tests. */
export function windowSlice(params: {
  count: number;
  rowHeight: number;
  scrollTop: number;
  viewport: number;
  overscan: number;
}): WindowSlice {
  const { count, rowHeight, viewport, overscan } = params;
  if (count === 0) return { start: 0, end: 0, topPad: 0, bottomPad: 0 };
  const total = count * rowHeight;
  // Clamp before dividing: a filter that shrinks the list can leave a stale
  // scrollTop past the new end.
  const scrollTop = Math.min(Math.max(params.scrollTop, 0), Math.max(0, total - viewport));
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(count, Math.ceil((scrollTop + viewport) / rowHeight) + overscan);
  return {
    start,
    end,
    topPad: start * rowHeight,
    bottomPad: (count - end) * rowHeight,
  };
}

/**
 * Track a scroll container and return the slice of rows worth rendering.
 * Attach `containerRef` and `onScroll` to the scrolling element; render
 * rows[start..end) between two spacers (or inside a padded wrapper).
 */
export function useWindowedList(opts: {
  count: number;
  rowHeight: number;
  overscan?: number;
}): WindowSlice & {
  containerRef: (el: HTMLElement | null) => void;
  onScroll: () => void;
} {
  const overscan = opts.overscan ?? 6;
  // State, not a ref: the container mounts when its sheet opens, and the
  // observer effect below must re-run for the new element.
  const [el, setEl] = useState<HTMLElement | null>(null);
  const frame = useRef(0);
  const [view, setView] = useState({ scrollTop: 0, viewport: 400 });

  const measure = useCallback((target: HTMLElement | null) => {
    if (!target) return;
    setView((v) =>
      v.scrollTop === target.scrollTop && v.viewport === target.clientHeight
        ? v
        : { scrollTop: target.scrollTop, viewport: target.clientHeight },
    );
  }, []);

  const containerRef = useCallback((node: HTMLElement | null) => {
    setEl(node);
  }, []);

  // rAF-throttled: scroll events arrive faster than frames are worth painting.
  const onScroll = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      measure(el);
    });
  }, [measure, el]);

  useEffect(() => {
    if (!el) return;
    measure(el);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure(el));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, measure]);

  useEffect(
    () => () => {
      if (frame.current) cancelAnimationFrame(frame.current);
    },
    [],
  );

  return {
    ...windowSlice({
      count: opts.count,
      rowHeight: opts.rowHeight,
      scrollTop: view.scrollTop,
      viewport: view.viewport,
      overscan,
    }),
    containerRef,
    onScroll,
  };
}
