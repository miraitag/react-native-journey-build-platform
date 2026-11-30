import {
  checkNesting,
  defaultPropsOf,
  insertComponentFromBlock,
  insertFragment,
  insertNode,
  moveNode,
  parentsOf,
  placeIn,
  planMove,
  resolveInsertion,
  updateLayout,
  wrapNodes,
  type Command,
  type ComponentRef,
  type DocumentNode,
  type DropPosition,
  type InsertionTarget,
  type Layout,
  type NestingInfo,
  type NodeFragment,
  type Screen,
  isLayoutContainer,
} from '@rnjb/core';
import { useService } from '../services/service-store.ts';
import type { LibraryPack } from '@rnjb/pack-schema';
import { manifestOf, packVersion, slotsOf } from './manifests.ts';

/** What is being dragged out of the catalog or the Blocks panel. */
export interface DraggedComponent {
  package: string;
  component: string;
  /** Set for a block: its nodes are copied with fresh ids; `package`/`component` are its root's. */
  block?: NodeFragment;
  /** Set when the block comes from the library: dropping it makes a linked instance of its component. */
  blockKey?: string;
  blockName?: string;
  /** Name of the new node in Layers and on the grid (`Fila`), when the component alone says little. */
  name?: string;
  /** A layout container from the catalog starts with this layout (a row, `flex: 1`). */
  layout?: Layout;
  /** A variant picked in the catalog (§11.3): the node starts with this prop set. */
  variant?: { prop: string; value: string | number | boolean };
}

/** Nesting rules of a component as its manifest declares them; `undefined` without a manifest. */
function nestingOf(
  packs: readonly LibraryPack[],
  pkg: string,
  component: string,
): NestingInfo | undefined {
  const manifest = manifestOf(packs, pkg, component)?.manifest;
  if (!manifest) return undefined;
  const slots = slotsOf(manifest);
  return {
    name: manifest.name,
    ...(manifest.nesting ? { nesting: manifest.nesting } : {}),
    ...(slots.length > 0 ? { slots } : {}),
  };
}

/**
 * Nesting info of a node. Without a manifest the node still has a name, so a child that may only
 * go inside certain containers is refused elsewhere; the node itself imposes no rules.
 */
function nodeInfo(
  packs: readonly LibraryPack[],
  node: DocumentNode | undefined,
): NestingInfo | undefined {
  if (node?.kind !== 'component') return undefined;
  return nestingOf(packs, node.ref.package, node.ref.component) ?? { name: node.ref.component };
}

/**
 * The team rule "layout first": straight on the screen go only the containers a layout is made
 * of; everything else goes inside one, so the screen is diagrammed before it is filled.
 */
function allowedAt(
  screen: Screen,
  target: InsertionTarget | undefined,
  ref: { package: string; component: string } | undefined,
): InsertionTarget | undefined {
  const blocked =
    target?.parentId === screen.rootId &&
    useService.getState().layoutFirst &&
    !(ref && isLayoutContainer(ref));
  return blocked ? undefined : target;
}

/**
 * Where `item` would land when the user points at `targetNodeId`; `undefined` if nowhere. With a
 * `position` (a drop on the screen, by where the pointer is over the target) it goes exactly
 * there: before or after the target among its siblings, or inside it.
 */
export function planInsertion(
  screen: Screen,
  packs: readonly LibraryPack[],
  item: DraggedComponent,
  targetNodeId: string | undefined,
  position?: DropPosition,
): InsertionTarget | undefined {
  if (position && targetNodeId && !item.block) {
    const parentId = position === 'inside' ? targetNodeId : parentsOf(screen).get(targetNodeId);
    const parent = parentId === undefined ? undefined : screen.nodes[parentId];
    if (parentId === undefined || parent?.kind !== 'component') return undefined;
    const place = placeIn(
      screen,
      parentId,
      nodeInfo(packs, parent),
      nestingOf(packs, item.package, item.component),
    );
    const index =
      position === 'inside'
        ? parent.children.length
        : parent.children.indexOf(targetNodeId) + (position === 'after' ? 1 : 0);
    return place && allowedAt(screen, { parentId, index, ...place }, item);
  }
  return allowedAt(
    screen,
    resolveInsertion(
      screen,
      targetNodeId,
      nestingOf(packs, item.package, item.component),
      (nodeId) => nodeInfo(packs, screen.nodes[nodeId]),
    ),
    item,
  );
}

/**
 * Command that inserts a library block as an instance of its component. `undefined` when it
 * cannot be one (the block holds an instance, lands in a slot or nowhere): the caller copies it.
 */
export function insertLinkedBlockCommand(
  screen: Screen,
  /** False inside a component's own frame: instances do not nest. */
  onScreen: boolean,
  packs: readonly LibraryPack[],
  item: DraggedComponent,
  targetNodeId: string | undefined,
  onCreated?: (nodeId: string) => void,
  position?: DropPosition,
): Command | undefined {
  const { block, blockKey, blockName } = item;
  const rootId = block?.rootIds[0];
  if (!onScreen || !block || !blockKey || !rootId) return undefined;
  const nodes = block.nodes as Record<string, DocumentNode>;
  if (Object.values(nodes).some((node) => node.kind === 'component' && node.instanceOf))
    return undefined;
  // As a single node of the block's root component: it lands before, after or inside the target.
  const target = planInsertion(
    screen,
    packs,
    { ...item, block: undefined },
    targetNodeId,
    position,
  );
  if (!target || target.slot) return undefined;
  return insertComponentFromBlock(
    screen.id,
    target.parentId,
    target.index,
    {
      key: blockKey,
      name: blockName ?? blockKey,
      rootId,
      nodes,
      ...(block.strings ? { strings: { ...block.strings } } : {}),
    },
    onCreated,
  );
}

/** Command that inserts `item` where `planInsertion` says; `undefined` when it cannot go anywhere. */
export function insertComponentCommand(
  screen: Screen,
  packs: readonly LibraryPack[],
  item: DraggedComponent,
  targetNodeId: string | undefined,
  onCreated?: (nodeId: string) => void,
  position?: DropPosition,
): Command | undefined {
  if (item.block) {
    return pasteCommand(screen, packs, item.block, targetNodeId, (ids) => {
      if (ids[0]) onCreated?.(ids[0]);
    });
  }
  const target = planInsertion(screen, packs, item, targetNodeId, position);
  if (!target) return undefined;
  const found = manifestOf(packs, item.package, item.component);
  const insert = insertNode(
    {
      screenId: screen.id,
      parentId: target.parentId,
      index: target.index,
      ...(target.slot ? { slot: target.slot } : {}),
      node: {
        id: 'new',
        kind: 'component',
        ...(item.name ? { name: item.name } : {}),
        ref: {
          package: item.package,
          component: item.component,
          version:
            found?.pack.packageVersion ??
            packVersion(packs, item.package, isLayoutContainer(item) ? '*' : '0.0.0'),
        },
        props: {
          ...(found ? defaultPropsOf(found.manifest) : {}),
          ...(item.variant
            ? { [item.variant.prop]: { type: 'literal', value: item.variant.value } }
            : {}),
        },
        children: [],
        layout: item.layout ?? {},
        spacing: {},
      },
    },
    onCreated,
  );
  // A container that fills (`flex`) needs a root that fills too, as the exported screen does.
  const root = screen.nodes[screen.rootId];
  const stretchRoot =
    target.parentId === screen.rootId &&
    item.layout?.flex !== undefined &&
    root?.kind === 'component' &&
    root.layout.flex === undefined;
  if (!stretchRoot) return insert;
  return (draft, context) => {
    updateLayout(screen.id, screen.rootId, { flex: 1 })(draft, context);
    insert(draft, context);
  };
}

/** Where `nodeId` would land if dropped `position` of `targetId` in the Layers tree. */
export function planNodeMove(
  screen: Screen,
  packs: readonly LibraryPack[],
  nodeId: string,
  targetId: string,
  position: DropPosition,
): InsertionTarget | undefined {
  const node = screen.nodes[nodeId];
  return allowedAt(
    screen,
    planMove(screen, nodeId, targetId, position, (id) => nodeInfo(packs, screen.nodes[id])),
    node?.kind === 'component' ? node.ref : undefined,
  );
}

/** Command that moves `nodeId` as `planNodeMove` says; `undefined` when it cannot go there. */
export function moveNodeCommand(
  screen: Screen,
  packs: readonly LibraryPack[],
  nodeId: string,
  targetId: string,
  position: DropPosition,
): Command | undefined {
  const target = planNodeMove(screen, packs, nodeId, targetId, position);
  return target && moveNode(screen.id, nodeId, target.parentId, target.index, target.slot);
}

/** Where a pasted fragment lands when the user points at `targetNodeId`; every root must fit there. */
export function pasteCommand(
  screen: Screen,
  packs: readonly LibraryPack[],
  fragment: NodeFragment,
  targetNodeId: string | undefined,
  onCreated?: (nodeIds: string[]) => void,
): Command | undefined {
  const infos = fragment.rootIds.map((id) => nodeInfo(packs, fragment.nodes[id]));
  const target = resolveInsertion(screen, targetNodeId, infos[0], (id) =>
    nodeInfo(packs, screen.nodes[id]),
  );
  const refOf = (id: string) => {
    const root = fragment.nodes[id];
    return root?.kind === 'component' ? root.ref : undefined;
  };
  if (!target || !fragment.rootIds.every((id) => allowedAt(screen, target, refOf(id)))) {
    return undefined;
  }
  // A slot holds one component; among children, every root must be allowed.
  if (target.slot) {
    if (infos.length !== 1) return undefined;
  } else {
    const parent = nodeInfo(packs, screen.nodes[target.parentId]);
    if (!infos.every((info) => checkNesting(parent, info).ok)) return undefined;
  }
  return insertFragment(screen.id, target.parentId, target.index, fragment, onCreated, target.slot);
}

/**
 * Wraps sibling nodes in a `View` of the React Native pack (§10.3). `undefined` when the nesting
 * rules forbid the container where the nodes are, or the nodes inside it.
 */
export function wrapCommand(
  screen: Screen,
  packs: readonly LibraryPack[],
  rootIds: readonly string[],
  onCreated?: (nodeId: string) => void,
): Command | undefined {
  const container: ComponentRef = {
    package: 'react-native',
    component: 'View',
    version: packVersion(packs, 'react-native'),
  };
  const info = nestingOf(packs, container.package, container.component) ?? { name: 'View' };
  const parentId = parentsOf(screen).get(rootIds[0] ?? '');
  const parent = parentId ? nodeInfo(packs, screen.nodes[parentId]) : undefined;
  const fits =
    checkNesting(parent, info).ok &&
    rootIds.every((id) => checkNesting(info, nodeInfo(packs, screen.nodes[id])).ok);
  return fits ? wrapNodes(screen.id, rootIds, container, onCreated) : undefined;
}
