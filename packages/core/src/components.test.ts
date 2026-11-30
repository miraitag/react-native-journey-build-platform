import { describe, expect, it } from 'vitest';
import {
  addConnection,
  applyCommand,
  createDocument,
  duplicateScreen,
  insertNode,
  moveScreenOnBoard,
  renameScreen,
  setConnectionTarget,
  setInitialScreen,
  type CommandContext,
} from './commands.ts';
import { instancesOf, ownerOf } from './components.ts';
import type { ComponentNode, RnjbDocument } from './entities.ts';
import type { RnjbError } from './errors.ts';

const ref = { package: 'react-native', component: 'View', version: '*' };
const view = (id: string, extra: Partial<ComponentNode> = {}): ComponentNode => ({
  id,
  kind: 'component',
  ref,
  props: {},
  children: [],
  layout: {},
  spacing: {},
  ...extra,
});

const ctx: CommandContext = {
  ids: { next: () => 'gen' },
  clock: { now: () => '2026-01-01T00:00:00.000Z' },
};

function docWithComponent(): RnjbDocument {
  const base = createDocument(
    {
      kind: 'journey',
      name: 'T',
      slug: 'tst',
      profile: { id: 'p', version: '1.0.0' },
      libraries: [],
      platformVersion: '0.0.0-test',
      formatVersion: 1,
    },
    ctx.clock,
  );
  return {
    ...base,
    screens: [
      {
        id: 's1',
        name: 'A',
        rootId: 'sr',
        nodes: { sr: view('sr', { children: ['i1'] }), i1: view('i1', { instanceOf: 'c1' }) },
        states: [],
        logic: { hooks: [], blocks: [] },
      },
    ],
    components: [
      {
        id: 'c1',
        name: 'OfferCard',
        rootId: 'r',
        nodes: { r: view('r') },
        logic: { hooks: [], blocks: [] },
        props: [],
      },
    ],
  };
}

describe('journey components', () => {
  it('finds a component like a screen', () => {
    const next = applyCommand(
      docWithComponent(),
      insertNode({ screenId: 'c1', parentId: 'r', index: 0, node: view('t') }),
      ctx,
    ).document;
    expect(next.components?.[0]?.nodes.r?.children).toHaveLength(1);
  });

  it('lists the instances of a component', () => {
    expect(instancesOf(docWithComponent(), 'c1')).toEqual([{ screenId: 's1', nodeId: 'i1' }]);
  });

  it('throws RNJB-602 for an unknown owner', () => {
    try {
      applyCommand(docWithComponent(), (draft) => void ownerOf(draft, 'nope'), ctx);
      expect.unreachable();
    } catch (error) {
      expect((error as RnjbError).code).toBe('RNJB-602');
    }
  });

  it('screen-only commands throw RNJB-602 for a component id', () => {
    const doc: RnjbDocument = {
      ...docWithComponent(),
      connections: [{ id: 'k1', fromScreenId: 's1', toScreenId: 's1', params: [] }],
    };
    const commands = [
      setInitialScreen('c1'),
      moveScreenOnBoard('c1', { x: 0, y: 0 }),
      addConnection({ fromScreenId: 'c1', toScreenId: 's1', params: [] }),
      addConnection({ fromScreenId: 's1', toScreenId: 'c1', params: [] }),
      setConnectionTarget('k1', 'c1'),
      duplicateScreen('c1', 'Copy'),
      renameScreen('c1', 'x'),
    ];
    for (const command of commands) {
      expect(() => applyCommand(doc, command, ctx)).toThrow(
        expect.objectContaining({ code: 'RNJB-602' }),
      );
    }
  });
});
