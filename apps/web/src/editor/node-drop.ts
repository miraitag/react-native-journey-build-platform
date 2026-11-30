import type { DropPosition } from '@rnjb/core';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Direction the siblings flow in, read from where the first two were laid out. */
export function siblingAxis(rects: readonly (Box | undefined)[]): 'x' | 'y' {
  const [first, second] = rects.filter((rect) => rect !== undefined);
  return first && second && Math.abs(second.x - first.x) > Math.abs(second.y - first.y) ? 'x' : 'y';
}

/**
 * Where a node dragged over `box` goes: near an edge, before or after it among its siblings; in
 * the middle, inside it. A target that takes no children splits in two halves.
 */
export function dropPositionIn(
  box: Box,
  point: { x: number; y: number },
  axis: 'x' | 'y',
  canNest: boolean,
): DropPosition {
  const size = axis === 'x' ? box.width : box.height;
  const ratio = size > 0 ? (axis === 'x' ? point.x - box.x : point.y - box.y) / size : 0.5;
  const edge = canNest ? 0.25 : 0.5;
  return ratio < edge ? 'before' : ratio >= 1 - edge ? 'after' : 'inside';
}
