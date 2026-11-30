import { describe, expect, it } from 'vitest';
import type { DocumentNode, Screen } from '@rnjb/core';
import type { LibraryPack } from '@rnjb/pack-schema';
import { applyCommand, createDocument } from '@rnjb/core';
import { insertLinkedBlockCommand, type DraggedComponent } from './insert-component.ts';

const node = (id: string, extra: Partial<DocumentNode> = {}): DocumentNode =>
  ({
    id,
    kind: 'component',
    ref: { package: 'ui', component: 'Button', version: '1.0.0' },
    props: {},
    children: [],
    layout: {},
    spacing: {},
    ...extra,
  }) as DocumentNode;

const screen = {
  id: 's1',
  name: 'A',
  rootId: 'root',
  nodes: {
    root: node('root', {
      ref: { package: 'react-native', component: 'View', version: '*' },
      children: ['btn'],
    } as Partial<DocumentNode>),
    btn: node('btn'),
  },
  states: [],
  logic: { hooks: [], blocks: [] },
} as unknown as Screen;

// A Button that takes no children but has an `icon` slot.
const packs = [
  {
    package: 'ui',
    packageVersion: '1.0.0',
    components: [
      {
        name: 'Button',
        nesting: { acceptsChildren: false },
        props: [{ name: 'icon', type: 'ReactNode', kind: 'node', slot: 'element' }],
      },
    ],
  },
] as unknown as LibraryPack[];

const dragged = (nodes: Record<string, DocumentNode>): DraggedComponent => ({
  package: 'react-native',
  component: 'View',
  blockKey: 'pack/blk',
  blockName: 'Blk',
  block: { rootIds: ['x'], nodes },
});

describe('insertLinkedBlockCommand', () => {
  const plain = dragged({
    x: node('x', {
      ref: { package: 'react-native', component: 'View', version: '*' },
    } as Partial<DocumentNode>),
  });

  it('links a plain block on a screen', () => {
    expect(insertLinkedBlockCommand(screen, true, packs, plain, 'root')).toBeTypeOf('function');
  });

  it('falls back to a copy when the block holds an instance', () => {
    const withInstance = dragged({ x: node('x', { instanceOf: 'c1' } as Partial<DocumentNode>) });
    expect(insertLinkedBlockCommand(screen, true, packs, withInstance, 'root')).toBeUndefined();
  });

  it('falls back to a copy when the target is a slot', () => {
    expect(insertLinkedBlockCommand(screen, true, packs, plain, 'btn')).toBeUndefined();
  });

  it('falls back to a copy inside a component', () => {
    expect(insertLinkedBlockCommand(screen, false, packs, plain, 'root')).toBeUndefined();
  });

  it('honours the drop position among the siblings of the target', () => {
    let n = 0;
    const context = {
      ids: { next: () => `n${++n}` },
      clock: { now: () => '2026-01-01T00:00:00.000Z' },
    };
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
      context.clock,
    );
    const order = (position: 'before' | 'after') => {
      const command = insertLinkedBlockCommand(
        screen,
        true,
        packs,
        plain,
        'btn',
        undefined,
        position,
      );
      const doc = applyCommand({ ...base, screens: [screen] }, command!, context).document;
      return doc.screens[0]?.nodes.root?.children.map((id) => (id === 'btn' ? 'btn' : 'new'));
    };
    expect(order('before')).toEqual(['new', 'btn']);
    expect(order('after')).toEqual(['btn', 'new']);
  });
});
