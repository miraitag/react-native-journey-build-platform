import { describe, expect, it } from 'vitest';
import {
  fitResize,
  resizeContext,
  scaledSize,
  sizeTargetOf,
  snapLines,
  toPercent,
} from './resize.ts';

const props = (...entries: [string, string][]) => ({
  props: entries.map(([name, kind]) => ({ name, kind })) as never,
});

describe('resizing on the canvas', () => {
  it('keeps the proportion, following the axis dragged the most', () => {
    expect(scaledSize({ width: 100, height: 50 }, 50, 0)).toEqual({ width: 150, height: 75 });
    expect(scaledSize({ width: 100, height: 50 }, 5, 50)).toEqual({ width: 200, height: 100 });
    expect(scaledSize({ width: 100, height: 50 }, -20, -5)).toEqual({ width: 80, height: 40 });
  });

  it('never shrinks under the minimum on the short side', () => {
    expect(scaledSize({ width: 100, height: 50 }, -500, 0)).toEqual({ width: 16, height: 8 });
  });

  it('writes where the component keeps its size', () => {
    // An icon: named sizes plus a number that only goes with `custom`.
    expect(sizeTargetOf(props(['size', 'enum'], ['customSize', 'number']))).toEqual({
      type: 'prop',
      prop: 'customSize',
    });
    expect(sizeTargetOf(props(['size', 'number']))).toEqual({ type: 'prop', prop: 'size' });
    expect(sizeTargetOf(props(['width', 'number'], ['height', 'number']))).toEqual({
      type: 'props',
    });
    // Only named sizes: there is no number to drag to.
    expect(sizeTargetOf(props(['size', 'enum']))).toEqual({ type: 'none' });
    expect(sizeTargetOf(props(['label', 'string']))).toEqual({ type: 'layout' });
    expect(sizeTargetOf(undefined)).toEqual({ type: 'layout' });
  });
});

describe('smart guides and limits', () => {
  const bounds = { x: 0, y: 0, width: 400, height: 800 };
  const box = { x: 0, y: 100, width: 100, height: 50 };
  const header = { x: 0, y: 0, width: 300, height: 60, label: 'Encabezado' };

  it('draws an edge to the edge, the centre or the size of another node', () => {
    const lines = snapLines(box, [header], bounds, false);
    // 297 is 3 px from the header's right edge: it snaps there.
    const fit = fitResize(box, { width: 297, height: 50 }, bounds, lines, 5, false);
    expect(fit.width).toBe(300);
    expect(fit.guides.x?.at).toBe(300);
    // Nothing within reach: the size is left as dragged.
    expect(fitResize(box, { width: 240, height: 50 }, bounds, lines, 5, false).guides).toEqual({});
  });

  it('offers the usual fractions of the parent when sizing in percentages', () => {
    const lines = snapLines(box, [], bounds, true);
    const fit = fitResize(box, { width: 196, height: 50 }, bounds, lines, 5, false);
    expect(fit.width).toBe(200);
    expect(fit.guides.x?.label).toBe('50 %');
  });

  it('never leaves the parent, even in proportion', () => {
    const lines = snapLines(box, [], bounds, false);
    expect(fitResize(box, { width: 900, height: 50 }, bounds, lines, 0, false).width).toBe(400);
    expect(fitResize(box, { width: 900, height: 450 }, bounds, lines, 0, true)).toMatchObject({
      width: 400,
      height: 200,
    });
  });

  it('writes percentages React Native accepts', () => {
    expect(toPercent(200, 400)).toBe('50%');
    expect(toPercent(900, 400)).toBe('100%');
  });

  it('limits a resize to the parent content and the screen, and lists the nodes outside', () => {
    const node = (id: string, children: string[] = [], padding = 0) => ({
      id,
      kind: 'component' as const,
      ref: { package: 'react-native', component: 'View', version: '*' },
      props: {},
      children,
      layout: {},
      spacing: padding
        ? {
            padding: {
              left: { type: 'literal' as const, value: padding },
              top: { type: 'literal' as const, value: padding },
            },
          }
        : {},
    });
    const screen = {
      id: 's',
      name: 'S',
      rootId: 'root',
      nodes: {
        root: node('root', ['box', 'other']),
        box: node('box', ['me'], 10),
        me: node('me', ['kid']),
        kid: node('kid'),
        other: node('other'),
      },
      states: [],
      logic: { hooks: [], blocks: [] },
    };
    const rects = {
      root: { x: 0, y: 0, width: 400, height: 800 },
      // Taller than the screen: a long scroll.
      box: { x: 20, y: 100, width: 300, height: 2000 },
      me: { x: 30, y: 110, width: 50, height: 50 },
      kid: { x: 30, y: 110, width: 10, height: 10 },
      other: { x: 0, y: 0, width: 400, height: 60 },
    };
    const context = resizeContext(screen, rects, 'me', { width: 400, height: 800 }, (id) => id);
    expect(context.bounds).toEqual({ x: 30, y: 110, width: 290, height: 690 });
    expect(context.others.map((other) => other.label)).toEqual(['box', 'other']);
  });
});
