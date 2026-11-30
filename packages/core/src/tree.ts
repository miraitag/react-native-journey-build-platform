import type { ComponentRef, Screen } from './entities.ts';

const parents = new WeakMap<Screen['nodes'], ReadonlyMap<string, string>>();

/**
 * Parent of every node of a screen, built once per version of its nodes: documents are immutable
 * (Immer), so an edit makes a new `nodes` object and the old index is dropped with it. Drag and
 * drop asks for parents on every pointer move; without it each one walks every node.
 */
export function parentsOf(screen: Pick<Screen, 'nodes'>): ReadonlyMap<string, string> {
  let index = parents.get(screen.nodes);
  if (!index) {
    const built = new Map<string, string>();
    for (const node of Object.values(screen.nodes))
      for (const child of node.children) built.set(child, node.id);
    parents.set(screen.nodes, built);
    index = built;
  }
  return index;
}

/** The node that holds `nodeId`, if any. */
export const parentNodeOf = (screen: Pick<Screen, 'nodes'>, nodeId: string) => {
  const id = parentsOf(screen).get(nodeId);
  return id === undefined ? undefined : screen.nodes[id];
};

const LAYOUT_CONTAINERS: Record<string, readonly string[]> = {
  'react-native': ['View', 'ScrollView', 'SafeAreaView', 'KeyboardAvoidingView'],
  'react-native-safe-area-context': ['SafeAreaView'],
};

/** The containers a screen layout is made of: they hold other components and draw nothing. */
export const isLayoutContainer = (ref: Pick<ComponentRef, 'package' | 'component'>): boolean =>
  LAYOUT_CONTAINERS[ref.package]?.includes(ref.component) === true;

/** Props of `parentId` already filled by one of its children, leaving `exceptId` out. */
export function usedSlots(
  screen: Pick<Screen, 'nodes'>,
  parentId: string,
  exceptId?: string,
): Set<string> {
  const used = new Set<string>();
  for (const id of screen.nodes[parentId]?.children ?? []) {
    const child = screen.nodes[id];
    if (id !== exceptId && child?.kind === 'component' && child.slot) used.add(child.slot.prop);
  }
  return used;
}

/**
 * A React Native `ScrollView` lays its children out in its content, not in itself: alignment,
 * direction, wrapping, gap and padding go to `contentContainerStyle` (React Native refuses
 * `alignItems` or `justifyContent` in its `style`). Its size and margins stay in `style`.
 */
export const isScrollView = (ref: Pick<ComponentRef, 'package' | 'component'>): boolean =>
  ref.package === 'react-native' && ref.component === 'ScrollView';

export const CONTENT_STYLE_KEYS: ReadonlySet<string> = new Set([
  'flexDirection',
  'justifyContent',
  'alignItems',
  'flexWrap',
  'gap',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
]);

/** Splits a flat style into the `ScrollView`'s own and its content's. */
export function splitScrollStyle<T>(style: Record<string, T>): {
  style: Record<string, T>;
  content: Record<string, T>;
} {
  const own: Record<string, T> = {};
  const content: Record<string, T> = {};
  for (const [key, value] of Object.entries(style))
    (CONTENT_STYLE_KEYS.has(key) ? content : own)[key] = value;
  return { style: own, content };
}
