import type { Layout } from '@rnjb/core';

/** A position on one side of the screen: left/top, centre, right/bottom. */
export type Place = 'start' | 'center' | 'end';

const FLEX = { start: 'flex-start', center: 'center', end: 'flex-end' } as const;
const PLACE: Partial<Record<string, Place>> = {
  'flex-start': 'start',
  center: 'center',
  'flex-end': 'end',
};
const flip = (place: Place): Place =>
  place === 'start' ? 'end' : place === 'end' ? 'start' : 'center';

export const DISTRIBUTIONS = ['space-between', 'space-around', 'space-evenly'] as const;
export type Distribution = (typeof DISTRIBUTIONS)[number];

/**
 * Where the children of a container sit, as seen on the screen (`x` across, `y` down), whatever
 * its direction: in a row `justifyContent` is horizontal, in a column it is vertical, and a
 * reversed direction starts from the other end. `undefined` on an axis that is spread
 * (`space-between`…) or stretched (`alignItems: 'stretch'`, React Native's default).
 */
export function placeOf(layout: Layout): {
  x: Place | undefined;
  y: Place | undefined;
  distribution: Distribution | undefined;
  stretch: boolean;
} {
  const direction = layout.flexDirection ?? 'column';
  const row = direction.startsWith('row');
  const justify = layout.justifyContent ?? 'flex-start';
  const align = layout.alignItems ?? 'stretch';
  const along = PLACE[justify];
  const main = along && direction.endsWith('reverse') ? flip(along) : along;
  const cross = PLACE[align];
  return {
    x: row ? main : cross,
    y: row ? cross : main,
    distribution: (DISTRIBUTIONS as readonly string[]).includes(justify)
      ? (justify as Distribution)
      : undefined,
    stretch: align === 'stretch',
  };
}

/**
 * The flexbox values that put the children at (`x`, `y`) on the screen. A spread container keeps
 * its spread and only takes the position across it.
 */
export function alignmentFor(layout: Layout, x: Place, y: Place): Partial<Layout> {
  const direction = layout.flexDirection ?? 'column';
  const row = direction.startsWith('row');
  const main = row ? x : y;
  const cross = row ? y : x;
  const { distribution } = placeOf(layout);
  return {
    ...(distribution
      ? {}
      : { justifyContent: FLEX[direction.endsWith('reverse') ? flip(main) : main] }),
    alignItems: FLEX[cross],
  };
}
