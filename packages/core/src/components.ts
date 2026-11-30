import type { Draft } from 'immer';
import type {
  ComponentNode,
  ComponentProp,
  DocumentNode,
  JourneyComponent,
  PropValue,
  RnjbDocument,
  Screen,
} from './entities.ts';
import { RnjbError } from './errors.ts';
import { insertNode, type Command } from './commands.ts';
import { extractFragment, wrapNodes } from './fragment.ts';
import { hookArguments, hookNames, hookVariables, isResultName, setterOf } from './logic.ts';
import { escapeRegExp, readsName, toPascalCase } from './naming.ts';

/** What commands edit: a screen, or a component (a screen without `states`). */
export type NodeOwner = Omit<Screen, 'states'>;

export const statesOf = (owner: Draft<Screen | JourneyComponent>): Draft<Screen>['states'] =>
  'states' in owner ? owner.states : [];

/** The screen or component with this id; a component is a screen without `states`. */
export function ownerOf(draft: Draft<RnjbDocument>, id: string): Draft<Screen | JourneyComponent> {
  const owner =
    draft.screens.find((screen) => screen.id === id) ??
    draft.components?.find((component) => component.id === id);
  if (!owner) throw new RnjbError('RNJB-602', { screenId: id });
  return owner;
}

export const instancesOf = (
  doc: RnjbDocument,
  componentId: string,
): { screenId: string; nodeId: string }[] =>
  doc.screens.flatMap((screen) =>
    Object.values(screen.nodes).flatMap((node) =>
      node.kind === 'component' && node.instanceOf === componentId
        ? [{ screenId: screen.id, nodeId: node.id }]
        : [],
    ),
  );

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]*$/;
const VIEW = { package: 'react-native', component: 'View', version: '*' };
const invalid = (kind: string, name: string) => new RnjbError('RNJB-609', { kind, name });

function componentOf(draft: Draft<RnjbDocument>, id: string): Draft<JourneyComponent> {
  const component = draft.components?.find((candidate) => candidate.id === id);
  if (!component) throw new RnjbError('RNJB-602', { screenId: id });
  return component;
}

function checkComponentName(draft: Draft<RnjbDocument>, name: string, selfId?: string): void {
  if (!COMPONENT_NAME.test(name)) throw invalid('name', name);
  if (draft.components?.some((c) => c.name === name && c.id !== selfId))
    throw invalid('name', name);
}

/** Instances are only valid on screens: a component never holds another one. */
function screenOf(draft: Draft<RnjbDocument>, id: string): Draft<Screen> {
  const screen = draft.screens.find((candidate) => candidate.id === id);
  if (!screen) {
    if (draft.components?.some((c) => c.id === id)) throw invalid('nesting', id);
    throw new RnjbError('RNJB-602', { screenId: id });
  }
  return screen;
}

const instanceNodes = (draft: Draft<RnjbDocument>, componentId: string): Draft<ComponentNode>[] =>
  instancesOf(draft as RnjbDocument, componentId).map(
    ({ screenId, nodeId }) =>
      draft.screens.find((s) => s.id === screenId)?.nodes[nodeId] as Draft<ComponentNode>,
  );

const parentOfNode = (owner: Draft<NodeOwner>, nodeId: string) =>
  Object.values(owner.nodes).find((node) => node.children.includes(nodeId));

/** Copies a subtree with fresh ids. */
function copyTree(
  nodes: Record<string, DocumentNode>,
  rootId: string,
  next: () => string,
): { rootId: string; nodes: Record<string, DocumentNode> } {
  const out: Record<string, DocumentNode> = {};
  const copy = (id: string): string => {
    const original = nodes[id];
    if (!original) throw new RnjbError('RNJB-601', { nodeId: id });
    const newId = next();
    const children = original.children.map(copy);
    out[newId] = { ...(JSON.parse(JSON.stringify(original)) as DocumentNode), id: newId, children };
    return newId;
  };
  return { rootId: copy(rootId), nodes: out };
}

const hasInstance = (nodes: Record<string, DocumentNode>): boolean =>
  Object.values(nodes).some((node) => node.kind === 'component' && node.instanceOf !== undefined);

/** An instance node of the component, with the root's ref and no style of its own. */
function instanceOfComponent(component: JourneyComponent, id: string): ComponentNode {
  const root = component.nodes[component.rootId];
  const base = root?.kind === 'component' ? root : undefined;
  return {
    id,
    kind: 'component',
    ref: base?.ref ?? VIEW,
    props: {},
    instanceOf: component.id,
    children: [],
    // The instance's own style is an outer wrapper; the component root keeps its own.
    layout: {},
    spacing: {},
  };
}

/** Turns the selected nodes of a screen into a component, leaving an instance in their place. */
export const createComponent =
  (
    ownerId: string,
    nodeIds: string[],
    name: string,
    onCreated?: (componentId: string, instanceId: string) => void,
  ): Command =>
  (draft, context) => {
    const screen = screenOf(draft, ownerId);
    checkComponentName(draft, name);
    let rootIds = extractFragment(screen, nodeIds)?.rootIds;
    if (!rootIds) throw new RnjbError('RNJB-601', { nodeId: nodeIds.join(', ') });
    if (rootIds.length > 1) {
      let wrapperId = '';
      wrapNodes(ownerId, nodeIds, VIEW, (id) => (wrapperId = id))(draft, context);
      rootIds = [wrapperId];
    }
    const rootId = rootIds[0] as string;
    const fragment = extractFragment(screen, [rootId]) as NonNullable<
      ReturnType<typeof extractFragment>
    >;
    if (hasInstance(fragment.nodes)) throw invalid('nesting', name);
    const root = fragment.nodes[rootId] as DocumentNode;
    // A component cannot read screen scope: each such binding becomes a prop of the component.
    const exposed: ComponentProp[] = [];
    const values: Record<string, PropValue> = {};
    // Hook results read by an expression travel the same way: the screen keeps the hook.
    const screenNames = [...hookVariables(screen).values()].flatMap((variable) => [
      variable,
      setterOf(variable),
    ]);
    const readsScreen = (value: PropValue) =>
      value.type === 'expression' && screenNames.some((name) => readsName(value.code, name));
    for (const node of Object.values(fragment.nodes)) {
      if (node.kind !== 'component') continue;
      for (const [key, value] of Object.entries(node.props)) {
        const scoped = value.type === 'binding' && value.source !== 'prop';
        if (!scoped && !readsScreen(value)) continue;
        let prop = key;
        for (let n = 2; exposed.some((p) => p.name === prop); n += 1) prop = `${key}${n}`;
        exposed.push({ name: prop, type: propType(value) });
        values[prop] = value;
        node.props[key] = propBinding(prop);
      }
    }
    for (const form of draft.forms) {
      if (form.screenId !== ownerId) continue;
      for (const field of form.fields) {
        if (field.nodeId && field.nodeId in fragment.nodes) delete field.nodeId;
      }
    }
    const componentId = context.ids.next();
    const instanceId = context.ids.next();
    const instance: ComponentNode = {
      id: instanceId,
      kind: 'component',
      ref: root.kind === 'component' ? root.ref : VIEW,
      props: values,
      instanceOf: componentId,
      children: [],
      layout: {},
      spacing: {},
      ...(root.kind === 'component' && root.slot ? { slot: root.slot } : {}),
      ...(root.name ? { name: root.name } : {}),
    };
    const parent = parentOfNode(screen, rootId);
    if (parent) parent.children = parent.children.map((id) => (id === rootId ? instanceId : id));
    for (const id of Object.keys(fragment.nodes)) delete screen.nodes[id];
    screen.nodes[instanceId] = instance;
    draft.connections = draft.connections.flatMap((connection) => {
      if (connection.fromScreenId !== ownerId || !connection.triggerNodeId) return [connection];
      if (connection.triggerNodeId === rootId)
        return [{ ...connection, triggerNodeId: instanceId }];
      return connection.triggerNodeId in fragment.nodes ? [] : [connection];
    });
    (draft.components ??= []).push({
      id: componentId,
      name,
      rootId,
      nodes: fragment.nodes,
      logic: { hooks: [], blocks: [] },
      props: exposed,
    });
    onCreated?.(componentId, instanceId);
  };

export const insertInstance =
  (
    ownerId: string,
    parentId: string,
    index: number,
    componentId: string,
    onCreated?: (nodeId: string) => void,
  ): Command =>
  (draft, context) => {
    screenOf(draft, ownerId);
    const component = componentOf(draft, componentId);
    insertNode(
      { screenId: ownerId, parentId, index, node: instanceOfComponent(component, 'instance') },
      onCreated,
    )(draft, context);
  };

export interface ComponentBlock {
  key: string;
  name: string;
  rootId: string;
  nodes: Record<string, DocumentNode>;
  /** Texts its `string` props use; a key already in the journey wins. */
  strings?: Record<string, string>;
}

/** Inserts an instance of the block's component, creating it the first time (`origin`). */
export const insertComponentFromBlock =
  (
    ownerId: string,
    parentId: string,
    index: number,
    block: ComponentBlock,
    onCreated?: (nodeId: string) => void,
  ): Command =>
  (draft, context) => {
    screenOf(draft, ownerId);
    for (const [key, text] of Object.entries(block.strings ?? {})) draft.strings[key] ??= text;
    let component = draft.components?.find((candidate) => candidate.origin === block.key);
    if (!component) {
      if (hasInstance(block.nodes)) throw invalid('nesting', block.name);
      const base = toPascalCase(block.name.replace(/[^A-Za-z0-9]+/g, '-')) || 'Component';
      const stem = /^[A-Z]/.test(base) ? base : `Component${base}`;
      let name = stem;
      for (let n = 2; draft.components?.some((c) => c.name === name); n += 1) name = `${stem}${n}`;
      const copy = copyTree(block.nodes, block.rootId, () => context.ids.next());
      component = {
        id: context.ids.next(),
        name,
        rootId: copy.rootId,
        nodes: copy.nodes,
        logic: { hooks: [], blocks: [] },
        props: [],
        origin: block.key,
      };
      (draft.components ??= []).push(component);
      component = componentOf(draft, component.id);
    }
    insertInstance(ownerId, parentId, index, component.id, onCreated)(draft, context);
  };

const propBinding = (name: string): PropValue => ({ type: 'binding', source: 'prop', path: name });
const isBoundTo = (value: PropValue | undefined, name: string): boolean =>
  value?.type === 'binding' && value.source === 'prop' && value.path === name;

function propType(value: PropValue | undefined): ComponentProp['type'] {
  if (value?.type === 'literal') {
    const type = typeof value.value;
    if (type === 'string' || type === 'number' || type === 'boolean') return type;
  }
  if (value?.type === 'string') return 'string';
  return value?.type === 'binding' && value.source === 'handler' ? 'function' : 'unknown';
}

/** Makes a prop of a node inside the component a prop of the component itself. */
export const exposeProp =
  (componentId: string, nodeId: string, propName: string, name: string): Command =>
  (draft) => {
    const component = componentOf(draft, componentId);
    const node = component.nodes[nodeId];
    if (node?.kind !== 'component') throw new RnjbError('RNJB-601', { nodeId });
    if (!isResultName(name) || component.props.some((prop) => prop.name === name)) {
      throw invalid('name', name);
    }
    const current = node.props[propName];
    component.props.push({ name, type: propType(current) });
    if (current) {
      for (const instance of instanceNodes(draft, componentId)) {
        const copy = JSON.parse(JSON.stringify(current)) as PropValue;
        // A text is the instance's own: each one gets a key of its own, with the same text.
        if (copy.type === 'string') {
          const text = draft.strings[copy.key];
          const key = `${instance.id}.${name}`;
          if (key !== copy.key && text !== undefined) draft.strings[key] = text;
          copy.key = key;
        }
        instance.props[name] = copy;
      }
    }
    node.props[propName] = propBinding(name);
  };

/** The reverse of `exposeProp`: the node gets back the value the first instance had. */
export const unexposeProp =
  (componentId: string, name: string): Command =>
  (draft) => {
    const component = componentOf(draft, componentId);
    if (!component.props.some((prop) => prop.name === name)) throw invalid('prop', name);
    const instances = instanceNodes(draft, componentId);
    const value = instances[0]?.props[name];
    for (const node of Object.values(component.nodes)) {
      if (node.kind !== 'component') continue;
      for (const [prop, bound] of Object.entries(node.props)) {
        if (!isBoundTo(bound, name)) continue;
        if (value) node.props[prop] = JSON.parse(JSON.stringify(value)) as PropValue;
        else delete node.props[prop];
      }
    }
    component.props = component.props.filter((prop) => prop.name !== name);
    for (const instance of instances) delete instance.props[name];
  };

export const renameComponent =
  (componentId: string, name: string): Command =>
  (draft) => {
    const component = componentOf(draft, componentId);
    checkComponentName(draft, name, componentId);
    component.name = name;
  };

export const renameComponentProp =
  (componentId: string, from: string, to: string): Command =>
  (draft) => {
    const component = componentOf(draft, componentId);
    const prop = component.props.find((candidate) => candidate.name === from);
    if (!prop) throw invalid('prop', from);
    if (from === to) return;
    if (!isResultName(to) || component.props.some((candidate) => candidate.name === to)) {
      throw invalid('name', to);
    }
    prop.name = to;
    for (const node of Object.values(component.nodes)) {
      if (node.kind !== 'component') continue;
      for (const bound of Object.values(node.props)) {
        if (bound.type === 'binding' && bound.source === 'prop' && bound.path === from) {
          bound.path = to;
        }
      }
    }
    const word = new RegExp(`(?<![\\w$.])${escapeRegExp(from)}\\b`, 'g');
    const rename = (text: string) => text.replace(word, to);
    for (const hook of component.logic.hooks) {
      for (const [key, value] of Object.entries(hook.bindings)) hook.bindings[key] = rename(value);
      if (hook.body) hook.body.source = rename(hook.body.source);
    }
    for (const block of component.logic.blocks) block.source = rename(block.source);
    for (const node of Object.values(component.nodes)) {
      if (node.kind === 'code') node.code.source = rename(node.code.source);
      else {
        for (const value of Object.values(node.props)) {
          if (value.type === 'expression') value.code = rename(value.code);
        }
      }
    }
    for (const instance of instanceNodes(draft, componentId)) {
      const value = instance.props[from];
      if (value === undefined) continue;
      delete instance.props[from];
      instance.props[to] = value;
    }
  };

export const setComponentShared =
  (componentId: string, shared: boolean): Command =>
  (draft) => {
    componentOf(draft, componentId).shared = shared;
  };

/** Replaces an instance by a copy of the component's nodes, with the instance's prop values. */
export const detachInstance =
  (ownerId: string, nodeId: string): Command =>
  (draft, context) => {
    const screen = screenOf(draft, ownerId);
    const instance = screen.nodes[nodeId];
    if (instance?.kind !== 'component' || !instance.instanceOf) {
      throw new RnjbError('RNJB-601', { nodeId });
    }
    const component = componentOf(draft, instance.instanceOf);
    // Its hooks and blocks would be lost: the user moves them to the screen first.
    if (component.logic.hooks.length > 0 || component.logic.blocks.length > 0) {
      throw invalid('logic', component.name);
    }
    const copy = copyTree(
      JSON.parse(JSON.stringify(component.nodes)) as Record<string, DocumentNode>,
      component.rootId,
      () => context.ids.next(),
    );
    for (const node of Object.values(copy.nodes)) {
      if (node.kind !== 'component') continue;
      for (const [prop, bound] of Object.entries(node.props)) {
        if (bound.type !== 'binding' || bound.source !== 'prop') continue;
        const value = instance.props[bound.path];
        if (value) node.props[prop] = JSON.parse(JSON.stringify(value)) as PropValue;
        else delete node.props[prop];
      }
    }
    const root = copy.nodes[copy.rootId] as DocumentNode;
    if (root.kind === 'component') {
      root.layout = JSON.parse(JSON.stringify(instance.layout)) as ComponentNode['layout'];
      root.spacing = JSON.parse(JSON.stringify(instance.spacing)) as ComponentNode['spacing'];
      if (instance.slot) root.slot = instance.slot;
      else delete root.slot;
      if (instance.name) root.name = instance.name;
    }
    const parent = parentOfNode(screen, nodeId);
    if (parent) parent.children = parent.children.map((id) => (id === nodeId ? copy.rootId : id));
    delete screen.nodes[nodeId];
    Object.assign(screen.nodes, copy.nodes);
    for (const connection of draft.connections) {
      if (connection.fromScreenId === ownerId && connection.triggerNodeId === nodeId) {
        connection.triggerNodeId = copy.rootId;
      }
    }
  };

export const removeComponent =
  (componentId: string): Command =>
  (draft) => {
    componentOf(draft, componentId);
    if (instancesOf(draft as RnjbDocument, componentId).length > 0) {
      throw invalid('component', componentId);
    }
    draft.components = draft.components?.filter((component) => component.id !== componentId);
  };

/** Moves a hook between owners; it must not be tied to the others (RNJB-603). */
export const moveHookToOwner =
  (fromOwnerId: string, hookId: string, toOwnerId: string): Command =>
  (draft) => {
    const from = ownerOf(draft, fromOwnerId);
    const to = ownerOf(draft, toOwnerId);
    const hook = from.logic.hooks.find((candidate) => candidate.id === hookId);
    if (!hook) throw new RnjbError('RNJB-608', { kind: 'hook', id: hookId });
    if (from === to) return;
    if (
      hook.dependencies.length > 0 ||
      from.logic.hooks.some((h) => h.dependencies.includes(hookId))
    ) {
      throw new RnjbError('RNJB-603', { hookId });
    }
    // The source would keep reading names that no longer exist there.
    const names = hookNames(from, hookId);
    const others = from.logic.hooks.filter((candidate) => candidate.id !== hookId);
    const texts = [
      ...Object.values(from.nodes).flatMap((node) =>
        node.kind === 'code'
          ? [node.code.source]
          : Object.values(node.props).flatMap((value) =>
              value.type === 'expression'
                ? [value.code]
                : value.type === 'binding'
                  ? [value.path]
                  : [],
            ),
      ),
      ...from.logic.blocks.map((block) => block.source),
      ...others.flatMap((other) => [...hookArguments(other), other.body?.source ?? '']),
    ];
    if (names.some((name) => texts.some((text) => readsName(text, name)))) {
      throw new RnjbError('RNJB-603', { hookId });
    }
    from.logic.hooks = others;
    to.logic.hooks.push(hook);
  };
