import {
  insertNode,
  updateLayout,
  type Command,
  type ComponentNode,
  type ComponentRef,
  type DocumentNode,
  type Layout,
  type Screen,
  isLayoutContainer,
} from '@rnjb/core';
import type { LibraryPack } from '@rnjb/pack-schema';
import type { DraggedComponent } from './insert-component.ts';
import { packVersion } from './manifests.ts';

export type LayoutKind = 'safeArea' | 'scroll' | 'row' | 'column';

/**
 * The containers a layout is built with, always in the catalog whatever libraries the team has.
 * `SafeAreaView` is the one of `react-native-safe-area-context`: React Native deprecated its own.
 */
export const LAYOUT_ITEMS: Record<LayoutKind, DraggedComponent & { layout: Layout }> = {
  safeArea: {
    package: 'react-native-safe-area-context',
    component: 'SafeAreaView',
    layout: { flex: 1 },
  },
  scroll: { package: 'react-native', component: 'ScrollView', layout: { flex: 1 } },
  row: { package: 'react-native', component: 'View', layout: { flexDirection: 'row' } },
  column: { package: 'react-native', component: 'View', layout: { flexDirection: 'column' } },
};

const layouts = new WeakMap<Screen['nodes'], boolean>();

/**
 * Whether the screen has a layout to put components in: some container besides its root. Asked on
 * every render of the catalog and on every refused drop, so it is kept per version of the nodes.
 */
export function hasLayout(screen: Screen): boolean {
  let found = layouts.get(screen.nodes);
  if (found === undefined) {
    found = Object.values(screen.nodes).some(
      (node) =>
        node.id !== screen.rootId && node.kind === 'component' && isLayoutContainer(node.ref),
    );
    layouts.set(screen.nodes, found);
  }
  return found;
}

export type LayoutPreset = 'simple' | 'scroll' | 'sections';

/** Names of the three areas of the `sections` preset, in the user's language. */
export interface SectionNames {
  header: string;
  content: string;
  footer: string;
}

/**
 * A starting layout for an empty screen (the usual shapes of a React Native screen): the safe
 * area alone, with a scroll, or with a fixed header and footer around the scroll. The root gets
 * `flex: 1` when it has none, as the exported screen needs it to fill the device.
 */
export function layoutPresetCommand(
  screen: Screen,
  packs: readonly LibraryPack[],
  preset: LayoutPreset,
  names: SectionNames,
  onCreated?: (nodeId: string) => void,
): Command {
  const subtree: Record<string, DocumentNode> = {};
  const add = (
    id: string,
    kind: LayoutKind,
    children: string[] = [],
    extra: Partial<ComponentNode> = {},
  ): string => {
    const { layout, package: pkg, component } = LAYOUT_ITEMS[kind];
    const ref: ComponentRef = { package: pkg, component, version: packVersion(packs, pkg) };
    subtree[id] = {
      id,
      kind: 'component',
      ref,
      props: {},
      children,
      layout,
      spacing: {},
      ...extra,
    };
    return id;
  };
  const inside =
    preset === 'simple'
      ? []
      : preset === 'scroll'
        ? [add('scroll', 'scroll')]
        : [
            add('header', 'column', [], { name: names.header }),
            add('content', 'scroll', [], { name: names.content }),
            add('footer', 'column', [], { name: names.footer }),
          ];
  const safeArea = add('safe', 'safeArea', inside);
  const root = screen.nodes[screen.rootId];
  return (draft, context) => {
    if (root?.kind === 'component' && root.layout.flex === undefined)
      updateLayout(screen.id, screen.rootId, { flex: 1 })(draft, context);
    insertNode(
      {
        screenId: screen.id,
        parentId: screen.rootId,
        node: subtree[safeArea] as DocumentNode,
        subtree,
      },
      onCreated,
    )(draft, context);
  };
}
