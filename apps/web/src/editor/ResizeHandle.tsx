import { useState, type PointerEvent } from 'react';
import type { NodeRect } from '@rnjb/preview-runtime';
import {
  fitResize,
  scaledSize,
  snapLines,
  toPercent,
  type ResizeContext,
  type SnapLine,
  type SnapLines,
} from './resize.ts';

export type Size = { width?: number | string; height?: number | string };

/**
 * The corner of the selected node. Dragging it scales the node in proportion (a layout container:
 * each side on its own, Shift keeps the proportion), never past its parent, and drawn to smart
 * guides: the edges, centres and sizes of the other nodes and, in percentages, the usual fractions
 * of the parent. The node itself changes when the drag ends, as one undo step. Arrows do the same
 * from the keyboard (Shift: ten at a time).
 */
export function ResizeHandle({
  label,
  rect,
  frameWidth,
  screen,
  free,
  percent,
  context,
  onResize,
}: {
  label: string;
  rect: NodeRect;
  frameWidth: number;
  /** The visible screen, for guides drawn across it. */
  screen: { width: number; height: number };
  free: boolean;
  /** The sides written as a percentage of the parent: they stay so. */
  percent: { width: boolean; height: boolean };
  /** The parent's box and the other nodes, asked when a resize starts: not on every render. */
  context: () => ResizeContext;
  onResize: (size: Size) => void;
}) {
  const [drag, setDrag] = useState<{
    pointerId: number;
    x: number;
    y: number;
    perPixel: number;
    bounds: NodeRect;
    lines: SnapLines;
    size: { width: number; height: number };
    guides: { x?: SnapLine; y?: SnapLine };
  }>();
  const size = drag?.size ?? rect;
  const start = () => {
    const { bounds, others } = context();
    return { bounds, lines: snapLines(rect, others, bounds, percent.width || percent.height) };
  };
  const shown = (side: 'width' | 'height', bounds: NodeRect) =>
    percent[side] ? toPercent(size[side], bounds[side]) : String(Math.round(size[side]));
  // Only the sides that changed are written, each in the unit it is sized in.
  const commit = (next: { width: number; height: number }, bounds: NodeRect) => {
    const changed: Size = {};
    for (const side of ['width', 'height'] as const)
      if (next[side] !== Math.round(rect[side]))
        changed[side] = percent[side] ? toPercent(next[side], bounds[side]) : next[side];
    if (Object.keys(changed).length > 0) onResize(changed);
  };
  const fit = (
    from: { bounds: NodeRect; lines: SnapLines },
    dx: number,
    dy: number,
    proportional: boolean,
    threshold: number,
  ) =>
    fitResize(
      rect,
      proportional
        ? scaledSize(rect, dx, dy)
        : { width: rect.width + dx, height: rect.height + dy },
      from.bounds,
      from.lines,
      threshold,
      proportional,
    );
  const line = 'pointer-events-none absolute bg-(--snap-guide)';
  return (
    <>
      {drag?.guides.x && (
        <div
          className={line}
          style={{
            left: drag.guides.x.at,
            top: 0,
            width: 'calc(1px * var(--inv-zoom))',
            height: screen.height,
          }}
        />
      )}
      {drag?.guides.y && (
        <div
          className={line}
          style={{
            top: drag.guides.y.at,
            left: 0,
            height: 'calc(1px * var(--inv-zoom))',
            width: screen.width,
          }}
        />
      )}
      {drag && (
        <div
          className="pointer-events-none absolute shadow-[0_0_0_calc(1.5px*var(--inv-zoom))_var(--selection-color)]"
          style={{ left: rect.x, top: rect.y, width: size.width, height: size.height }}
        >
          <span className="tabular absolute top-full left-0 mt-1 origin-top-left scale-(--inv-zoom) rounded-sm bg-panel px-1 font-mono text-2xs whitespace-nowrap text-fg shadow-[0_0_0_1px_var(--line)]">
            {shown('width', drag.bounds)} × {shown('height', drag.bounds)}
            {(drag.guides.x?.label ?? drag.guides.y?.label) && (
              <span className="ml-1 text-(--snap-guide)">
                {drag.guides.x?.label ?? drag.guides.y?.label}
              </span>
            )}
          </span>
        </div>
      )}
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
          if (event.button !== 0) return;
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          // The board is zoomed with a CSS transform: screen pixels become the frame's own.
          const area = event.currentTarget.parentElement?.getBoundingClientRect();
          setDrag({
            ...start(),
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            perPixel: area && area.width > 0 ? frameWidth / area.width : 1,
            size: { width: Math.round(rect.width), height: Math.round(rect.height) },
            guides: {},
          });
        }}
        onPointerMove={(event) => {
          if (drag?.pointerId !== event.pointerId) return;
          // Guides pull from 5 screen pixels away, whatever the zoom; Alt drags without them.
          const next = fit(
            drag,
            (event.clientX - drag.x) * drag.perPixel,
            (event.clientY - drag.y) * drag.perPixel,
            !free || event.shiftKey,
            event.altKey ? 0 : 5 * drag.perPixel,
          );
          if (next.width === drag.size.width && next.height === drag.size.height) return;
          setDrag({ ...drag, size: next, guides: next.guides });
        }}
        onPointerUp={(event) => {
          if (drag?.pointerId !== event.pointerId) return;
          setDrag(undefined);
          commit(drag.size, drag.bounds);
        }}
        onPointerCancel={() => setDrag(undefined)}
        onKeyDown={(event) => {
          const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
          if (step === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          const by = step * (event.shiftKey ? 10 : 1);
          const across = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
          const from = start();
          // A container grows on the side of the arrow; anything else, in proportion.
          commit(
            free
              ? fit(from, across ? by : 0, across ? 0 : by, false, 0)
              : fit(from, by, (by * rect.height) / Math.max(1, rect.width), true, 0),
            from.bounds,
          );
        }}
        // Inside the corner: a node as wide as the screen has nothing outside it to grab.
        // Filled with the selection color and ringed in white, so it stands out on any
        // background and theme; it keeps the same size on screen at every zoom.
        className="absolute size-3 origin-top-left cursor-nwse-resize touch-none rounded-[3px] border-2 border-white bg-(--selection-color) shadow-[0_0_0_1px_var(--selection-color),0_1px_3px_rgb(0_0_0/0.35)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--selection-color)"
        style={{
          left: rect.x + size.width,
          top: rect.y + size.height,
          transform: 'scale(var(--inv-zoom)) translate(-100%, -100%)',
        }}
      />
    </>
  );
}
