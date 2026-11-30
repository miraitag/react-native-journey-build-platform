import {
  parentNodeOf,
  setProp,
  updateLayout,
  type Command,
  type ComponentNode,
  type Layout,
  type Screen,
} from '@rnjb/core';
import type { LibraryPack } from '@rnjb/pack-schema';
import { manifestOfNode } from './manifests.ts';
import { setPropCommand } from './prop-combinations.ts';
import { sizeTargetOf, type SizeTarget } from './resize.ts';

export type Axis = 'width' | 'height';

/** A size as the user writes it: pixels, a percentage of the parent, filling it, or automatic. */
export type SizeValue =
  | { type: 'px'; value: number }
  | { type: 'percent'; value: number }
  | { type: 'fill' }
  | { type: 'auto' };

/**
 * Reads what was typed in a size field: `120` or `120px`, `50%` or `50 %`, `llenar`/`fill`/`flex`,
 * and `auto` or nothing. Commas are decimal points. `undefined` when it is none of them.
 */
export function parseSizeInput(text: string): SizeValue | undefined {
  const value = text.trim().toLowerCase().replace(',', '.');
  if (value === '' || value === 'auto') return { type: 'auto' };
  if (['llenar', 'fill', 'flex', 'flex: 1', 'flex:1'].includes(value)) return { type: 'fill' };
  const match = /^(\d+(?:\.\d+)?)\s*(px|%)?$/.exec(value);
  if (!match) return undefined;
  const number = Number(match[1]);
  if (match[2] === '%')
    return number > 0 && number <= 100 ? { type: 'percent', value: number } : undefined;
  return number > 0 ? { type: 'px', value: number } : undefined;
}

/** The axis the parent lays its children along: `flex` grows a child on it. */
export function mainAxisOf(screen: Screen, nodeId: string): Axis {
  const parent = parentNodeOf(screen, nodeId);
  return parent?.kind === 'component' && parent.layout.flexDirection?.startsWith('row')
    ? 'width'
    : 'height';
}

/**
 * What a size field shows for `axis`: the value in the unit it is written in, `fill` (the word for
 * filling, in the user's language) or empty (auto).
 */
export function sizeText(
  screen: Screen,
  node: ComponentNode,
  target: SizeTarget,
  axis: Axis,
  fill: string,
): string {
  const literal = (prop: string) => {
    const value = node.props[prop];
    return value?.type === 'literal' && typeof value.value === 'number' ? String(value.value) : '';
  };
  if (target.type === 'prop') return literal(target.prop);
  if (target.type === 'props') return literal(axis);
  if (target.type === 'none') return '';
  const value = node.layout[axis];
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  const fills =
    axis === mainAxisOf(screen, node.id)
      ? (node.layout.flex ?? 0) > 0 || (node.layout.flexGrow ?? 0) > 0
      : node.layout.alignSelf === 'stretch';
  return fills ? fill : '';
}

/**
 * The layout change that sizes `axis` as `size`. Filling the parent's direction is `flex: 1`;
 * filling across it is `alignSelf: 'stretch'`. A fixed size replaces whichever fill would win over
 * it, and automatic clears both.
 */
export function layoutForSize(main: Axis, axis: Axis, size: SizeValue): Partial<Layout> {
  const clearFill: Partial<Layout> =
    axis === main ? { flex: undefined, flexGrow: undefined } : { alignSelf: undefined };
  switch (size.type) {
    case 'fill':
      return axis === main
        ? { [axis]: undefined, flex: 1 }
        : { [axis]: undefined, alignSelf: 'stretch' };
    case 'auto':
      return { [axis]: undefined, ...clearFill };
    case 'px':
      return { [axis]: size.value, ...clearFill };
    case 'percent':
      return { [axis]: `${size.value}%`, ...clearFill };
  }
}

/**
 * The command that sizes a node where its component keeps its size (see `sizeTargetOf`): its own
 * size props take pixels only; anything sized by its layout takes every kind of size. `undefined`
 * when the component cannot take that size (a percentage for an icon, any size for named sizes).
 */
export function sizeCommand(
  screen: Screen,
  packs: readonly LibraryPack[],
  node: ComponentNode,
  sizes: Partial<Record<Axis, SizeValue>>,
): Command | undefined {
  const manifest = manifestOfNode(packs, node);
  const target = sizeTargetOf(manifest);
  const entries = Object.entries(sizes) as [Axis, SizeValue][];
  if (target.type === 'none' || entries.length === 0) return undefined;
  if (target.type === 'layout') {
    const main = mainAxisOf(screen, node.id);
    const layout = Object.assign(
      {},
      ...entries.map(([axis, size]) => layoutForSize(main, axis, size)),
    );
    return updateLayout(screen.id, node.id, layout);
  }
  if (entries.some(([, size]) => size.type === 'percent' || size.type === 'fill')) return undefined;
  const px = (size: SizeValue) => (size.type === 'px' ? size.value : undefined);
  if (target.type === 'prop') {
    const side = Math.max(0, ...entries.map(([, size]) => px(size) ?? 0));
    return setPropCommand(
      screen.id,
      node,
      manifest,
      target.prop,
      side > 0 ? { type: 'literal', value: side } : undefined,
    );
  }
  return (draft, context) => {
    for (const [axis, size] of entries) {
      const value = px(size);
      setProp(
        screen.id,
        node.id,
        axis,
        value === undefined ? undefined : { type: 'literal', value },
      )(draft, context);
    }
  };
}

/** A size the canvas measured or typed as React Native writes it: `120` or `'50%'`. */
export const sizeValueOf = (value: number | string): SizeValue =>
  typeof value === 'number'
    ? { type: 'px', value }
    : { type: 'percent', value: Number.parseFloat(value) };
