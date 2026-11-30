import { describe, expect, it } from 'vitest';
import type { JourneyComponent, RnjbDocument } from '@rnjb/core';
import {
  asScreen,
  deletionOf,
  screenOrComponent,
  suggestedComponentName,
  usedComponents,
} from './component-frames.ts';

const component = (id: string): JourneyComponent => ({
  id,
  name: id,
  rootId: 'r',
  nodes: {},
  logic: { hooks: [], blocks: [] },
  props: [],
});

const document = {
  screens: [
    {
      id: 's1',
      nodes: { i: { id: 'i', kind: 'component', instanceOf: 'a', children: [] } },
    },
  ],
  components: [component('a'), component('b')],
} as unknown as RnjbDocument;

describe('component frames', () => {
  it('shows a component as a screen without states, the same object every time', () => {
    const [a] = document.components as JourneyComponent[];
    expect(asScreen(a as JourneyComponent).states).toEqual([]);
    expect(asScreen(a as JourneyComponent)).toBe(asScreen(a as JourneyComponent));
  });

  it('resolves a screen or a component id', () => {
    expect(screenOrComponent(document, 's1')?.id).toBe('s1');
    expect(screenOrComponent(document, 'b')?.id).toBe('b');
    expect(screenOrComponent(document, 'x')).toBeUndefined();
  });

  it('keeps only the components with instances', () => {
    expect(usedComponents(document).map(({ component: c, uses }) => [c.id, uses])).toEqual([
      ['a', 1],
    ]);
  });

  it('suggests a PascalCase name', () => {
    expect(suggestedComponentName('offer card')).toBe('OfferCard');
    expect(suggestedComponentName('3d')).toBe('Component3d');
    expect(suggestedComponentName('')).toBe('Component');
  });

  it('deletes nodes of a component, and nothing from its bare frame', () => {
    const withNodes = {
      ...document,
      components: [
        {
          ...component('a'),
          nodes: {
            r: { id: 'r', kind: 'component', children: ['t'] },
            t: { id: 't', kind: 'component', children: [] },
          },
        },
      ],
    } as unknown as RnjbDocument;
    expect(deletionOf(withNodes, 'a', ['t'])).toEqual({
      screenId: 'a',
      nodeIds: ['t'],
      screen: false,
    });
    expect(deletionOf(withNodes, 'a', [])).toBeUndefined();
    expect(deletionOf(withNodes, 's1', [])).toMatchObject({ screenId: 's1', screen: true });
  });
});
