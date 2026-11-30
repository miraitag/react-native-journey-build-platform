import { describe, expect, it } from 'vitest';
import { isScrollView, parentsOf, splitScrollStyle } from './tree.ts';

describe('tree helpers', () => {
  it('indexes parents once per version of the nodes', () => {
    const nodes = {
      a: { id: 'a', children: ['b'] },
      b: { id: 'b', children: [] },
    } as never;
    const first = parentsOf({ nodes });
    expect(first.get('b')).toBe('a');
    expect(parentsOf({ nodes })).toBe(first);
    expect(parentsOf({ nodes: { ...(nodes as object) } as never })).not.toBe(first);
  });

  it('sends a ScrollView child layout to its content, and keeps its own size', () => {
    expect(isScrollView({ package: 'react-native', component: 'ScrollView' })).toBe(true);
    expect(isScrollView({ package: '@acme/ui', component: 'ScrollView' })).toBe(false);
    expect(
      splitScrollStyle({ flex: 1, width: '50%', alignItems: 'center', paddingTop: 8, gap: 4 }),
    ).toEqual({
      style: { flex: 1, width: '50%' },
      content: { alignItems: 'center', paddingTop: 8, gap: 4 },
    });
  });
});
