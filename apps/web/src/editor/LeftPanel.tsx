import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import {
  Anchor,
  Blocks,
  GripVertical,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  FileCode2,
  CornerDownRight,
  Database,
  Flag,
  Layers,
  LayoutGrid,
  Link2,
  ListChecks,
  ListIndentDecrease,
  ListIndentIncrease,
  Workflow,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  addScreen,
  duplicateScreen,
  flowTree,
  moveHookTo,
  removeHook,
  updateHook,
  hookVariables,
  isEffectUsage,
  nestScreen,
  reorderScreen,
  type FlowRow,
  renameScreen,
  setInitialScreen,
  type Command,
  type DocumentNode,
  type DropPosition,
  type RnjbDocument,
  type Screen,
  type TrashItem,
} from '@rnjb/core';
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  WithTooltip,
  cx,
} from '@rnjb/ui';
import type { MessageKey } from '@rnjb/i18n';
import { useT } from '../app/preferences.ts';
import {
  deleteForever,
  remainingLabel,
  restoreItem,
  trashScreen,
  useDocumentTrash,
  useNow,
} from '../app/trash.ts';
import { flattenTree } from './Board.tsx';
import { FRAME_HEIGHT, FRAME_WIDTH } from './board-geometry.ts';
import { defaultProfile } from '@rnjb/profiles';
import { BlocksPanel } from './BlocksPanel.tsx';
import { RenameInput } from './CommitInput.tsx';
import { textPropOf } from './text-edit.ts';
import { useService } from '../services/service-store.ts';
import { hasLayout } from './layout.ts';
import { CatalogPanel } from './CatalogPanel.tsx';
import { DataPanel, FormsPanel } from './DataForms.tsx';
import { LogicPanel } from './LogicPanel.tsx';
import { layerLinks, type LayerLink } from './layer-links.ts';
import { useCodePreview, useHookFocus } from '../services/hooks-store.ts';
import { KindMark, type Kind } from './kinds.tsx';
import { HooksPanel } from './HooksPanel.tsx';
import { CodePreviewDialog } from './CodePreview.tsx';
import type { DraggedComponent } from './insert-component.ts';
const PANELS: { id: string; key: MessageKey; icon: ReactNode }[] = [
  { id: 'catalog', key: 'editor.panels.catalog', icon: <Package size={15} /> },
  { id: 'blocks', key: 'editor.panels.blocks', icon: <Blocks size={15} /> },
  { id: 'layers', key: 'editor.panels.layers', icon: <Layers size={15} /> },
  { id: 'screens', key: 'editor.panels.screens', icon: <LayoutGrid size={15} /> },
  { id: 'forms', key: 'editor.panels.forms', icon: <ListChecks size={15} /> },
  { id: 'logic', key: 'editor.panels.logic', icon: <Workflow size={15} /> },
  { id: 'hooks', key: 'editor.panels.hooks', icon: <Anchor size={15} /> },
  { id: 'data', key: 'editor.panels.data', icon: <Database size={15} /> },
  { id: 'trash', key: 'editor.panels.trash', icon: <Trash2 size={15} /> },
];

interface LeftPanelProps {
  tabId: string;
  editable: boolean;
  document: RnjbDocument;
  panel: string;
  onPanelChange: (panel: string) => void;
  screen: Screen | undefined;
  selectedNodeId: string | undefined;
  extraNodeIds?: readonly string[] | undefined;
  onSelect: (screenId: string, nodeId?: string, additive?: boolean) => void;
  onRun: (command: Command) => void;
  /** Absent when the document is read-only or no screen is selected. */
  onInsertComponent?: ((item: DraggedComponent, targetNodeId?: string) => void) | undefined;
  /** Layers reorder; absent when the document is read-only. */
  onMoveNode?: ((nodeId: string, targetId: string, position: DropPosition) => void) | undefined;
  canMoveNode?: ((nodeId: string, targetId: string, position: DropPosition) => boolean) | undefined;
  trashHours: number;
}

export function LeftPanel({
  tabId,
  editable,
  document,
  panel,
  onPanelChange,
  screen,
  selectedNodeId,
  extraNodeIds,
  onSelect,
  onRun,
  onInsertComponent,
  onMoveNode,
  canMoveNode,
  trashHours,
}: LeftPanelProps) {
  const i18n = useT();
  const layoutFirst = useService((state) => state.layoutFirst);
  const current = PANELS.find((candidate) => candidate.id === panel) ?? PANELS[3];
  return (
    <>
      <CodePreviewDialog document={document} screen={screen} />
      <Tabs value={panel} onValueChange={onPanelChange} className="flex h-full min-h-0 flex-col">
        <TabsList
          label={i18n.t('editor.panels.left')}
          className="h-9 shrink-0 border-b border-line-subtle px-1"
        >
          {PANELS.map(({ id, key, icon }) => (
            <WithTooltip key={id} label={i18n.t(key)}>
              <span className="flex min-w-0 flex-1" data-tour={`panel-${id}`}>
                <TabsTrigger value={id} className="w-full justify-center px-0">
                  <span aria-hidden>{icon}</span>
                  <span className="sr-only">{i18n.t(key)}</span>
                </TabsTrigger>
              </span>
            </WithTooltip>
          ))}
        </TabsList>
        <h2 className="shrink-0 px-3 pt-3 pb-1 text-2xs font-semibold tracking-wide text-fg-subtle uppercase">
          {i18n.t(current?.key ?? 'editor.panels.screens')}
        </h2>
        <div className="min-h-0 flex-1 overflow-auto">
          <TabsContent value="catalog">
            <CatalogPanel
              libraries={document.libraries}
              needsLayout={layoutFirst && screen !== undefined && !hasLayout(screen)}
              onAdd={
                onInsertComponent && screen
                  ? (item) => onInsertComponent(item, selectedNodeId)
                  : undefined
              }
            />
          </TabsContent>
          <TabsContent value="blocks">
            <BlocksPanel
              document={document}
              screen={screen}
              selection={selectedNodeId ? [selectedNodeId, ...(extraNodeIds ?? [])] : []}
              onAdd={
                onInsertComponent && screen
                  ? (item) => onInsertComponent(item, selectedNodeId)
                  : undefined
              }
            />
          </TabsContent>
          <TabsContent value="layers">
            {screen ? (
              <LayerTree
                document={document}
                onPanelChange={onPanelChange}
                onRun={onRun}
                screen={screen}
                strings={document.strings}
                selectedNodeId={selectedNodeId}
                extraNodeIds={extraNodeIds}
                onSelect={onSelect}
                onMoveNode={onMoveNode}
                canMoveNode={canMoveNode}
              />
            ) : (
              <EmptyState title={i18n.t('editor.layers.emptyTitle')}>
                {i18n.t('editor.layers.emptyBody')}
              </EmptyState>
            )}
          </TabsContent>
          <TabsContent value="screens">
            <ScreenList
              tabId={tabId}
              editable={editable}
              document={document}
              selectedScreenId={screen?.id}
              onSelect={onSelect}
              onRun={onRun}
            />
          </TabsContent>
          <TabsContent value="forms">
            <FormsPanel
              document={document}
              editable={editable}
              screenId={screen?.id}
              onRun={onRun}
            />
          </TabsContent>
          <TabsContent value="logic">
            <LogicPanel
              document={document}
              screen={screen}
              editable={editable}
              onRun={onRun}
              onSelectNode={(nodeId) => screen && onSelect(screen.id, nodeId)}
            />
          </TabsContent>
          <TabsContent value="hooks">
            <HooksPanel
              document={document}
              screen={screen}
              editable={editable}
              onRun={onRun}
              onShowHook={(screenId) => {
                if (screenId !== screen?.id) onSelect(screenId);
                onPanelChange('logic');
              }}
            />
          </TabsContent>
          <TabsContent value="data">
            <DataPanel document={document} editable={editable} onRun={onRun} />
          </TabsContent>
          <TabsContent value="trash">
            <DocumentTrash
              tabId={tabId}
              editable={editable}
              document={document}
              trashHours={trashHours}
            />
          </TabsContent>
        </div>
      </Tabs>
    </>
  );
}

/** Indent per flow level, in px. */
const INDENT = 14;

const rowClass = (selected: boolean, size: 'md' | 'sm' = 'md') =>
  cx(
    'flex w-full items-center gap-2 rounded-md px-2 text-left',
    size === 'md' ? 'min-h-7 py-1 text-sm' : 'h-6 font-mono text-2xs',
    selected ? 'bg-accent-subtle text-accent-fg' : 'text-fg hover:bg-hover',
  );

function ScreenList({
  tabId,
  editable,
  document,
  selectedScreenId,
  onSelect,
  onRun,
}: {
  tabId: string;
  editable: boolean;
  document: RnjbDocument;
  selectedScreenId: string | undefined;
  onSelect: (screenId: string) => void;
  onRun: (command: Command) => void;
}) {
  const i18n = useT();
  const [renaming, setRenaming] = useState<string>();
  const [dragId, setDragId] = useState<string>();
  const [hover, setHover] = useState<{
    key: string;
    index: number;
    position: DropPosition;
    depth: number;
  }>();
  const rows = flowTree(document);
  const byId = new Map(document.screens.map((screen) => [screen.id, screen]));
  const endDrag = () => {
    setDragId(undefined);
    setHover(undefined);
  };
  /**
   * Inside a row: that screen navigates to the dragged one. Before / after: under the row's
   * ancestor at `depth` (as the drop line shows), and at the top level the screen order follows
   * the drop. One command, one undo step.
   */
  const dropOn = (dragged: string, index: number, position: DropPosition, depth: number) => {
    const row = rows[index];
    if (!row) return;
    if (position === 'inside') return onRun(nestScreen(dragged, row.screenId));
    const parent = depth === 0 ? undefined : ancestorAt(rows, index, depth - 1);
    const anchor = row.depth === 0 ? row.screenId : ancestorAt(rows, index, 0);
    const order = document.screens.map((screen) => screen.id).filter((id) => id !== dragged);
    const at =
      (anchor && order.includes(anchor) ? order.indexOf(anchor) : order.length - 1) +
      (position === 'before' && row.depth === 0 ? 0 : 1);
    onRun((draft, context) => {
      nestScreen(dragged, parent)(draft, context);
      if (!parent) reorderScreen(dragged, at)(draft, context);
    });
  };
  /** Where a drag over row `index` lands; the initial screen only moves along the top level. */
  const dropAt = (event: DragEvent<HTMLElement>, index: number) => {
    const row = rows[index];
    const position = dropPositionAt(event);
    if (!row || !dragId) return undefined;
    const initial = dragId === document.board.initialScreenId;
    if (position === 'inside') return initial ? undefined : { position, depth: row.depth + 1 };
    if (initial) return { position, depth: 0 };
    // Below a row the pointer's x picks the level, so dragging left takes the screen out.
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left - 8;
    const depth =
      position === 'after' ? Math.max(0, Math.min(row.depth, Math.round(x / INDENT))) : row.depth;
    return { position, depth };
  };
  const create = () => {
    const base =
      document.screens.find((candidate) => candidate.id === selectedScreenId) ??
      document.screens[0];
    const root = base?.nodes[base.rootId];
    const ref =
      root?.kind === 'component'
        ? root.ref
        : { package: 'react-native', component: 'View', version: '*' };
    const right = Math.max(
      -120 - FRAME_WIDTH,
      ...document.screens.map((screen) => document.board.positions[screen.id]?.x ?? 0),
    );
    onRun(
      addScreen(
        {
          name: i18n.t('editor.screens.newName', { n: String(document.screens.length + 1) }),
          root: ref,
          position: { x: right + FRAME_WIDTH + 120, y: 0 },
          initialStates: defaultProfile.conventions.initialStates,
        },
        onSelect,
      ),
    );
  };
  const header = editable && (
    <div className="px-2 pb-1.5">
      <Button size="sm" variant="secondary" className="w-full" onClick={create}>
        <Plus size={13} aria-hidden />
        {i18n.t('editor.screens.add')}
      </Button>
    </div>
  );
  if (document.screens.length === 0) {
    return (
      <>
        {header}
        <EmptyState title={i18n.t('editor.screens.emptyTitle')}>
          {i18n.t('editor.screens.emptyBody')}
        </EmptyState>
      </>
    );
  }
  return (
    <>
      {header}
      <ul
        aria-label={i18n.t('editor.screens.flow')}
        className="flex min-h-full flex-col gap-px px-1.5 pb-2"
      >
        {rows.map((row, index) => {
          const screen = byId.get(row.screenId);
          if (!screen) return null;
          const key = `${row.parentId ?? 'top'}/${row.screenId}/${index}`;
          const guides = Array.from({ length: row.depth }, (_, level) => (
            <span
              key={level}
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-px bg-line-subtle"
              style={{ left: 15 + level * INDENT }}
            />
          ));
          const indent = { paddingLeft: 8 + row.depth * INDENT };
          if (row.reference) {
            return (
              <li key={key} className="relative">
                {guides}
                <button
                  type="button"
                  title={i18n.t('editor.screens.reference', { screen: screen.name })}
                  onClick={() => onSelect(screen.id)}
                  style={indent}
                  className={cx(rowClass(false), 'text-fg-muted')}
                >
                  <Link2 size={12} aria-hidden className="shrink-0 text-fg-subtle" />
                  <span className="flex min-w-0 flex-1 flex-col leading-tight">
                    <span className="truncate">{screen.name}</span>
                    {row.trigger && (
                      <span className="truncate text-2xs text-fg-subtle">
                        {i18n.t('editor.screens.via', { trigger: row.trigger })}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          }
          const initial = document.board.initialScreenId === screen.id;
          if (renaming === screen.id) {
            return (
              <li key={key} style={indent}>
                <RenameInput
                  initial={screen.name}
                  label={i18n.t('editor.screens.rename')}
                  onDone={(name) => {
                    setRenaming(undefined);
                    if (name && name !== screen.name) onRun(renameScreen(screen.id, name));
                  }}
                />
              </li>
            );
          }
          const parent = row.parentId ? byId.get(row.parentId) : undefined;
          const previous = previousSibling(rows, index);
          const over = hover?.key === key ? hover : undefined;
          // The screen the drop line would nest into, outlined so the landing level is visible.
          const target =
            hover && hover.position !== 'inside' && hover.depth > 0
              ? ancestorAt(rows, hover.index, hover.depth - 1)
              : undefined;
          return (
            <li
              key={key}
              className={cx(
                'group relative rounded-md',
                dragId === screen.id && 'opacity-50',
                over?.position === 'inside' &&
                  'bg-accent-subtle shadow-[inset_0_0_0_1.5px_var(--selection-color)]',
                target === screen.id &&
                  !row.reference &&
                  'shadow-[inset_0_0_0_1px_var(--selection-color)]',
              )}
              draggable={editable}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                // Firefox does not start a drag without data.
                event.dataTransfer.setData('text/plain', screen.id);
                // A small chip beside the pointer instead of the whole row, so the drop line
                // and the rows under the pointer stay in sight.
                const chip = window.document.createElement('div');
                chip.textContent = screen.name;
                chip.style.cssText =
                  'position:fixed;top:-100px;left:0;max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:2px 8px;border-radius:999px;font:500 11px system-ui;color:#fff;background:var(--selection-color)';
                window.document.body.append(chip);
                event.dataTransfer.setDragImage(chip, -16, -14);
                setTimeout(() => chip.remove());
                setDragId(screen.id);
              }}
              onDragEnd={endDrag}
              onDragOver={(event) => {
                if (!dragId || dragId === screen.id) return;
                const drop = dropAt(event, index);
                if (!drop) return setHover(undefined);
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setHover((current) =>
                  current?.key === key &&
                  current.position === drop.position &&
                  current.depth === drop.depth
                    ? current
                    : { key, index, ...drop },
                );
              }}
              onDragLeave={() => setHover(undefined)}
              onDrop={(event) => {
                event.preventDefault();
                const drop = dragId && dragId !== screen.id ? dropAt(event, index) : undefined;
                if (dragId && drop) dropOn(dragId, index, drop.position, drop.depth);
                endDrag();
              }}
            >
              {guides}
              {over && over.position !== 'inside' && (
                // The drop line starts at the level the screen lands on, as in design tools.
                <span
                  aria-hidden
                  className={cx(
                    'pointer-events-none absolute right-1 z-10 h-0.5 rounded-full bg-[var(--selection-color)]',
                    over.position === 'before' ? '-top-px' : '-bottom-px',
                  )}
                  style={{ left: 8 + over.depth * INDENT }}
                >
                  <span className="absolute -top-[3px] -left-1 size-2 rounded-full border-2 border-[var(--selection-color)] bg-panel" />
                </span>
              )}
              <button
                type="button"
                aria-current={screen.id === selectedScreenId || undefined}
                onClick={() => onSelect(screen.id)}
                onDoubleClick={() => editable && setRenaming(screen.id)}
                style={indent}
                className={cx(rowClass(screen.id === selectedScreenId), editable && 'pr-8')}
              >
                {row.depth > 0 && (
                  <CornerDownRight size={12} aria-hidden className="shrink-0 text-fg-subtle" />
                )}
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="truncate">{screen.name}</span>
                  {row.trigger && (
                    <span className="truncate text-2xs text-fg-subtle">
                      {i18n.t('editor.screens.via', { trigger: row.trigger })}
                    </span>
                  )}
                </span>
                {initial && <Badge tone="accent">{i18n.t('editor.screens.initial')}</Badge>}
              </button>
              {editable && (
                <Menu>
                  <MenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={i18n.t('editor.screens.actions', { screen: screen.name })}
                      className="absolute top-0.5 right-1 inline-flex size-6 items-center justify-center rounded-md text-fg-muted opacity-0 group-hover:opacity-100 hover:bg-active hover:text-fg focus-visible:opacity-100 data-[state=open]:opacity-100"
                    >
                      <MoreHorizontal size={14} aria-hidden />
                    </button>
                  </MenuTrigger>
                  <MenuContent align="end">
                    <MenuItem icon={<Pencil size={14} />} onSelect={() => setRenaming(screen.id)}>
                      {i18n.t('editor.screens.rename')}
                    </MenuItem>
                    <MenuItem
                      icon={<Copy size={14} />}
                      onSelect={() => {
                        const at = document.board.positions[screen.id] ?? { x: 0, y: 0 };
                        onRun(
                          duplicateScreen(
                            screen.id,
                            i18n.t('editor.screens.copyName', { screen: screen.name }),
                            { x: at.x + FRAME_WIDTH + 120, y: at.y + FRAME_HEIGHT + 120 },
                            onSelect,
                          ),
                        );
                      }}
                    >
                      {i18n.t('editor.screens.duplicate')}
                    </MenuItem>
                    <MenuItem
                      icon={<Flag size={14} />}
                      disabled={initial}
                      onSelect={() => onRun(setInitialScreen(screen.id))}
                    >
                      {i18n.t('editor.screens.setInitial')}
                    </MenuItem>
                    <MenuSeparator />
                    {/* Keyboard equivalents of the drag, as in any outliner. */}
                    <MenuItem
                      icon={<ListIndentIncrease size={14} />}
                      disabled={!previous}
                      onSelect={() => previous && onRun(nestScreen(screen.id, previous))}
                    >
                      {i18n.t('editor.screens.nestUnder', {
                        screen: (previous && byId.get(previous)?.name) ?? '…',
                      })}
                    </MenuItem>
                    <MenuItem
                      icon={<ListIndentDecrease size={14} />}
                      disabled={!parent}
                      onSelect={() =>
                        parent && onRun(nestScreen(screen.id, parentOfRow(rows, parent.id)))
                      }
                    >
                      {i18n.t('editor.screens.unnest', { screen: parent?.name ?? '…' })}
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem
                      tone="danger"
                      icon={<Trash2 size={14} />}
                      onSelect={() => void trashScreen(tabId, screen.id)}
                    >
                      {i18n.t('editor.screens.delete')}
                    </MenuItem>
                  </MenuContent>
                </Menu>
              )}
            </li>
          );
        })}
        {dragId && rows.length > 0 && (
          // Room below the list: dropping here leaves the screen at the top level, last.
          <li
            aria-hidden
            className="min-h-16 flex-1"
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              const index = rows.length - 1;
              const last = rows[index]!;
              const key = `${last.parentId ?? 'top'}/${last.screenId}/${index}`;
              setHover((current) =>
                current?.key === key && current.position === 'after' && current.depth === 0
                  ? current
                  : { key, index, position: 'after', depth: 0 },
              );
            }}
            onDrop={(event) => {
              event.preventDefault();
              dropOn(dragId, rows.length - 1, 'after', 0);
              endDrag();
            }}
          />
        )}
      </ul>
      {editable && document.screens.length > 1 && !dragId && (
        <p className="px-3 pb-2 text-2xs text-fg-subtle">{i18n.t('editor.screens.flowHint')}</p>
      )}
    </>
  );
}

/** The previous screen at the same level under the same parent: where "nest under" goes. */
function previousSibling(rows: readonly FlowRow[], index: number): string | undefined {
  const row = rows[index];
  for (let at = index - 1; at >= 0; at -= 1) {
    const candidate = rows[at];
    if (!row || !candidate || candidate.depth < row.depth) return undefined;
    if (candidate.depth === row.depth && !candidate.reference) return candidate.screenId;
  }
  return undefined;
}

/** The screen of the nearest row above `index` at `depth`: the row's ancestor at that level. */
function ancestorAt(rows: readonly FlowRow[], index: number, depth: number): string | undefined {
  for (let at = index; at >= 0; at -= 1) {
    if (rows[at]?.depth === depth) return rows[at]?.screenId;
  }
  return undefined;
}

/** The parent of `screenId`'s own (non-reference) row, i.e. one level up. */
const parentOfRow = (rows: readonly FlowRow[], screenId: string): string | undefined =>
  rows.find((row) => row.screenId === screenId && !row.reference)?.parentId;

/** Items already back in the document (e.g. after an undo) are not listed. */
function isPresent(item: TrashItem, document: RnjbDocument): boolean {
  if (item.kind === 'screen') {
    return document.screens.some((screen) => screen.id === item.payload.screen.id);
  }
  if (item.kind === 'node') {
    const screen = document.screens.find((candidate) => candidate.id === item.payload.screenId);
    return Boolean(screen?.nodes[item.payload.nodeId]);
  }
  return false;
}

function DocumentTrash({
  tabId,
  editable,
  document,
  trashHours,
}: {
  tabId: string;
  editable: boolean;
  document: RnjbDocument;
  trashHours: number;
}) {
  const i18n = useT();
  const now = useNow();
  const items = useDocumentTrash(tabId).filter((item) => !isPresent(item, document));
  if (items.length === 0) {
    return (
      <EmptyState title={i18n.t('editor.trash.emptyTitle')}>
        {i18n.t('editor.trash.emptyBody', { hours: trashHours })}
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-2 pb-2">
      <ul className="flex flex-col gap-px px-1.5">
        {items.map((item) => (
          <li key={item.id} className="flex h-9 items-center gap-2 rounded-md px-2 hover:bg-hover">
            <div className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-sm">{item.label}</span>
              <span className="truncate text-2xs text-fg-subtle">
                {i18n.t(item.kind === 'screen' ? 'trash.kind.screen' : 'trash.kind.node')} ·{' '}
                {remainingLabel(item, now, i18n)}
              </span>
            </div>
            <IconButton
              size="sm"
              label={i18n.t('trash.restoreNamed', { name: item.label })}
              icon={<RotateCcw size={14} />}
              disabled={!editable}
              onClick={() => void restoreItem(item)}
            />
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        variant="ghost"
        className="mx-3 self-start"
        onClick={() => void deleteForever(items.map((item) => item.id))}
      >
        {i18n.t('trash.empty')}
      </Button>
    </div>
  );
}

/** Pointer in the top quarter of a row = before, bottom quarter = after, otherwise inside. */
function dropPositionAt(event: DragEvent<HTMLElement>): DropPosition {
  const rect = event.currentTarget.getBoundingClientRect();
  const ratio = rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0.5;
  return ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside';
}

type LinkKind = LayerLink['kind'];

/** Icon, color and the panel that edits each kind of link. */
/** The shape and colour of each link (shared with Hooks, Logic, Forms and Data) and the panel that edits it. */
const LINK_STYLE: Record<LinkKind, { kind: Kind; panel?: string }> = {
  form: { kind: 'form', panel: 'forms' },
  handler: { kind: 'effect' },
  state: { kind: 'value' },
  param: { kind: 'value' },
  navigation: { kind: 'nav', panel: 'screens' },
  hook: { kind: 'value', panel: 'logic' },
  model: { kind: 'model', panel: 'data' },
  code: { kind: 'code' },
};
const LINK_ORDER = Object.keys(LINK_STYLE) as LinkKind[];

function linkText(link: LayerLink, t: ReturnType<typeof useT>['t']): string {
  switch (link.kind) {
    case 'form':
      return link.form
        ? t('editor.layers.link.form', { form: link.form, field: link.field })
        : t('editor.layers.link.formBinding', { field: link.field });
    case 'handler':
      return t('editor.layers.link.handler', { prop: link.prop, name: link.name });
    case 'state':
      return t('editor.layers.link.state', { prop: link.prop, path: link.path });
    case 'param':
      return t('editor.layers.link.param', { prop: link.prop, path: link.path });
    case 'navigation':
      return t('editor.layers.link.navigation', { screen: link.screen });
    case 'hook':
      return t('editor.layers.link.hook', { hook: link.hook });
    case 'model':
      return t('editor.layers.link.model', { model: link.model });
    case 'code':
      return t('editor.layers.link.code');
  }
}

/** Pointer in the upper half of a row drops before it, in the lower half after it. */
const halfAt = (event: DragEvent<HTMLElement>): 'before' | 'after' => {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
};

/** An insertion line at the depth the dragged item would land, with a dot at its start. */
function InsertLine({
  edge,
  left,
  valid,
}: {
  edge: 'top' | 'bottom';
  left: number;
  valid: boolean;
}) {
  const color = valid ? 'var(--selection-color)' : 'var(--drop-invalid)';
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute right-1 z-10 h-0.5 rounded-full"
      style={{ left, background: color, [edge]: -1 }}
    >
      <span
        className="absolute -top-[3px] -left-1 size-2 rounded-full border-2 bg-panel"
        style={{ borderColor: color }}
      />
    </span>
  );
}

/** A folder of the layers tree: the screen's logic, its forms, its view. */
function GroupRow({
  label,
  count,
  open,
  onToggle,
}: {
  label: string;
  count?: number;
  open?: boolean;
  onToggle?: () => void;
}) {
  const content = (
    <>
      <span className="flex w-3.5 shrink-0 justify-center text-fg-subtle">
        {onToggle && (
          <ChevronRight
            size={11}
            aria-hidden
            className={cx('transition-transform', open && 'rotate-90')}
          />
        )}
      </span>
      <span className="text-xs font-medium text-fg-muted">{label}</span>
      {count !== undefined && <span className="tabular text-2xs text-fg-subtle">{count}</span>}
    </>
  );
  return onToggle ? (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="flex h-7 w-full items-center gap-1 rounded-md pl-1 text-left hover:bg-hover"
    >
      {content}
    </button>
  ) : (
    <span className="flex h-7 items-center gap-1 pl-1">{content}</span>
  );
}

const ROW_INDENT = 14;

function LayerTree({
  document,
  onPanelChange,
  onRun,
  screen,
  strings,
  selectedNodeId,
  extraNodeIds,
  onSelect,
  onMoveNode,
  canMoveNode,
}: {
  document: RnjbDocument;
  onPanelChange: (panel: string) => void;
  onRun: (command: Command) => void;
  screen: Screen;
  strings: Record<string, string>;
  selectedNodeId: string | undefined;
  extraNodeIds?: readonly string[] | undefined;
  onSelect: (screenId: string, nodeId?: string, additive?: boolean) => void;
  onMoveNode: LeftPanelProps['onMoveNode'];
  canMoveNode: LeftPanelProps['canMoveNode'];
}) {
  const i18n = useT();
  const codeLabel = i18n.t('editor.layers.code');
  const [dragId, setDragId] = useState<string>();
  const [hover, setHover] = useState<{ id: string; position: DropPosition; valid: boolean }>();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [hookDrag, setHookDrag] = useState<{
    id: string;
    over?: { id: string; half: 'before' | 'after' };
  }>();
  const expandTimer = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | undefined>(
    undefined,
  );
  const movable = onMoveNode !== undefined;
  const links = useMemo(() => layerLinks(document, screen), [document, screen]);
  const present = LINK_ORDER.filter((kind) =>
    [...links.values()].some((list) => list.some((link) => link.kind === kind)),
  );
  const listRef = useRef<HTMLUListElement>(null);
  const focusHook = useHookFocus((state) => state.focus);
  const variables = hookVariables(screen);
  const screenForms = document.forms.filter((form) => form.screenId === screen.id);
  const { hooks } = screen.logic;
  const [renaming, setRenaming] = useState<string>();
  const [hoverHook, setHoverHook] = useState<string>();
  const [hoverNode, setHoverNode] = useState<string>();
  const showCode = useCodePreview((state) => state.show);
  const nodeReads = (nodeId: string, hook: string) =>
    nodeId !== screen.rootId &&
    (links.get(nodeId) ?? []).some((link) => link.kind === 'hook' && link.hook === hook);
  const usesOf = (hook: string) =>
    Object.keys(screen.nodes).filter((nodeId) => nodeReads(nodeId, hook)).length;
  const hoveredHook = hooks.find((hook) => hook.id === hoverHook)?.hook;

  const parentOf = new Map<string, string>();
  for (const node of Object.values(screen.nodes)) {
    for (const childId of node.children) parentOf.set(childId, node.id);
  }
  const siblingsOf = (id: string) => {
    const parentId = parentOf.get(id);
    return parentId ? (screen.nodes[parentId]?.children ?? []) : [];
  };
  // A node picked on the canvas opens its ancestors and comes into view here.
  useEffect(() => {
    if (!selectedNodeId) return;
    const ancestors: string[] = [];
    for (let id = parentOf.get(selectedNodeId); id; id = parentOf.get(id)) ancestors.push(id);
    setCollapsed((current) =>
      ancestors.some((id) => current.has(id))
        ? new Set([...current].filter((id) => !ancestors.includes(id)))
        : current,
    );
    requestAnimationFrame(() =>
      listRef.current
        ?.querySelector(`[data-node="${CSS.escape(selectedNodeId)}"]`)
        ?.scrollIntoView({ block: 'nearest' }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedNodeId]);

  const rows: { node: DocumentNode; depth: number }[] = [];
  let hiddenBelow = Infinity;
  for (const row of flattenTree(screen)) {
    if (row.depth > hiddenBelow) continue;
    hiddenBelow = collapsed.has(row.node.id) ? row.depth : Infinity;
    rows.push(row);
  }
  const toggle = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const clearExpandTimer = () => {
    if (expandTimer.current) clearTimeout(expandTimer.current.timer);
    expandTimer.current = undefined;
  };
  const endDrag = () => {
    clearExpandTimer();
    setDragId(undefined);
    setHover(undefined);
  };
  const dropHook = (targetId: string, half: 'before' | 'after') => {
    if (hookDrag && hookDrag.id !== targetId) {
      const from = hooks.findIndex((hook) => hook.id === hookDrag.id);
      let to = hooks.findIndex((hook) => hook.id === targetId) + (half === 'after' ? 1 : 0);
      if (from < to) to -= 1;
      onRun(moveHookTo(screen.id, hookDrag.id, to));
    }
    setHookDrag(undefined);
  };

  return (
    <>
      {present.length > 0 && (
        <div
          role="group"
          aria-label={i18n.t('editor.layers.legend')}
          className="flex flex-wrap gap-1 px-2 pb-1.5"
        >
          {present.map((kind) => {
            const style = LINK_STYLE[kind];
            const label = i18n.t(`editor.layers.kind.${kind}`);
            const chip =
              'inline-flex h-5 items-center gap-1.5 rounded-full px-2 text-2xs text-fg-muted shadow-[inset_0_0_0_1px_var(--line-subtle)]';
            return style.panel ? (
              <button
                key={kind}
                type="button"
                className={cx(chip, 'hover:bg-hover hover:text-fg')}
                onClick={() => onPanelChange(style.panel as string)}
              >
                <KindMark kind={style.kind} size={7} />
                {label}
              </button>
            ) : (
              <span key={kind} className={chip}>
                <KindMark kind={style.kind} size={7} />
                {label}
              </span>
            );
          })}
        </div>
      )}
      {(hooks.length > 0 || screenForms.length > 0) && (
        <div
          role="group"
          aria-label={i18n.t('editor.layers.onScreen')}
          className="flex flex-col px-1.5"
        >
          {hooks.length > 0 && (
            <GroupRow
              label={i18n.t('editor.layers.logicGroup')}
              count={hooks.length}
              open={!collapsed.has('group:logic')}
              onToggle={() => toggle('group:logic')}
            />
          )}
          {!collapsed.has('group:logic') &&
            hooks.map((hook) => {
              const over = hookDrag?.over?.id === hook.id ? hookDrag.over.half : undefined;
              const variable = variables.get(hook.id);
              const uses = usesOf(hook.hook);
              const lit =
                hoverHook === hook.id ||
                (hoverNode !== undefined && nodeReads(hoverNode, hook.hook));
              return (
                <div
                  key={hook.id}
                  draggable={movable && renaming !== hook.id}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', hook.id);
                    setHookDrag({ id: hook.id });
                  }}
                  onDragEnd={() => setHookDrag(undefined)}
                  onDragOver={(event) => {
                    if (!hookDrag) return;
                    event.preventDefault();
                    const half = halfAt(event);
                    if (hookDrag.over?.id !== hook.id || hookDrag.over.half !== half)
                      setHookDrag({ id: hookDrag.id, over: { id: hook.id, half } });
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    dropHook(hook.id, halfAt(event));
                  }}
                  onMouseEnter={() => setHoverHook(hook.id)}
                  onMouseLeave={() => setHoverHook(undefined)}
                  className={cx(
                    'group relative flex h-7 items-center rounded-md',
                    lit
                      ? 'bg-[color-mix(in_oklch,var(--kind-value)_10%,transparent)]'
                      : 'hover:bg-hover',
                    hookDrag?.id === hook.id && 'opacity-40',
                  )}
                >
                  {over && (
                    <InsertLine edge={over === 'before' ? 'top' : 'bottom'} left={18} valid />
                  )}
                  <span aria-hidden className="w-[18px] shrink-0" />
                  <KindMark kind={isEffectUsage(hook) ? 'effect' : 'value'} size={9} />
                  {renaming === hook.id ? (
                    <span className="min-w-0 flex-1 px-1">
                      <RenameInput
                        initial={hook.name ?? variable ?? ''}
                        label={i18n.t('editor.logic.resultNameOf', { name: hook.hook })}
                        onDone={(name) => {
                          setRenaming(undefined);
                          if (name !== undefined && name !== hook.name)
                            onRun(updateHook(screen.id, hook.id, { name }));
                        }}
                      />
                    </span>
                  ) : (
                    <button
                      type="button"
                      title={i18n.t('editor.layers.openHook', { name: hook.hook })}
                      onClick={() => {
                        focusHook(hook.id);
                        onPanelChange('logic');
                      }}
                      onDoubleClick={() => movable && variable && setRenaming(hook.id)}
                      className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-1.5 text-left"
                    >
                      <span className="shrink-0 font-mono text-xs text-fg">
                        {variable ?? hook.hook}
                      </span>
                      {variable && (
                        <span className="min-w-0 truncate text-2xs text-fg-subtle">
                          {hook.hook}
                        </span>
                      )}
                    </button>
                  )}
                  {!isEffectUsage(hook) && (
                    <span
                      title={i18n.t('editor.layers.uses', { count: uses })}
                      className={cx(
                        'tabular shrink-0 px-1 text-2xs group-hover:hidden',
                        uses > 0 ? 'text-kind-value' : 'text-fg-subtle',
                      )}
                    >
                      {uses}
                    </span>
                  )}
                  <span className="hidden shrink-0 items-center group-focus-within:flex group-hover:flex">
                    <IconButton
                      size="sm"
                      label={i18n.t('editor.code.openHook', { name: variable ?? hook.hook })}
                      icon={<FileCode2 size={12} />}
                      onClick={() => showCode(hook.id)}
                    />
                    {movable && (
                      <IconButton
                        size="sm"
                        label={i18n.t('editor.logic.remove', { name: hook.hook })}
                        icon={<Trash2 size={12} />}
                        onClick={() => onRun(removeHook(screen.id, hook.id))}
                      />
                    )}
                  </span>
                </div>
              );
            })}
          {screenForms.length > 0 && (
            <GroupRow
              label={i18n.t('editor.layers.formsGroup')}
              count={screenForms.length}
              open={!collapsed.has('group:forms')}
              onToggle={() => toggle('group:forms')}
            />
          )}
          {!collapsed.has('group:forms') &&
            screenForms.map((form) => (
              <button
                key={form.id}
                type="button"
                title={i18n.t('editor.layers.openForm', { name: form.name })}
                onClick={() => onPanelChange('forms')}
                className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md pr-2 text-left hover:bg-hover"
              >
                <span aria-hidden className="w-[18px] shrink-0" />
                <KindMark kind="form" size={9} />
                <span className="truncate px-0.5 text-xs">{form.name}</span>
                <span className="text-2xs text-fg-subtle">
                  {i18n.t('editor.layers.fields', { count: form.fields.length })}
                </span>
              </button>
            ))}
          <span aria-hidden className="mx-1 my-1.5 h-px bg-line-subtle" />
        </div>
      )}
      {(hooks.length > 0 || screenForms.length > 0) && (
        <div className="px-1.5">
          <GroupRow label={i18n.t('editor.layers.viewGroup')} />
        </div>
      )}
      <ul
        ref={listRef}
        aria-label={i18n.t('editor.layers.tree', { screen: screen.name })}
        className="flex flex-col px-1.5 pb-2"
      >
        {rows.map(({ node, depth }) => {
          const selected = node.id === selectedNodeId || extraNodeIds?.includes(node.id) === true;
          // An instance is a leaf ◇ row, named after itself or its component.
          const instanceOf = node.kind === 'component' ? node.instanceOf : undefined;
          const name =
            node.kind === 'component'
              ? (node.name ??
                (instanceOf
                  ? document.components?.find((c) => c.id === instanceOf)?.name
                  : undefined) ??
                node.ref.component)
              : (node.name ?? codeLabel);
          const text = textPropOf(node, strings)?.text;
          const slot = node.kind === 'component' ? node.slot?.prop : undefined;
          const siblings = siblingsOf(node.id);
          const index = siblings.indexOf(node.id);
          const previous = index > 0 ? siblings[index - 1] : undefined;
          const next = index >= 0 ? siblings[index + 1] : undefined;
          const over = hover?.id === node.id ? hover : undefined;
          const nodeLinks = links.get(node.id) ?? [];
          const described = nodeLinks.map((link) => linkText(link, i18n.t)).join(' · ');
          const grabbable = movable && node.id !== screen.rootId;
          const hasChildren = node.children.length > 0;
          const isCollapsed = collapsed.has(node.id);
          const indent = 4 + Math.min(depth, 12) * ROW_INDENT;
          return (
            <li
              key={node.id}
              data-node={node.id}
              draggable={grabbable}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                // Firefox does not start a drag without data.
                event.dataTransfer.setData('text/plain', node.id);
                setDragId(node.id);
              }}
              onDragEnd={endDrag}
              onDragOver={(event) => {
                if (!dragId || !canMoveNode) return;
                const position = dropPositionAt(event);
                const valid = canMoveNode(dragId, node.id, position);
                if (valid) event.preventDefault();
                event.dataTransfer.dropEffect = valid ? 'move' : 'none';
                // Held over a folded group, it opens, as in Photoshop.
                if (position === 'inside' && isCollapsed && expandTimer.current?.id !== node.id) {
                  clearExpandTimer();
                  expandTimer.current = {
                    id: node.id,
                    timer: setTimeout(() => toggle(node.id), 600),
                  };
                } else if (position !== 'inside') clearExpandTimer();
                setHover((current) =>
                  current?.id === node.id &&
                  current.position === position &&
                  current.valid === valid
                    ? current
                    : { id: node.id, position, valid },
                );
              }}
              onDragLeave={() => setHover(undefined)}
              onDrop={(event) => {
                event.preventDefault();
                const position = dropPositionAt(event);
                if (dragId && canMoveNode?.(dragId, node.id, position)) {
                  onMoveNode?.(dragId, node.id, position);
                }
                endDrag();
              }}
              onMouseEnter={() => setHoverNode(node.id)}
              onMouseLeave={() => setHoverNode(undefined)}
              className={cx(
                'group relative flex items-center rounded-md',
                dragId === node.id && 'opacity-40',
                over?.position === 'inside' &&
                  (over.valid
                    ? 'bg-accent-subtle shadow-[inset_0_0_0_1.5px_var(--selection-color)]'
                    : 'shadow-[inset_0_0_0_1.5px_var(--drop-invalid)]'),
              )}
            >
              {over && over.position !== 'inside' && (
                <InsertLine
                  edge={over.position === 'before' ? 'top' : 'bottom'}
                  left={indent + 14}
                  valid={over.valid}
                />
              )}
              <span aria-hidden className="shrink-0" style={{ width: indent }} />
              {hasChildren ? (
                <button
                  type="button"
                  aria-label={i18n.t(
                    isCollapsed ? 'editor.layers.expand' : 'editor.layers.collapse',
                    { name },
                  )}
                  aria-expanded={!isCollapsed}
                  onClick={() => toggle(node.id)}
                  className="flex h-7 w-3.5 shrink-0 items-center justify-center text-fg-subtle hover:text-fg"
                >
                  <ChevronRight
                    size={11}
                    aria-hidden
                    className={cx('transition-transform', !isCollapsed && 'rotate-90')}
                  />
                </button>
              ) : (
                <span aria-hidden className="w-3.5 shrink-0" />
              )}
              <button
                type="button"
                aria-current={selected || undefined}
                aria-description={described || undefined}
                title={described || undefined}
                onClick={(event) => onSelect(screen.id, node.id, event.shiftKey)}
                className={cx(
                  'flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md pr-2 pl-1 text-left text-xs',
                  selected
                    ? 'bg-accent-subtle font-medium text-accent-fg shadow-[inset_2px_0_0_var(--selection-color)]'
                    : hoveredHook && nodeReads(node.id, hoveredHook)
                      ? 'bg-[color-mix(in_oklch,var(--kind-value)_12%,transparent)] text-fg'
                      : 'text-fg hover:bg-hover',
                  movable && selected && 'pr-14',
                )}
              >
                {grabbable && (
                  <GripVertical
                    size={11}
                    aria-hidden
                    className="-ml-0.5 shrink-0 cursor-grab text-fg-subtle opacity-30 group-hover:opacity-100"
                  />
                )}
                {instanceOf && <KindMark kind="component" size={9} />}
                <span className={cx('truncate', node.kind === 'code' && 'italic text-fg-muted')}>
                  {name}
                </span>
                {/* Its text tells equal components apart; the row keeps the component's name. */}
                {(slot || text) && (
                  <span aria-hidden className="min-w-0 flex-1 truncate font-sans text-fg-subtle">
                    {[slot && `→ ${slot}`, text].filter(Boolean).join(' · ')}
                  </span>
                )}
                {nodeLinks.length > 0 && (
                  <span aria-hidden className="ml-auto flex shrink-0 items-center gap-0.5">
                    {[...new Set(nodeLinks.map((link) => LINK_STYLE[link.kind].kind))].map(
                      (kind) => (
                        <KindMark key={kind} kind={kind} size={7} />
                      ),
                    )}
                  </span>
                )}
              </button>
              {movable && node.id === selectedNodeId && node.id !== screen.rootId && (
                <span className="absolute top-0 right-1 flex h-7 items-center">
                  <IconButton
                    size="sm"
                    label={i18n.t('editor.layers.moveUp', { name })}
                    icon={<ChevronUp size={12} />}
                    disabled={previous === undefined || !canMoveNode?.(node.id, previous, 'before')}
                    onClick={() =>
                      previous !== undefined && onMoveNode?.(node.id, previous, 'before')
                    }
                  />
                  <IconButton
                    size="sm"
                    label={i18n.t('editor.layers.moveDown', { name })}
                    icon={<ChevronDown size={12} />}
                    disabled={next === undefined || !canMoveNode?.(node.id, next, 'after')}
                    onClick={() => next !== undefined && onMoveNode?.(node.id, next, 'after')}
                  />
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
