import { isLayoutContainer } from '@rnjb/core';
import type {
  DocumentNode,
  JourneyComponent,
  JsonValue,
  Layout,
  PropValue,
  Screen,
  Spacing,
  SpacingValue,
} from '@rnjb/core';
import type { Scene, SceneNode } from './protocol.ts';

type Display = string | number | boolean | null;

export interface SceneOptions {
  /** Sample data of the active screen state, used to show bindings (never evaluated). */
  sample?: Record<string, JsonValue>;
  /** Spacing tokens by `group.name`; unresolved tokens contribute 0. */
  tokens?: Record<string, number>;
  /** Document texts by message key; an unknown key is shown as `{key}`. */
  strings?: Record<string, string>;
  codeLabel?: string;
  /** Shown inside a layout container that has nothing in it yet. */
  emptyLabel?: string;
  /** Components of the document, to draw the instances that point at them. */
  components?: readonly JourneyComponent[];
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sampleAt(
  sample: Record<string, JsonValue> | undefined,
  path: string,
): JsonValue | undefined {
  let current: JsonValue | undefined = sample;
  for (const part of path.split('.')) {
    if (UNSAFE_KEYS.has(part) || current === null || typeof current !== 'object') return undefined;
    current = Array.isArray(current)
      ? current[Number.parseInt(part, 10)]
      : Object.hasOwn(current, part)
        ? current[part]
        : undefined;
  }
  return current;
}

const toDisplay = (value: JsonValue): Display =>
  value === null || typeof value !== 'object' ? value : JSON.stringify(value);

/**
 * Props become display values only (ADR 0005): `binding` shows its sample value or a marker and
 * `expression` is shown as text, so nothing from the document is ever executed in the preview.
 */
export function resolveProp(value: PropValue, options: SceneOptions): Display {
  switch (value.type) {
    case 'literal':
      return value.value;
    case 'string':
      return (
        (options.strings && Object.hasOwn(options.strings, value.key)
          ? options.strings[value.key]
          : undefined) ?? `{${value.key}}`
      );
    case 'token':
      return `${value.group}.${value.name}`;
    case 'icon':
      return value.name;
    case 'binding': {
      const found = sampleAt(options.sample, value.path);
      return found === undefined ? `{${value.source}.${value.path}}` : toDisplay(found);
    }
    case 'expression':
      return '{ƒ}';
  }
}

const space = (value: SpacingValue | undefined, tokens: Record<string, number> | undefined) =>
  value === undefined
    ? undefined
    : value.type === 'literal'
      ? value.value
      : (tokens?.[`${value.group}.${value.name}`] ?? 0);

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const PERCENT = /^\d+(\.\d+)?%$/;

export function styleOf(
  layout: Layout,
  spacing: Spacing,
  tokens?: Record<string, number>,
): Record<string, string | number> {
  const style: Record<string, string | number> = {};
  const keywords = [
    'flexDirection',
    'justifyContent',
    'alignItems',
    'alignSelf',
    'flexWrap',
    'flex',
    'flexGrow',
    'flexShrink',
  ] as const;
  for (const key of keywords) {
    const value = layout[key];
    if (value !== undefined) style[key] = value;
  }
  for (const key of ['width', 'height'] as const) {
    const value = layout[key];
    if (typeof value === 'number' || (typeof value === 'string' && PERCENT.test(value))) {
      style[key] = value;
    }
  }
  if (layout.position) style['position'] = layout.position;
  for (const kind of ['margin', 'padding'] as const) {
    for (const side of SIDES) {
      const resolved = space(spacing[kind]?.[side], tokens);
      if (resolved !== undefined)
        style[`${kind}${side[0]?.toUpperCase()}${side.slice(1)}`] = resolved;
    }
  }
  const gap = space(spacing.gap, tokens);
  if (gap !== undefined) style['gap'] = gap;
  return style;
}

interface Frame {
  nodes: Record<string, DocumentNode>;
  /** Id in the scene of a node of this frame. */
  out: (id: string) => string;
  resolve: (value: PropValue) => Display;
  /** The outermost instance the nodes belong to: a click on any of them selects it. */
  select?: string;
  /** Components being expanded, so one that contains itself ends instead of looping. */
  chain: readonly string[];
}

/**
 * Flat, serialisable snapshot of a screen for the preview iframe. Unreachable nodes are left out.
 * An instance is drawn as the nodes of its component (ids `${instance}/${node}`, selecting the
 * instance); a missing component draws nothing.
 */
export function buildScene(screen: Screen, options: SceneOptions = {}): Scene {
  const nodes: Scene['nodes'] = {};
  const components = new Map((options.components ?? []).map((item) => [item.id, item]));
  const componentOf = (frame: Frame, node: DocumentNode | undefined) =>
    node?.kind === 'component' && node.instanceOf !== undefined
      ? frame.chain.includes(node.instanceOf)
        ? undefined
        : components.get(node.instanceOf)
      : undefined;
  const drawn = (frame: Frame, id: string) => {
    const node = frame.nodes[id];
    return (
      node !== undefined &&
      (node.kind !== 'component' ||
        node.instanceOf === undefined ||
        componentOf(frame, node) !== undefined)
    );
  };
  const top: Frame = {
    nodes: screen.nodes,
    out: (id) => id,
    resolve: (value) => resolveProp(value, options),
    chain: [],
  };
  const stack: { frame: Frame; id: string }[] = [{ frame: top, id: screen.rootId }];
  while (stack.length > 0) {
    const { frame, id } = stack.pop() as (typeof stack)[number];
    const node = frame.nodes[id];
    const outId = frame.out(id);
    if (!node || nodes[outId]) continue;
    const component = componentOf(frame, node);
    if (node.kind === 'component' && node.instanceOf !== undefined) {
      if (!component) continue;
      // The instance's own layout and spacing are an outer box (as the wrapping View in the
      // export), drawn only when set; the component root keeps its own style inside.
      const outer = styleOf(node.layout, node.spacing, options.tokens);
      const wrapped = Object.keys(outer).length > 0;
      const rootOut = wrapped ? `${outId}/${component.rootId}` : outId;
      const inner: Frame = {
        nodes: component.nodes,
        out: (child) => (child === component.rootId ? rootOut : `${outId}/${child}`),
        resolve: (value) => {
          if (value.type !== 'binding' || value.source !== 'prop')
            return resolveProp(value, options);
          const given = Object.hasOwn(node.props, value.path) ? node.props[value.path] : undefined;
          return given ? frame.resolve(given) : `{${value.path}}`;
        },
        select: frame.select ?? outId,
        chain: [...frame.chain, component.id],
      };
      if (wrapped) {
        nodes[outId] = {
          id: outId,
          kind: 'component',
          label: node.name ?? component.name,
          ref: { package: 'react-native', component: 'View' },
          props: {},
          style: outer,
          children: [rootOut],
          ...(frame.select !== undefined ? { selectId: frame.select } : {}),
        };
      }
      stack.push({ frame: inner, id: component.rootId });
      continue;
    }
    let entry: SceneNode;
    const slotted: string[] = [];
    const children = node.children.filter((child) => drawn(frame, child));
    if (node.kind === 'component') {
      const props: SceneNode['props'] = {};
      for (const [name, value] of Object.entries(node.props)) props[name] = frame.resolve(value);
      entry = {
        id: outId,
        kind: 'component',
        label: node.name ?? node.ref.component,
        ref: { package: node.ref.package, component: node.ref.component },
        props,
        style: styleOf(node.layout, node.spacing, options.tokens),
        children: [],
      };
      for (const child of children) {
        const found = frame.nodes[child];
        if (found?.kind === 'component' && found.slot) {
          slotted.push(child);
          (entry.slots ??= {})[found.slot.prop] = {
            id: frame.out(child),
            ...(found.slot.component ? { component: true as const } : {}),
          };
        } else entry.children.push(frame.out(child));
      }
      if (isLayoutContainer(node.ref)) {
        entry.container =
          entry.children.length === 0 && options.emptyLabel ? { hint: options.emptyLabel } : {};
      }
    } else {
      entry = {
        id: outId,
        kind: 'code',
        label: node.name ?? options.codeLabel ?? 'code',
        props: {},
        style: {},
        children: children.map(frame.out),
      };
    }
    if (frame.select !== undefined) entry.selectId = frame.select;
    nodes[outId] = entry;
    // Pushed in reverse so the first child is drawn first.
    const plain = children.filter((child) => !slotted.includes(child));
    for (let index = plain.length - 1; index >= 0; index--)
      stack.push({ frame, id: plain[index] as string });
    for (const child of slotted) stack.push({ frame, id: child });
  }
  return { screenId: screen.id, rootId: screen.rootId, nodes };
}
