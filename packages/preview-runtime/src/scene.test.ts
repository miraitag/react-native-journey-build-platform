import { describe, expect, it } from 'vitest';
import type { ComponentNode, JourneyComponent, Screen } from '@rnjb/core';
import { buildScene } from './scene.ts';

const ref = { package: '@acme/ui', component: 'Button', version: '1.0.0' };
const view = { package: 'react-native', component: 'View', version: '1.0.0' };
const node = (id: string, extra: Partial<ComponentNode> = {}): ComponentNode => ({
  id,
  kind: 'component',
  ref,
  props: {},
  children: [],
  layout: {},
  spacing: {},
  ...extra,
});

const card: JourneyComponent = {
  id: 'c1',
  name: 'Card',
  rootId: 'r',
  props: [{ name: 'title', type: 'string' }],
  logic: { hooks: [], blocks: [] },
  nodes: {
    r: node('r', { ref: view, children: ['b'], layout: { flexDirection: 'row' } }),
    b: node('b', { props: { label: { type: 'binding', source: 'prop', path: 'title' } } }),
  },
};

const screenWith = (props: ComponentNode['props'], instanceOf = 'c1'): Screen => ({
  id: 's',
  name: 'S',
  rootId: 'root',
  states: [],
  logic: { hooks: [], blocks: [] },
  nodes: {
    root: node('root', { ref: view, children: ['i'] }),
    i: node('i', { instanceOf, props, layout: { flex: 1 } }),
  },
});

describe('instances in the scene', () => {
  it('expands an instance with its prop values', () => {
    const scene = buildScene(screenWith({ title: { type: 'literal', value: 'Hola' } }), {
      components: [card],
    });
    expect(scene.nodes['root']?.children).toEqual(['i']);
    // The instance's own style is an outer box; the component root keeps its own inside.
    expect(scene.nodes['i']?.style).toEqual({ flex: 1 });
    expect(scene.nodes['i']?.children).toEqual(['i/r']);
    expect(scene.nodes['i/r']?.style).toEqual({ flexDirection: 'row' });
    expect(scene.nodes['i/r']?.selectId).toBe('i');
    expect(scene.nodes['i/r']?.children).toEqual(['i/b']);
    expect(scene.nodes['i/b']?.props).toEqual({ label: 'Hola' });
    expect(scene.nodes['i/b']?.selectId).toBe('i');
  });

  it('an unstyled instance has no outer box and the root keeps its padding', () => {
    const padded: JourneyComponent = {
      ...card,
      nodes: {
        ...card.nodes,
        r: node('r', {
          ref: view,
          children: ['b'],
          spacing: { padding: { top: { type: 'literal', value: 16 } } },
        }),
      },
    };
    const screen = screenWith({});
    screen.nodes['i'] = node('i', { instanceOf: 'c1' });
    const scene = buildScene(screen, { components: [padded] });
    expect(scene.nodes['root']?.children).toEqual(['i']);
    expect(scene.nodes['i']?.style).toEqual({ paddingTop: 16 });
    expect(scene.nodes['i']?.children).toEqual(['i/b']);

    const styled = screenWith({});
    styled.nodes['i'] = node('i', {
      instanceOf: 'c1',
      spacing: { padding: { top: { type: 'literal', value: 8 } } },
    });
    const outer = buildScene(styled, { components: [padded] });
    expect(outer.nodes['i']?.style).toEqual({ paddingTop: 8 });
    expect(outer.nodes['i/r']?.style).toEqual({ paddingTop: 16 });
  });

  it('a missing prop shows its name', () => {
    const scene = buildScene(screenWith({}), { components: [card] });
    expect(scene.nodes['i/b']?.props).toEqual({ label: '{title}' });
  });

  it('a missing component renders nothing and does not throw', () => {
    const scene = buildScene(screenWith({}, 'nope'), { components: [card] });
    expect(scene.nodes['root']?.children).toEqual([]);
    expect(Object.keys(scene.nodes)).toEqual(['root']);
    expect(() => buildScene(screenWith({}))).not.toThrow();
  });
});
