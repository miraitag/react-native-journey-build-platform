import type { JsonValue, NodeSlot, PropValue, Screen } from './entities.ts';
import { parentsOf, usedSlots } from './tree.ts';

/** What the nesting rules need from a manifest; structural so core does not depend on packs. */
export interface NestingInfo {
  name: string;
  nesting?: {
    acceptsChildren: boolean;
    allowedChildren?: readonly string[];
    allowedParents?: readonly string[];
  };
  /** Props that take a component (`icon`, `leadingIcon`): a node can fill one without being a child. */
  slots?: readonly NodeSlot[];
}

export type NestingVerdict =
  { ok: true } | { ok: false; reason: 'noChildren' | 'childNotAllowed' | 'parentNotAllowed' };

/**
 * Whether `child` may go inside `parent` (§11.2). An unknown manifest (`undefined`) is allowed:
 * the screen root and components without an extracted pack must not block editing.
 */
export function checkNesting(
  parent: NestingInfo | undefined,
  child: NestingInfo | undefined,
): NestingVerdict {
  const parentRules = parent?.nesting;
  if (parentRules) {
    if (!parentRules.acceptsChildren) return { ok: false, reason: 'noChildren' };
    if (child && parentRules.allowedChildren && !parentRules.allowedChildren.includes(child.name)) {
      return { ok: false, reason: 'childNotAllowed' };
    }
  }
  const childRules = child?.nesting;
  if (parent && childRules?.allowedParents && !childRules.allowedParents.includes(parent.name)) {
    return { ok: false, reason: 'parentNotAllowed' };
  }
  return { ok: true };
}

export interface InsertionTarget {
  parentId: string;
  index: number;
  /** Set when the node fills a prop of the parent instead of joining its children. */
  slot?: NodeSlot;
}

/**
 * How `child` fits in the node `parentId`: among its children when the nesting rules allow it,
 * otherwise in its first free slot. `undefined` when it fits in neither. `movingId` is the child
 * itself when it is already there, so its own slot counts as free.
 */
export function placeIn(
  screen: Screen,
  parentId: string,
  parent: NestingInfo | undefined,
  child: NestingInfo | undefined,
  movingId?: string,
): { slot?: NodeSlot } | undefined {
  // An instance renders its component: it is a leaf, whatever the View it looks like accepts.
  const host = screen.nodes[parentId];
  if (host?.kind === 'component' && host.instanceOf) return undefined;
  const verdict = checkNesting(parent, child);
  if (verdict.ok) return {};
  if (verdict.reason !== 'noChildren') return undefined;
  const allowed = child?.nesting?.allowedParents;
  if (parent && allowed && !allowed.includes(parent.name)) return undefined;
  const taken = usedSlots(screen, parentId, movingId);
  const slot = parent?.slots?.find((candidate) => !taken.has(candidate.prop));
  return slot && { slot };
}

/**
 * Where a new `child` lands when the user points at `targetNodeId`: inside it when it accepts the
 * child (as a child, or in a free slot such as `icon`), otherwise right after it in the closest ancestor that does. `undefined` when nothing in
 * the chain accepts it (the screen root included).
 */
export function resolveInsertion(
  screen: Screen,
  targetNodeId: string | undefined,
  child: NestingInfo | undefined,
  infoOf: (nodeId: string) => NestingInfo | undefined,
): InsertionTarget | undefined {
  const parentOf = parentsOf(screen);
  const accepts = (nodeId: string) => {
    const node = screen.nodes[nodeId];
    // Code blocks are leaves.
    return node?.kind === 'component' ? placeIn(screen, nodeId, infoOf(nodeId), child) : undefined;
  };

  let current = targetNodeId && screen.nodes[targetNodeId] ? targetNodeId : screen.rootId;
  const inside = accepts(current);
  if (inside)
    return { parentId: current, index: screen.nodes[current]!.children.length, ...inside };
  for (;;) {
    const parentId = parentOf.get(current);
    if (!parentId) return undefined;
    const place = accepts(parentId);
    if (place) {
      const index = screen.nodes[parentId]!.children.indexOf(current);
      return { parentId, index: index + 1, ...place };
    }
    current = parentId;
  }
}

export interface PropItemShape {
  type?: string | undefined;
  kind: string;
  options?: readonly (string | number | boolean)[] | undefined;
  fields?: readonly PropShape[] | undefined;
  item?: PropItemShape | undefined;
}

export interface PropShape {
  name: string;
  type?: string | undefined;
  kind: string;
  optional: boolean;
  default?: string | number | boolean | null | undefined;
  options?: readonly (string | number | boolean)[] | undefined;
  fields?: readonly PropShape[] | undefined;
  item?: PropItemShape | undefined;
}

/** Boolean props that show an overlay: `visible`, `isVisible`, `isPresented`, `open`, `isOpen`, `shown`. */
const SHOWN_PROP = /^(is)?(visible|presented|open|opened|shown)$/i;
const DIMENSION_TYPE = /\bDimensionValue\b/;

/** Neutral JSON value for an array element or object field. */
export function defaultItemValue(
  shape: PropItemShape,
  componentName: string,
  index = 0,
  depth = 0,
): JsonValue {
  if (depth > 4) return null;
  if (shape.kind === 'boolean') return false;
  if (shape.kind === 'number') return index + 1;
  if (shape.kind === 'string') return `Option ${index + 1}`;
  if (shape.kind === 'enum' && shape.options?.[0] !== undefined) return shape.options[0];
  if (shape.kind === 'array') {
    return shape.item ? [defaultItemValue(shape.item, componentName, 0, depth + 1)] : [];
  }
  if (shape.kind === 'object') {
    return defaultObjectValue(shape.fields, componentName, depth + 1);
  }
  if (shape.type && DIMENSION_TYPE.test(shape.type)) return 100;
  return '';
}

function defaultObjectValue(
  fields: readonly PropShape[] | undefined,
  componentName: string,
  depth = 0,
): Record<string, JsonValue> {
  const result: Record<string, JsonValue> = {};
  if (!fields || depth > 4) return result;
  for (const field of fields) {
    if (field.optional) continue;
    const value = defaultJsonValue(field, componentName, depth + 1);
    if (value !== undefined) result[field.name] = value;
  }
  return result;
}

function defaultJsonValue(
  prop: PropShape,
  componentName: string,
  depth = 0,
): JsonValue | undefined {
  if (depth > 4) return undefined;
  if (prop.default !== undefined) return prop.default;
  // A sheet or a dialog dropped on the screen starts shown; hidden, there is nothing to see or select.
  if (prop.kind === 'boolean') return SHOWN_PROP.test(prop.name);
  if (prop.kind === 'number') return 0;
  if (prop.kind === 'string') return componentName;
  if (prop.kind === 'enum' && prop.options?.[0] !== undefined) return prop.options[0];
  if (prop.kind === 'array') {
    if (prop.item?.kind === 'string') return ['Option 1', 'Option 2'];
    if (prop.item?.kind === 'number') return [1, 2];
    if (prop.item) return [defaultItemValue(prop.item, componentName, 0, depth + 1)];
    return [];
  }
  if (prop.kind === 'object') return defaultObjectValue(prop.fields, componentName, depth + 1);
  if (prop.type && DIMENSION_TYPE.test(prop.type)) return 100;
  return undefined;
}

/** A neutral literal for `prop` by its kind; `undefined` for kinds a literal cannot express. */
export function defaultPropValue(prop: PropShape, componentName: string): PropValue | undefined {
  const value = defaultJsonValue(prop, componentName);
  return value !== undefined ? { type: 'literal', value } : undefined;
}

/**
 * Literal values for required props that have no default, so a new component is not empty, and
 * its name in the first editable text prop, so a new `Text` is visible and editable on the canvas.
 */
export function defaultPropsOf(component: {
  name: string;
  props: readonly PropShape[];
  editableTextProps?: readonly string[] | undefined;
  /** Values that go together (see the pack schema); the first shape gives the starting ones. */
  combinations?: readonly Record<string, readonly (string | number | boolean)[]>[] | undefined;
}): Record<string, PropValue> {
  const result: Record<string, PropValue> = {};
  const takesChildren = component.props.some((prop) => prop.name === 'children');
  for (const prop of component.props) {
    if (prop.optional || prop.default !== undefined || prop.name === 'children') continue;
    // A limit of 0 (`maxHeight`, `maxLength`) collapses the component: it stays unset, to be chosen.
    if (prop.kind === 'number' && /^max/i.test(prop.name)) continue;
    // A container shows its children in the variant made for them, when it names one.
    const together = component.combinations?.[0]?.[prop.name]?.[0];
    const value: PropValue | undefined =
      prop.kind === 'enum' && takesChildren && prop.options?.includes('content')
        ? { type: 'literal', value: 'content' }
        : together !== undefined
          ? { type: 'literal', value: together }
          : defaultPropValue(prop, component.name);
    if (value) result[prop.name] = value;
  }
  const text = component.editableTextProps?.find((name) =>
    component.props.some((prop) => prop.name === name),
  );
  if (text && !result[text]) result[text] = { type: 'literal', value: component.name };
  return result;
}
