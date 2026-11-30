import { parentNodeOf, type Screen } from '@rnjb/core';
import type { ComponentManifest } from '@rnjb/pack-schema';
import { spacingValues } from './spacing-handles.ts';

/**
 * What a resize on the canvas writes. A component that declares its own size keeps its rules: a
 * numeric `customSize` or `size` takes the new size (and the props that go with it, by the
 * manifest's combinations), `width` + `height` props take both, and a `size` that is only a list
 * of names cannot be dragged at all. Anything else is sized by its layout.
 */
export type SizeTarget =
  { type: 'prop'; prop: string } | { type: 'props' } | { type: 'layout' } | { type: 'none' };

export function sizeTargetOf(manifest: Pick<ComponentManifest, 'props'> | undefined): SizeTarget {
  const kindOf = (name: string) => manifest?.props.find((prop) => prop.name === name)?.kind;
  for (const prop of ['customSize', 'size']) {
    if (kindOf(prop) === 'number') return { type: 'prop', prop };
  }
  if (kindOf('width') === 'number' && kindOf('height') === 'number') return { type: 'props' };
  if (kindOf('size') === 'enum') return { type: 'none' };
  return { type: 'layout' };
}

export const MIN_SIZE = 8;

/**
 * The size after dragging the corner by (`dx`, `dy`): always in proportion, following the axis
 * that moved the most, and never under `MIN_SIZE` on its short side.
 */
export function scaledSize(
  size: { width: number; height: number },
  dx: number,
  dy: number,
): { width: number; height: number } {
  if (size.width <= 0 || size.height <= 0) return size;
  const byWidth = (size.width + dx) / size.width;
  const byHeight = (size.height + dy) / size.height;
  const wanted = Math.abs(byWidth - 1) >= Math.abs(byHeight - 1) ? byWidth : byHeight;
  const factor = Math.max(wanted, MIN_SIZE / Math.min(size.width, size.height));
  return { width: Math.round(size.width * factor), height: Math.round(size.height * factor) };
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A line the dragged edge is drawn to, with what it is (`50 %`, `= Encabezado`) when it says more. */
export interface SnapLine {
  at: number;
  label?: string;
}

export interface SnapLines {
  x: SnapLine[];
  y: SnapLine[];
}

const FRACTIONS = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1];

/**
 * Smart guides for the right and bottom edges of `box` while it is resized: the edges and centres
 * of the other nodes, the edges and centre of `bounds`, the same width or height as another node
 * and, in `percent`, the usual fractions of `bounds`.
 */
export function snapLines(
  box: Box,
  others: readonly (Box & { label?: string })[],
  bounds: Box,
  percent: boolean,
): SnapLines {
  const x: SnapLine[] = [
    { at: bounds.x },
    { at: bounds.x + bounds.width / 2 },
    { at: bounds.x + bounds.width },
  ];
  const y: SnapLine[] = [
    { at: bounds.y },
    { at: bounds.y + bounds.height / 2 },
    { at: bounds.y + bounds.height },
  ];
  for (const other of others) {
    x.push({ at: other.x }, { at: other.x + other.width / 2 }, { at: other.x + other.width });
    y.push({ at: other.y }, { at: other.y + other.height / 2 }, { at: other.y + other.height });
    const same = other.label ? `= ${other.label}` : undefined;
    x.push({ at: box.x + other.width, ...(same ? { label: same } : {}) });
    y.push({ at: box.y + other.height, ...(same ? { label: same } : {}) });
  }
  if (percent)
    for (const fraction of FRACTIONS) {
      const label = `${Math.round(fraction * 100)} %`;
      x.push({ at: box.x + bounds.width * fraction, label });
      y.push({ at: box.y + bounds.height * fraction, label });
    }
  return { x, y };
}

/** The closest line within `threshold` of `value`, if any. */
export function snapTo(
  value: number,
  lines: readonly SnapLine[],
  threshold: number,
): SnapLine | undefined {
  let best: SnapLine | undefined;
  for (const line of lines) {
    const distance = Math.abs(line.at - value);
    if (distance > threshold) continue;
    const bestDistance = best ? Math.abs(best.at - value) : Infinity;
    // On a tie the line that says what it is wins (`50 %` over the plain centre).
    if (distance < bestDistance || (distance === bestDistance && line.label && !best?.label))
      best = line;
  }
  return best;
}

/**
 * The size a resize ends at: kept inside `bounds` (the parent's content, so the node never leaves
 * the screen) and drawn to the nearest guide. A proportional resize snaps the side that is closer
 * to a guide and derives the other one, and is then shrunk as a whole to fit.
 */
export function fitResize(
  box: Box,
  wanted: { width: number; height: number },
  bounds: Box,
  lines: SnapLines,
  threshold: number,
  proportional: boolean,
): { width: number; height: number; guides: { x?: SnapLine; y?: SnapLine } } {
  const maxWidth = Math.max(MIN_SIZE, bounds.x + bounds.width - box.x);
  const maxHeight = Math.max(MIN_SIZE, bounds.y + bounds.height - box.y);
  const clamp = (value: number, max: number) => Math.min(max, Math.max(MIN_SIZE, value));
  const right = snapTo(box.x + wanted.width, lines.x, threshold);
  const bottom = snapTo(box.y + wanted.height, lines.y, threshold);
  if (!proportional) {
    const width = clamp(right ? right.at - box.x : wanted.width, maxWidth);
    const height = clamp(bottom ? bottom.at - box.y : wanted.height, maxHeight);
    return {
      width: Math.round(width),
      height: Math.round(height),
      guides: {
        ...(right && width === right.at - box.x ? { x: right } : {}),
        ...(bottom && height === bottom.at - box.y ? { y: bottom } : {}),
      },
    };
  }
  const ratio = box.height > 0 ? box.width / box.height : 1;
  const byX = right ? Math.abs(right.at - (box.x + wanted.width)) : Infinity;
  const byY = bottom ? Math.abs(bottom.at - (box.y + wanted.height)) : Infinity;
  let width = wanted.width;
  let height = wanted.height;
  let guides: { x?: SnapLine; y?: SnapLine } = {};
  if (right && byX <= byY) {
    width = right.at - box.x;
    height = width / ratio;
    guides = { x: right };
  } else if (bottom) {
    height = bottom.at - box.y;
    width = height * ratio;
    guides = { y: bottom };
  }
  // Too big for the parent on either side: the whole box shrinks, keeping the proportion.
  const shrink = Math.min(1, maxWidth / width, maxHeight / height);
  if (shrink < 1) guides = {};
  return {
    width: Math.round(Math.max(MIN_SIZE, width * shrink)),
    height: Math.round(Math.max(MIN_SIZE, height * shrink)),
    guides,
  };
}

/** What a resize needs to know about the rest of the screen. */
export interface ResizeContext {
  /** The parent's content box, cut to the visible screen: the node never grows past it. */
  bounds: Box;
  /** Every node outside the one resized, for the guides. */
  others: (Box & { label?: string })[];
}

/**
 * The limits and neighbours of `nodeId` for a resize: its parent's box less its literal padding
 * (the screen itself for a child of the root), never past the visible screen even when the parent
 * is (a long scroll), and the boxes of every node outside it.
 */
export function resizeContext(
  screen: Screen,
  rects: Readonly<Record<string, Box>>,
  nodeId: string,
  visible: { width: number; height: number },
  labelOf: (id: string) => string | undefined,
): ResizeContext {
  const parent = parentNodeOf(screen, nodeId);
  const outer = parent && parent.id !== screen.rootId ? rects[parent.id] : undefined;
  const pad = parent?.kind === 'component' ? spacingValues(parent).padding : undefined;
  const inner =
    outer && pad
      ? {
          x: outer.x + pad.left,
          y: outer.y + pad.top,
          width: outer.width - pad.left - pad.right,
          height: outer.height - pad.top - pad.bottom,
        }
      : { x: 0, y: 0, ...visible };
  const left = Math.max(inner.x, 0);
  const top = Math.max(inner.y, 0);
  const inside = new Set<string>();
  const collect = (id: string) => {
    inside.add(id);
    for (const child of screen.nodes[id]?.children ?? []) collect(child);
  };
  collect(nodeId);
  const others: ResizeContext['others'] = [];
  for (const [id, box] of Object.entries(rects)) {
    if (inside.has(id) || id === screen.rootId) continue;
    const label = labelOf(id);
    others.push(label ? { ...box, label } : box);
  }
  return {
    bounds: {
      x: left,
      y: top,
      width: Math.min(inner.x + inner.width, visible.width) - left,
      height: Math.min(inner.y + inner.height, visible.height) - top,
    },
    others,
  };
}

/** `px` of `of` as a percentage React Native accepts, in whole numbers: `'50%'`. */
export const toPercent = (px: number, of: number): string =>
  `${Math.max(1, Math.min(100, Math.round((px / Math.max(1, of)) * 100)))}%`;
