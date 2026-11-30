import { describe, expect, it } from 'vitest';
import type { DocumentNode, Screen } from '@rnjb/core';
import type { LibraryPack } from '@rnjb/pack-schema';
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
});
