import { describe, expect, it } from 'vitest';
import { applyCommand, type CommandContext, type ComponentNode, type Screen } from '@rnjb/core';
import { hasLayout, layoutPresetCommand } from './layout.ts';

const screen: Screen = {
  id: 's',
  name: 'S',
  rootId: 'root',
  nodes: {
    root: {
      id: 'root',
      kind: 'component',
      ref: { package: 'react-native', component: 'View', version: '*' },
      props: {},
      children: [],
      layout: {},
      spacing: {},
    },
  },
  states: [],
  logic: { hooks: [], blocks: [] },
};
const names = { header: 'Encabezado', content: 'Contenido', footer: 'Pie' };

describe('screen layout', () => {
  it('a screen with only its root has no layout yet', () => {
    expect(hasLayout(screen)).toBe(false);
  });

  it('the sections preset builds safe area > header, scroll and footer, and fills the screen', () => {
    let next = 0;
    const context: CommandContext = {
      ids: { next: () => `n${++next}` },
      clock: { now: () => '' },
    };
    const document = { meta: {}, screens: [screen] } as Parameters<typeof applyCommand>[0];
    const result = applyCommand(
      document,
      layoutPresetCommand(screen, [], 'sections', names),
      context,
    ).document.screens[0] as Screen;
    const node = (id: string) => result.nodes[id] as ComponentNode;
    const safeArea = node(node('root').children[0] as string);
    expect(node('root').layout.flex).toBe(1);
    expect(safeArea.ref).toMatchObject({
      package: 'react-native-safe-area-context',
      component: 'SafeAreaView',
    });
    expect(safeArea.children.map((id) => [node(id).name, node(id).ref.component])).toEqual([
      ['Encabezado', 'View'],
      ['Contenido', 'ScrollView'],
      ['Pie', 'View'],
    ]);
    expect(hasLayout(result)).toBe(true);
  });
});
