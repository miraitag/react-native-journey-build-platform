import { describe, expect, it } from 'vitest';
import { alignmentFor, placeOf } from './alignment.ts';

describe('alignment on the screen', () => {
  it('reads React Native defaults as the top of a stretched column', () => {
    expect(placeOf({})).toEqual({
      x: undefined,
      y: 'start',
      distribution: undefined,
      stretch: true,
    });
  });

  it('maps the screen position to flexbox along each direction', () => {
    // Bottom right: in a column, justify is vertical; in a row, horizontal.
    expect(alignmentFor({}, 'end', 'end')).toEqual({
      justifyContent: 'flex-end',
      alignItems: 'flex-end',
    });
    expect(alignmentFor({ flexDirection: 'row' }, 'end', 'start')).toEqual({
      justifyContent: 'flex-end',
      alignItems: 'flex-start',
    });
    // Reversed, a row starts on the right: the right is its start.
    expect(alignmentFor({ flexDirection: 'row-reverse' }, 'end', 'center')).toEqual({
      justifyContent: 'flex-start',
      alignItems: 'center',
    });
  });

  it('round-trips every cell in every direction', () => {
    const places = ['start', 'center', 'end'] as const;
    for (const flexDirection of ['row', 'column', 'row-reverse', 'column-reverse'] as const)
      for (const x of places)
        for (const y of places) {
          const layout = { flexDirection, ...alignmentFor({ flexDirection }, x, y) };
          expect(placeOf(layout), `${flexDirection} ${x} ${y}`).toMatchObject({ x, y });
        }
  });

  it('keeps a spread and only moves it across', () => {
    const spread = { flexDirection: 'row' as const, justifyContent: 'space-between' as const };
    expect(placeOf(spread)).toMatchObject({ x: undefined, distribution: 'space-between' });
    expect(alignmentFor(spread, 'end', 'center')).toEqual({ alignItems: 'center' });
  });
});
