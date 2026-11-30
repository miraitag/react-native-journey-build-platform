import { toast } from 'sonner';
import {
  createComponent,
  detachInstance,
  duplicateNodes,
  exposeProp,
  extractFragment,
  instancesOf,
  moveScreenOnBoard,
  renameComponent,
  setComponentShared,
  unwrapNode,
  withStrings,
  type Command,
  type NodeFragment,
  type Screen,
  parentNodeOf,
} from '@rnjb/core';
import { currentTranslator } from '../app/preferences.ts';
import { reportError } from '../app/report-error.ts';
import { canEdit, useTabs, type DocumentTab } from '../app/tabs-store.ts';
import { useLibraries } from '../services/library-store.ts';
import { moveNodeCommand, pasteCommand, wrapCommand } from './insert-component.ts';
import { trashNode } from '../app/trash.ts';
import { screenOrComponent, suggestedComponentName } from './component-frames.ts';
import { useComponentDialog } from './component-dialog.ts';
import { navigateSelection, selectionOf, type SelectionMove } from './selection.ts';

export { selectionOf };

/**
 * Node clipboard shared by every tab of this window, so nodes can be copied between screens,
 * tabs and journeys (§10.3).
 * shortcut: lives in memory, so it does not reach another browser window; move it to
 * `navigator.clipboard` as JSON if that is needed.
 */
let clipboard: NodeFragment | undefined;

function editing(tabId: string): { tab: DocumentTab; screen: Screen } | undefined {
  const tab = useTabs.getState().tabs.find((candidate) => candidate.id === tabId);
  const screen = tab?.document && screenOrComponent(tab.document, tab.view.selectedScreenId);
  return tab && screen && canEdit(tab) ? { tab, screen } : undefined;
}

/** Like `editing`, but read-only tabs can still move their selection. */
function viewing(tabId: string): { tab: DocumentTab; screen: Screen } | undefined {
  const tab = useTabs.getState().tabs.find((candidate) => candidate.id === tabId);
  const screen = tab?.document && screenOrComponent(tab.document, tab.view.selectedScreenId);
  return tab && screen ? { tab, screen } : undefined;
}

const select = (tabId: string, ids: readonly string[]) =>
  useTabs.getState().updateView(tabId, { selectedNodeId: ids[0], extraNodeIds: ids.slice(1) });

/** Runs a command and reports a refused one, never throwing at the keyboard handler. */
function apply(tabId: string, command: Command) {
  try {
    useTabs.getState().apply(tabId, command);
  } catch (error) {
    reportError(error);
  }
}

export function copySelection(tabId: string): boolean {
  const current = editing(tabId);
  if (!current) return false;
  const fragment = extractFragment(current.screen, selectionOf(current.tab.view));
  if (!fragment) return false;
  clipboard = withStrings(fragment, current.tab.document?.strings ?? {});
  toast.success(
    currentTranslator().t('editor.nodes.copied', { count: String(fragment.rootIds.length) }),
  );
  return true;
}

export function pasteClipboard(tabId: string): boolean {
  const current = editing(tabId);
  if (!current || !clipboard) return false;
  const packs = useLibraries.getState().packs;
  const command = pasteCommand(
    current.screen,
    packs,
    clipboard,
    current.tab.view.selectedNodeId,
    (ids) => select(tabId, ids),
  );
  if (command) apply(tabId, command);
  else toast.error(currentTranslator().t('editor.catalog.cannotNest'));
  return true;
}

export function duplicateSelection(tabId: string): boolean {
  const current = editing(tabId);
  const ids = current ? selectionOf(current.tab.view) : [];
  if (!current || ids.length === 0) return false;
  // A slot holds one component: its copy would have nowhere to go.
  if (ids.some((id) => (current.screen.nodes[id] as { slot?: unknown } | undefined)?.slot)) {
    toast.error(currentTranslator().t('editor.catalog.cannotNest'));
    return true;
  }
  apply(
    tabId,
    duplicateNodes(current.screen.id, ids, (created) => select(tabId, created)),
  );
  return true;
}

export function wrapSelection(tabId: string): boolean {
  const current = editing(tabId);
  const fragment = current && extractFragment(current.screen, selectionOf(current.tab.view));
  if (!current || !fragment) return false;
  const command = wrapCommand(
    current.screen,
    useLibraries.getState().packs,
    fragment.rootIds,
    (id) => select(tabId, [id]),
  );
  if (command) apply(tabId, command);
  else toast.error(currentTranslator().t('editor.catalog.cannotNest'));
  return true;
}

/** Moves the selected node one place up or down among its siblings, if the rules allow it. */
export function moveSelection(tabId: string, delta: -1 | 1): boolean {
  const current = editing(tabId);
  const nodeId = current?.tab.view.selectedNodeId;
  if (!current || !nodeId || (current.tab.view.extraNodeIds ?? []).length > 0) return false;
  const { screen } = current;
  const siblings = parentNodeOf(screen, nodeId)?.children;
  const sibling = siblings?.[siblings.indexOf(nodeId) + delta];
  if (!sibling) return true;
  const command = moveNodeCommand(
    screen,
    useLibraries.getState().packs,
    nodeId,
    sibling,
    delta < 0 ? 'before' : 'after',
  );
  if (command) apply(tabId, command);
  return true;
}

/** Esc / ⇧Enter, Enter, Tab / ⇧Tab and ⌘A: moves the selection through the tree. */
export function navigate(tabId: string, move: SelectionMove): boolean {
  const current = viewing(tabId);
  const next = current && navigateSelection(current.screen, current.tab.view, move);
  if (!next) return false;
  useTabs.getState().updateView(tabId, next);
  return true;
}

/** Tab / ⇧Tab with no node selected: the next or previous screen of the journey. */
export function selectScreenBy(tabId: string, delta: -1 | 1): boolean {
  const tab = useTabs.getState().tabs.find((candidate) => candidate.id === tabId);
  const screens = tab?.document?.screens ?? [];
  if (!tab || screens.length < 2) return false;
  const index = screens.findIndex((screen) => screen.id === tab.view.selectedScreenId);
  const screen = screens[(index + delta + screens.length) % screens.length];
  useTabs.getState().updateView(tabId, {
    selectedScreenId: screen?.id,
    selectedNodeId: undefined,
    extraNodeIds: [],
    stateId: screen?.states[0]?.id,
  });
  return true;
}

export function cutSelection(tabId: string): boolean {
  const current = editing(tabId);
  const fragment = current && extractFragment(current.screen, selectionOf(current.tab.view));
  if (!current || !fragment || !copySelection(tabId)) return false;
  for (const id of fragment.rootIds) void trashNode(tabId, current.screen.id, id);
  return true;
}

/** ⌘⇧G: the selected container is replaced by its children, which stay selected. */
export function unwrapSelection(tabId: string): boolean {
  const current = editing(tabId);
  const nodeId = current?.tab.view.selectedNodeId;
  if (!current || !nodeId || nodeId === current.screen.rootId) return false;
  apply(
    tabId,
    unwrapNode(current.screen.id, nodeId, (children) => select(tabId, children)),
  );
  return true;
}

/** Arrow keys with a screen (and no node) selected move it on the canvas. */
export function nudgeScreen(tabId: string, dx: number, dy: number): boolean {
  const current = editing(tabId);
  if (!current || current.tab.view.selectedNodeId) return false;
  // A component frame is not on the board: it has no position to move.
  if (!current.tab.document?.screens.some((item) => item.id === current.screen.id)) return false;
  const position = current.tab.document?.board.positions[current.screen.id] ?? { x: 0, y: 0 };
  apply(tabId, moveScreenOnBoard(current.screen.id, { x: position.x + dx, y: position.y + dy }));
  return true;
}

/** What «Crear componente» would take: nodes of a screen, not its root, and no instance among them. */
function creatable(tabId: string): { screenId: string; ids: string[]; name: string } | undefined {
  const current = editing(tabId);
  const ids = current ? selectionOf(current.tab.view) : [];
  if (!current || ids.length === 0) return undefined;
  const { screen } = current;
  if (!current.tab.document?.screens.some((item) => item.id === screen.id)) return undefined;
  if (ids.includes(screen.rootId)) return undefined;
  const fragment = extractFragment(screen, ids);
  if (
    !fragment ||
    Object.values(fragment.nodes).some((node) => node.kind === 'component' && node.instanceOf)
  ) {
    return undefined;
  }
  const first = screen.nodes[ids[0] as string];
  const name = first?.kind === 'component' ? (first.name ?? first.ref.component) : '';
  return { screenId: screen.id, ids, name: suggestedComponentName(name) };
}

export const canCreateComponent = (tabId: string): boolean => creatable(tabId) !== undefined;

/** «Crear componente»: asks for the name, then `createComponent` turns the selection into one. */
export function createComponentFromSelection(tabId: string): boolean {
  const target = creatable(tabId);
  if (!target) {
    if (editing(tabId)) toast.error(currentTranslator().t('editor.components.cannotCreate'));
    return false;
  }
  useComponentDialog.getState().ask({ kind: 'create', tabId, ...target });
  return true;
}

/** A component with this name and no instances has no frame: the user cannot see why it is taken. */
function hiddenName(tabId: string, name: string, exceptId?: string): boolean {
  const document = useTabs.getState().tabs.find((tab) => tab.id === tabId)?.document;
  const taken = document?.components?.some(
    (component) =>
      component.name === name &&
      component.id !== exceptId &&
      instancesOf(document, component.id).length === 0,
  );
  if (taken) toast.error(currentTranslator().t('editor.components.hiddenName'));
  return taken === true;
}

/** «Renombrar componente»: asks for the new name, prefilled with the current one. */
export function renameComponentFromFrame(tabId: string, componentId: string): void {
  const name = useTabs
    .getState()
    .tabs.find((tab) => tab.id === tabId)
    ?.document?.components?.find((component) => component.id === componentId)?.name;
  if (name !== undefined)
    useComponentDialog.getState().ask({ kind: 'rename', tabId, componentId, name });
}

/** Runs the confirmed dialog of `renameComponentFromFrame`; `false` when it was refused. */
export function confirmRenameComponent(tabId: string, componentId: string, name: string): boolean {
  if (hiddenName(tabId, name, componentId)) return false;
  try {
    useTabs.getState().apply(tabId, renameComponent(componentId, name));
  } catch (error) {
    reportError(error);
    return false;
  }
  toast.success(currentTranslator().t('editor.components.renamed', { name }));
  return true;
}

/** «Usar como general»: marks the component, or not. */
export function toggleComponentShared(tabId: string, componentId: string, shared: boolean): void {
  const name = useTabs
    .getState()
    .tabs.find((tab) => tab.id === tabId)
    ?.document?.components?.find((component) => component.id === componentId)?.name;
  apply(tabId, setComponentShared(componentId, shared));
  toast.success(
    currentTranslator().t(shared ? 'editor.components.sharedOn' : 'editor.components.sharedOff', {
      name: name ?? '',
    }),
  );
}

/** Runs the confirmed dialog of `createComponentFromSelection`; `false` when it was refused. */
export function confirmCreateComponent(
  tabId: string,
  screenId: string,
  ids: string[],
  name: string,
): boolean {
  if (hiddenName(tabId, name)) return false;
  try {
    useTabs.getState().apply(
      tabId,
      createComponent(screenId, ids, name, (_componentId, instanceId) =>
        select(tabId, [instanceId]),
      ),
    );
  } catch (error) {
    reportError(error);
    return false;
  }
  toast.success(currentTranslator().t('editor.components.created', { name }));
  return true;
}

/** The selected node when it is an instance of a component. */
function selectedInstance(tabId: string) {
  const current = editing(tabId);
  const id = current?.tab.view.selectedNodeId;
  const node = id ? current?.screen.nodes[id] : undefined;
  return current && node?.kind === 'component' && node.instanceOf
    ? { screenId: current.screen.id, node, document: current.tab.document }
    : undefined;
}

export const canDetachInstance = (tabId: string): boolean => selectedInstance(tabId) !== undefined;

/** «Separar del componente»: the instance becomes a copy of the component's nodes. */
export function detachSelection(tabId: string): boolean {
  const target = selectedInstance(tabId);
  if (!target) return false;
  const name = target.document?.components?.find((c) => c.id === target.node.instanceOf)?.name;
  try {
    useTabs.getState().apply(tabId, detachInstance(target.screenId, target.node.id));
  } catch (error) {
    reportError(error);
    return true;
  }
  select(tabId, []);
  toast.success(currentTranslator().t('editor.components.detached', { name: name ?? '' }));
  return true;
}

/** Runs the confirmed dialog of «Hacer prop del componente». */
export function confirmExposeProp(
  tabId: string,
  componentId: string,
  nodeId: string,
  propName: string,
  name: string,
): boolean {
  try {
    useTabs.getState().apply(tabId, exposeProp(componentId, nodeId, propName, name));
    return true;
  } catch (error) {
    reportError(error);
    return false;
  }
}
