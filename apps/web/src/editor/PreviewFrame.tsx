import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  isLayoutContainer,
  parentNodeOf,
  type DropPosition,
  type JourneyComponent,
  type Screen,
  type SpacingTarget,
} from '@rnjb/core';
import {
  buildScene,
  frameMessageSchema,
  type FrameMessage,
  type HostMessage,
  type NodeRect,
} from '@rnjb/preview-runtime';
import { Badge, cx } from '@rnjb/ui';
import { usePreferences, useT } from '../app/preferences.ts';
import { localService } from '../services/local-service.ts';
import { useService } from '../services/service-store.ts';
import { useLibraries } from '../services/library-store.ts';
import type { FrameSize } from './board-geometry.ts';
import { crossingFold, type DeviceView } from './chrome-style.ts';
import { useCatalogDrag } from './catalog-drag.ts';
import { SpacingOverlay } from './SpacingOverlay.tsx';
import type { DraggedComponent } from './insert-component.ts';
import { manifestOfNode } from './manifests.ts';
import type { LayoutPreset } from './layout.ts';
import { dropPositionIn, siblingAxis } from './node-drop.ts';
import { LayoutChooser } from './LayoutChooser.tsx';
import { ResizeHandle, type Size } from './ResizeHandle.tsx';
import { resizeContext, sizeTargetOf } from './resize.ts';
import { textPropHolding, textPropOf } from './text-edit.ts';

interface PreviewFrameProps {
  screen: Screen;
  size: FrameSize;
  /** Safe-area insets of the active device: the screen content lives between them. */
  insets: { top: number; bottom: number };
  theme: 'light' | 'dark';
  stateId: string | undefined;
  selectedNodeId: string | undefined;
  extraNodeIds?: readonly string[] | undefined;
  /** Prototype triggers, outlined; filled while `flash` (a click missed them). */
  hotspots?: { ids: ReadonlySet<string>; flash: boolean } | undefined;
  onSelectNode: (nodeId: string, additive?: boolean) => void;
  onInsertComponent:
    ((item: DraggedComponent, targetNodeId?: string, position?: DropPosition) => void) | undefined;
  canInsertComponent:
    | ((item: DraggedComponent, targetNodeId?: string, position?: DropPosition) => boolean)
    | undefined;
  /** Reorder by dragging a node over another; absent when the document is read-only. */
  onMoveNode?: ((nodeId: string, targetId: string, position: DropPosition) => void) | undefined;
  canMoveNode?: ((nodeId: string, targetId: string, position: DropPosition) => boolean) | undefined;
  /** Starts an empty screen from a layout preset; absent when the document is read-only. */
  onApplyLayout?: ((preset: LayoutPreset) => void) | undefined;
  /** Commits a size dragged on the canvas; absent when the document is read-only. */
  onResizeNode?: ((nodeId: string, size: Size) => void) | undefined;
  /** Document texts, shown in the preview. */
  strings: Record<string, string>;
  /** Components of the document, so instances show their content. */
  components: readonly JourneyComponent[];
  /** Double click on an instance opens its component; absent while presenting. */
  onOpenComponent?: ((componentId: string) => void) | undefined;
  /** Commits text typed on the canvas (double click); absent when the document is read-only. */
  onEditText: ((nodeId: string, prop: string, text: string) => void) | undefined;
  /** Commits a spacing value dragged on the canvas; absent when the document is read-only. */
  onSetSpacing:
    ((nodeId: string, target: SpacingTarget, value: number | undefined) => void) | undefined;
  /** The fold of a half-opened foldable, in frame coordinates; content across it is flagged. */
  fold: DeviceView['hinge'];
  /** Shown while the preview is not available or if it fails (structural view). */
  fallback: ReactNode;
}

/**
 * The input a double click opens over a text of the screen: same place, size and weight, so it
 * reads as editing the text itself. Enter or leaving it commits; Escape keeps the text as it was.
 */
function EditBox({
  label,
  text,
  rect,
  at,
  onDone,
}: {
  label: string;
  text: string;
  rect: NodeRect;
  at: Extract<FrameMessage, { type: 'rnjb:text' }> | undefined;
  onDone: (text: string) => void;
}) {
  const Field = at?.multiline ? 'textarea' : 'input';
  return (
    <Field
      autoFocus
      aria-label={label}
      defaultValue={text}
      onFocus={(event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        event.currentTarget.select()
      }
      onClick={(event: MouseEvent) => event.stopPropagation()}
      onDoubleClick={(event: MouseEvent) => event.stopPropagation()}
      onBlur={(event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        onDone(event.target.value)
      }
      onKeyDown={(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        // The canvas shortcuts (delete, arrows, copy) must not act while a text is typed.
        event.stopPropagation();
        if (event.key === 'Enter' && !event.shiftKey) event.currentTarget.blur();
        if (event.key === 'Escape') {
          event.currentTarget.value = text;
          event.currentTarget.blur();
        }
      }}
      className="absolute resize-none rounded-sm border-0 bg-panel p-0 text-fg outline-none shadow-[0_0_0_calc(2px*var(--inv-zoom))_var(--selection-color)]"
      style={{
        left: rect.x,
        top: rect.y,
        minWidth: Math.max(40, rect.width),
        height: Math.max(20, rect.height),
        ...(at
          ? {
              fontSize: at.fontSize,
              fontWeight: at.fontWeight,
              textAlign: at.textAlign as 'left' | 'center' | 'right',
              lineHeight: at.multiline ? undefined : `${Math.max(20, rect.height)}px`,
            }
          : { paddingInline: 4 }),
      }}
    />
  );
}

type Bundle = Awaited<ReturnType<typeof localService.libraryBundle>>;
const bundles = new Map<string, { at: number; bundle: Promise<Bundle> }>();
const BUNDLE_FRESH_MS = 5000;

/**
 * One request per library for every frame that starts close together (screens, comparison);
 * later the service is asked again, and it answers from its cache unless the sources changed.
 */
function bundleOf(pkg: string): Promise<Bundle> {
  const cached = bundles.get(pkg);
  if (cached && Date.now() - cached.at < BUNDLE_FRESH_MS) return cached.bundle;
  const bundle = localService.libraryBundle(pkg);
  bundles.set(pkg, { at: Date.now(), bundle });
  bundle.catch(() => bundles.delete(pkg));
  return bundle;
}

function sameRects(a: Record<string, NodeRect>, b: Record<string, NodeRect>): boolean {
  const ids = Object.keys(a);
  return (
    ids.length === Object.keys(b).length &&
    ids.every((id) => {
      const [one, other] = [a[id], b[id]];
      return (
        one !== undefined &&
        other !== undefined &&
        one.x === other.x &&
        one.y === other.y &&
        one.width === other.width &&
        one.height === other.height
      );
    })
  );
}

/**
 * Live preview of one screen in a sandboxed iframe (ADR 0005). The iframe has an opaque origin
 * (no `allow-same-origin`), so every message is validated on both sides. Selection and hit areas
 * are drawn here, over the iframe, from the geometry the frame reports.
 */
export function PreviewFrame({
  screen,
  size,
  insets,
  theme,
  stateId,
  selectedNodeId,
  extraNodeIds,
  hotspots,
  onSelectNode,
  onInsertComponent,
  canInsertComponent,
  onMoveNode,
  canMoveNode,
  onApplyLayout,
  onResizeNode,
  strings,
  components,
  onEditText,
  onOpenComponent,
  onSetSpacing,
  fold,
  fallback,
}: PreviewFrameProps) {
  const i18n = useT();
  const dragged = useCatalogDrag((state) => state.dragged);
  const endDrag = useCatalogDrag((state) => state.end);
  const [moving, setMoving] = useState<string>();
  const [moveTo, setMoveTo] = useState<{
    id: string;
    position: DropPosition;
    axis: 'x' | 'y';
    valid: boolean;
    /** A catalog drop that goes exactly there; otherwise, wherever the rules send it from `id`. */
    exact?: boolean;
  }>();
  const layoutGrid = usePreferences((state) => state.layoutGrid);
  const setLayoutGrid = usePreferences((state) => state.setLayoutGrid);
  const [editing, setEditing] = useState<{
    nodeId: string;
    prop: string;
    text: string;
    /** Where the text itself is drawn and how; without it, the input covers the node. */
    at?: Extract<FrameMessage, { type: 'rnjb:text' }>;
  }>();
  // The double click being answered by the frame: what to edit if it finds no text of a prop.
  const asked = useRef<{ id: number; nodeId: string }>({ id: 0, nodeId: '' });
  const editTextRef = useRef<(reply: Extract<FrameMessage, { type: 'rnjb:text' }>) => void>(
    () => undefined,
  );
  const frameRef = useRef<HTMLIFrameElement>(null);
  const libraryPacks = useLibraries((state) => state.packs);
  const layoutFirst = useService((state) => state.layoutFirst);
  // Counts the times the frame started: each start needs its libraries and its scene again.
  const [ready, setReady] = useState(0);
  const requested = useRef(new Set<string>());
  const [failed, setFailed] = useState(false);
  const [reported, setReported] = useState<
    { screenId: string; rects: Record<string, NodeRect> } | undefined
  >();

  const codeLabel = i18n.t('editor.layers.code');
  const emptyLabel = i18n.t('editor.layout.emptyZone');
  const sample = screen.states.find((state) => state.id === stateId)?.sample;
  const scene = useMemo(
    () =>
      buildScene(screen, {
        ...(sample ? { sample } : {}),
        strings,
        codeLabel,
        emptyLabel,
        components,
      }),
    [screen, sample, strings, codeLabel, emptyLabel, components],
  );
  const height = Math.max(1, size.height - insets.top - insets.bottom);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const parsed = frameMessageSchema.safeParse(event.data);
      if (!parsed.success) return;
      const message = parsed.data;
      if (message.type === 'rnjb:wheel') {
        // Replayed on the iframe element, so it bubbles to the canvas like any other wheel.
        const iframe = frameRef.current;
        if (!iframe) return;
        const rect = iframe.getBoundingClientRect();
        const scale = iframe.offsetWidth > 0 ? rect.width / iframe.offsetWidth : 1;
        iframe.dispatchEvent(
          new WheelEvent('wheel', {
            deltaX: message.deltaX,
            deltaY: message.deltaY,
            ctrlKey: message.zoom,
            clientX: rect.left + message.x * scale,
            clientY: rect.top + message.y * scale,
            bubbles: true,
            cancelable: true,
          }),
        );
      } else if (message.type === 'rnjb:text') editTextRef.current(message);
      else if (message.type === 'rnjb:ready') {
        // A frame that starts again (the browser reloads a moved iframe) has no libraries.
        requested.current.clear();
        setReady((count) => count + 1);
      } else if (message.type === 'rnjb:error') setFailed(true);
      else if (message.type === 'rnjb:rects') {
        // The frame reports after every render; the same geometry must not redraw the overlay.
        setReported((previous) =>
          previous?.screenId === message.screenId && sameRects(previous.rects, message.rects)
            ? previous
            : { screenId: message.screenId, rects: message.rects },
        );
      }
      // 'rnjb:library-failed': the library's components stay placeholders ("approximate view").
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Compile-and-send each library the screen uses once; the service caches bundles by version+hash.
  const sources = useService((state) => state.settings?.librarySources);
  const packages = useMemo(
    () =>
      [
        ...new Set(
          Object.values(scene.nodes).flatMap((node) => (node.ref ? [node.ref.package] : [])),
        ),
      ].sort(),
    [scene],
  );
  useEffect(() => {
    if (!ready) return;
    for (const pkg of packages) {
      // `react-native` renders through react-native-web inside the frame; it has no bundle.
      if (pkg === 'react-native' || requested.current.has(pkg) || !sources?.[pkg]) continue;
      requested.current.add(pkg);
      bundleOf(pkg)
        .then((bundle) => {
          const message: HostMessage = {
            type: 'rnjb:library',
            package: pkg,
            key: bundle.key,
            globalName: bundle.globalName,
            code: bundle.code,
          };
          frameRef.current?.contentWindow?.postMessage(message, '*');
        })
        // Its components stay as markers; the next edit or screen tries again.
        .catch(() => requested.current.delete(pkg));
    }
  }, [ready, packages, sources]);

  useEffect(() => {
    if (!ready) return;
    const message: HostMessage = {
      type: 'rnjb:render',
      scene,
      size: { width: size.width, height },
      theme,
    };
    // An opaque origin cannot be named as target; the scene holds no secrets.
    frameRef.current?.contentWindow?.postMessage(message, '*');
  }, [ready, scene, size.width, height, theme]);

  if (failed) return <>{fallback}</>;

  const rects = reported?.screenId === screen.id ? reported.rects : undefined;
  // Only leaves: a container spanning both segments is the normal layout, a text cut in two is not.
  const split = new Set(
    rects && fold
      ? crossingFold(
          rects,
          Object.keys(scene.nodes).filter(
            (id) => id !== screen.rootId && !screen.nodes[id]?.children.length,
          ),
          { ...fold, y: fold.y - insets.top },
        )
      : [],
  );
  const dropping = dragged !== undefined && onInsertComponent !== undefined;
  const selectedNode = selectedNodeId ? screen.nodes[selectedNodeId] : undefined;
  const spacingNode = selectedNode?.kind === 'component' ? selectedNode : undefined;
  const spacingScale = spacingNode
    ? libraryPacks.find((pack) => pack.package === spacingNode.ref.package)?.tokens?.spacing
    : undefined;

  // The selected node can be resized unless its component only has named sizes. What the resize
  // needs to know about the rest of the screen is worked out when one starts (`resizeContext`).
  const sizing =
    onResizeNode &&
    rects &&
    selectedNode?.kind === 'component' &&
    selectedNode.id !== screen.rootId &&
    rects[selectedNode.id] &&
    !dropping &&
    !moving &&
    !editing &&
    sizeTargetOf(manifestOfNode(libraryPacks, selectedNode)).type !== 'none'
      ? { node: selectedNode, rect: rects[selectedNode.id] as NodeRect, rects }
      : undefined;

  /**
   * Where something dragged over `id` would go: by an edge of the target, before or after it
   * among its siblings; in its middle, inside it. `can` says what the rules allow.
   */
  const dropAt = (
    event: DragEvent<HTMLElement>,
    id: string,
    can: (position: DropPosition) => boolean,
  ) => {
    if (!rects) return undefined;
    const parent = parentNodeOf(screen, id);
    const axis = siblingAxis((parent?.children ?? []).map((child) => rects[child]));
    // The empty area around the nodes is the screen itself.
    const onNode = event.currentTarget instanceof HTMLButtonElement && id !== screen.rootId;
    const position = onNode
      ? dropPositionIn(
          event.currentTarget.getBoundingClientRect(),
          { x: event.clientX, y: event.clientY },
          axis,
          can('inside'),
        )
      : 'inside';
    return { id, position, axis, valid: can(position) };
  };

  /** Drag handlers for a node (or, with `id` undefined, the empty area = the screen root). */
  const dropProps = (id: string | undefined) => {
    if (!dropping) return {};
    const target = id ?? screen.rootId;
    const plan = (event: DragEvent<HTMLElement>) => {
      const exact = dropAt(
        event,
        target,
        (position) => canInsertComponent?.(dragged, target, position) ?? false,
      );
      if (exact?.valid) return { ...exact, exact: true };
      // Not exactly there: wherever the rules send it from this node (after it, a free prop).
      return {
        id: target,
        position: 'inside' as const,
        axis: 'y' as const,
        valid: canInsertComponent?.(dragged, id) ?? false,
        exact: false,
      };
    };
    return {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        event.stopPropagation();
        const next = plan(event);
        // Without preventDefault the browser shows the forbidden cursor and refuses the drop.
        if (next.valid) event.preventDefault();
        event.dataTransfer.dropEffect = next.valid ? 'copy' : 'none';
        setMoveTo((current) =>
          current?.id === next.id &&
          current.position === next.position &&
          current.valid === next.valid
            ? current
            : next,
        );
      },
      onDragLeave: () => setMoveTo(undefined),
      onDrop: (event: DragEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
        const next = plan(event);
        setMoveTo(undefined);
        endDrag();
        if (next.exact) onInsertComponent(dragged, next.id, next.position);
        else onInsertComponent(dragged, id);
      },
    };
  };
  // The frame said which text is under the double click: the prop that holds exactly that text is
  // edited right there. Otherwise the node's main text is, over the whole node, as before.
  editTextRef.current = (reply) => {
    if (reply.id !== asked.current.id || !onEditText) return;
    const found = reply.nodeId ? screen.nodes[reply.nodeId] : undefined;
    const prop =
      found?.kind === 'component' && reply.text !== undefined
        ? textPropHolding(found, strings, reply.text)
        : undefined;
    if (reply.nodeId && prop !== undefined && reply.text !== undefined) {
      onSelectNode(reply.nodeId);
      setEditing({ nodeId: reply.nodeId, prop, text: reply.text.trim(), at: reply });
      return;
    }
    const target = textPropOf(screen.nodes[asked.current.nodeId], strings);
    if (!target) return;
    onSelectNode(asked.current.nodeId);
    setEditing({ nodeId: asked.current.nodeId, prop: target.name, text: target.text });
  };

  /** Where the node being dragged would go if dropped on `id` at the pointer. */
  const moveAt = (event: DragEvent<HTMLElement>, id: string) =>
    moving && canMoveNode
      ? dropAt(event, id, (position) => id !== moving && canMoveNode(moving, id, position))
      : undefined;
  const endMove = () => {
    setMoving(undefined);
    setMoveTo(undefined);
  };
  const moveProps = (id: string) =>
    moving && onMoveNode
      ? {
          onDragOver: (event: DragEvent<HTMLElement>) => {
            event.stopPropagation();
            const next = moveAt(event, id);
            if (!next) return;
            if (next.valid) event.preventDefault();
            event.dataTransfer.dropEffect = next.valid ? 'move' : 'none';
            setMoveTo((current) =>
              current?.id === next.id &&
              current.position === next.position &&
              current.valid === next.valid
                ? current
                : next,
            );
          },
          onDrop: (event: DragEvent<HTMLElement>) => {
            event.preventDefault();
            event.stopPropagation();
            const next = moveAt(event, id);
            if (next?.valid) onMoveNode(moving, id, next.position);
            endMove();
          },
        }
      : {};
  const moveRect = moveTo && rects?.[moveTo.id];
  return (
    <div className="relative h-full">
      <iframe
        ref={frameRef}
        title={i18n.t('editor.board.livePreview', { screen: screen.name })}
        src="/preview.html"
        sandbox="allow-scripts"
        width={size.width}
        height={height}
        className="pointer-events-none absolute left-0 block border-0"
        style={{ top: insets.top }}
      />
      {rects && (
        <div
          className="absolute left-0"
          style={{ top: insets.top, width: size.width, height }}
          {...dropProps(undefined)}
          {...moveProps(screen.rootId)}
        >
          {Object.keys(scene.nodes).map((id) => {
            const rect = rects[id];
            if (!rect) return null;
            return (
              <button
                key={id}
                type="button"
                tabIndex={-1}
                aria-label={scene.nodes[id]?.label}
                title={split.has(id) ? i18n.t('editor.board.acrossFold') : undefined}
                {...dropProps(id)}
                {...moveProps(id)}
                draggable={onMoveNode !== undefined && id !== screen.rootId && !editing}
                onDragStart={(event) => {
                  event.stopPropagation();
                  event.dataTransfer.effectAllowed = 'move';
                  // Firefox does not start a drag without data.
                  event.dataTransfer.setData('text/plain', id);
                  setMoving(id);
                }}
                onDragEnd={endMove}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectNode(id, event.shiftKey);
                }}
                onDoubleClick={(event) => {
                  const node = screen.nodes[id];
                  if (node?.kind === 'component' && node.instanceOf && onOpenComponent) {
                    event.stopPropagation();
                    onOpenComponent(node.instanceOf);
                    return;
                  }
                  const area = event.currentTarget.parentElement?.getBoundingClientRect();
                  if (!onEditText || !area || area.width === 0) return;
                  event.stopPropagation();
                  // The board scales the screen: the point goes to the frame in its own pixels.
                  const scale = size.width / area.width;
                  asked.current = { id: asked.current.id + 1, nodeId: id };
                  const message: HostMessage = {
                    type: 'rnjb:text-at',
                    id: asked.current.id,
                    x: (event.clientX - area.left) * scale,
                    y: (event.clientY - area.top) * scale,
                  };
                  frameRef.current?.contentWindow?.postMessage(message, '*');
                }}
                className={cx(
                  'absolute cursor-default bg-transparent',
                  id === selectedNodeId || extraNodeIds?.includes(id)
                    ? 'shadow-[0_0_0_calc(var(--selection-width)*var(--inv-zoom))_var(--selection-color)]'
                    : hotspots?.ids.has(id)
                      ? hotspots.flash
                        ? 'bg-[color-mix(in_oklch,var(--selection-color)_30%,transparent)] shadow-[0_0_0_calc(2px*var(--inv-zoom))_var(--selection-color)]'
                        : // Dashed, so a trigger never reads as the selection.
                          'outline-dashed outline-(--selection-color) [outline-offset:calc(1px*var(--inv-zoom))] [outline-width:calc(1.5px*var(--inv-zoom))]'
                      : split.has(id)
                        ? 'shadow-[0_0_0_calc(2px*var(--inv-zoom))_var(--warning)]'
                        : 'hover:shadow-[0_0_0_calc(1px*var(--inv-zoom))_var(--selection-color)]',
                )}
                style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
              />
            );
          })}
          {selectedNodeId && rects[selectedNodeId] && !moving && (
            <SelectionChrome
              rect={rects[selectedNodeId]}
              label={scene.nodes[selectedNodeId]?.label ?? ''}
              parent={(() => {
                const parentId = Object.keys(scene.nodes).find((candidate) =>
                  scene.nodes[candidate]?.children.includes(selectedNodeId),
                );
                return parentId && parentId !== screen.rootId ? rects[parentId] : undefined;
              })()}
            />
          )}
          {layoutGrid &&
            Object.values(scene.nodes).map((node) => {
              const rect = rects[node.id];
              if (!node.container || node.id === screen.rootId || !rect) return null;
              // A container that starts where its first child container does: its tag goes to the
              // right, so both can be grabbed.
              const first = node.children.find((child) => scene.nodes[child]?.container);
              const inner = first ? rects[first] : undefined;
              const crowded =
                inner !== undefined &&
                Math.abs(inner.y - rect.y) < 14 &&
                Math.abs(inner.x - rect.x) < 40;
              const selected = node.id === selectedNodeId;
              return (
                <div
                  key={`grid-${node.id}`}
                  className={cx(
                    'pointer-events-none absolute outline-dashed [outline-offset:calc(-1px*var(--inv-zoom))] [outline-width:calc(1px*var(--inv-zoom))]',
                    selected ? 'outline-(--selection-color)' : 'outline-accent/50',
                  )}
                  style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
                >
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={i18n.t('editor.layout.move', { name: node.label })}
                    draggable={onMoveNode !== undefined && !editing}
                    onDragStart={(event) => {
                      event.stopPropagation();
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', node.id);
                      setMoving(node.id);
                    }}
                    onDragEnd={endMove}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelectNode(node.id, event.shiftKey);
                    }}
                    className={cx(
                      'absolute top-0 origin-top-left scale-(--inv-zoom) cursor-grab rounded-br-sm px-1 font-mono text-[10px] leading-4 whitespace-nowrap',
                      // While something is dragged, drops go through the tags to the nodes.
                      dropping || moving ? 'pointer-events-none' : 'pointer-events-auto',
                      crowded ? 'right-0 origin-top-right rounded-br-none rounded-bl-sm' : 'left-0',
                      selected ? 'bg-accent text-on-accent' : 'bg-accent-subtle text-accent-fg',
                    )}
                  >
                    {node.label}
                  </button>
                </div>
              );
            })}
          {moveTo && moveRect && (
            // Inside: the container is outlined. Before/after: a line on that edge of the target.
            <div
              className="pointer-events-none absolute"
              style={{
                ...(moveTo.position === 'inside'
                  ? {
                      left: moveRect.x,
                      top: moveRect.y,
                      width: moveRect.width,
                      height: moveRect.height,
                      background: 'none',
                      boxShadow: `inset 0 0 0 calc(2px * var(--inv-zoom)) var(${moveTo.valid ? '--selection-color' : '--drop-invalid'})`,
                    }
                  : moveTo.axis === 'y'
                    ? {
                        left: moveRect.x,
                        top: moveRect.y + (moveTo.position === 'after' ? moveRect.height : 0),
                        width: moveRect.width,
                        height: 'calc(2px * var(--inv-zoom))',
                      }
                    : {
                        left: moveRect.x + (moveTo.position === 'after' ? moveRect.width : 0),
                        top: moveRect.y,
                        width: 'calc(2px * var(--inv-zoom))',
                        height: moveRect.height,
                      }),
                ...(moveTo.position === 'inside'
                  ? {}
                  : {
                      background: `var(${moveTo.valid ? '--selection-color' : '--drop-invalid'})`,
                    }),
              }}
            />
          )}
          {spacingNode && onSetSpacing && !dropping && !moving && !editing && (
            <SpacingOverlay
              node={spacingNode}
              rects={rects}
              size={{ width: size.width, height }}
              scale={spacingScale}
              onSetSpacing={onSetSpacing}
            />
          )}
          {/* After the spacing handles, so the corner stays on top of the ones on the edges. */}
          {sizing && (
            <ResizeHandle
              key={sizing.node.id}
              label={i18n.t('editor.layout.resize', {
                name: sizing.node.name ?? sizing.node.ref.component,
              })}
              rect={sizing.rect}
              frameWidth={size.width}
              screen={{ width: size.width, height }}
              free={isLayoutContainer(sizing.node.ref)}
              percent={{
                width: typeof sizing.node.layout.width === 'string',
                height: typeof sizing.node.layout.height === 'string',
              }}
              context={() =>
                resizeContext(
                  screen,
                  sizing.rects,
                  sizing.node.id,
                  { width: size.width, height },
                  (id) => scene.nodes[id]?.label,
                )
              }
              onResize={(next) => onResizeNode?.(sizing.node.id, next)}
            />
          )}
          {editing && onEditText && (editing.at?.rect ?? rects[editing.nodeId]) && (
            <EditBox
              label={i18n.t('editor.board.editText')}
              text={editing.text}
              rect={(editing.at?.rect ?? rects[editing.nodeId]) as NodeRect}
              at={editing.at}
              onDone={(text) => {
                setEditing(undefined);
                if (text !== editing.text) onEditText(editing.nodeId, editing.prop, text);
              }}
            />
          )}
        </div>
      )}
      {onApplyLayout &&
        layoutFirst &&
        ready > 0 &&
        (screen.nodes[screen.rootId]?.children.length ?? 0) === 0 && (
          <LayoutChooser
            top={insets.top}
            title={i18n.t('editor.layout.chooseTitle')}
            body={i18n.t('editor.layout.chooseBody')}
            labels={{
              simple: i18n.t('editor.layout.presetSimple'),
              scroll: i18n.t('editor.layout.presetScroll'),
              sections: i18n.t('editor.layout.presetSections'),
            }}
            onChoose={onApplyLayout}
          />
        )}
      <div className="absolute bottom-2 left-2 flex origin-bottom-left scale-(--inv-zoom) gap-1">
        <Badge>{i18n.t('editor.board.approxView')}</Badge>
        <button
          type="button"
          aria-pressed={layoutGrid}
          title={i18n.t('editor.layout.gridHint')}
          onClick={(event) => {
            event.stopPropagation();
            setLayoutGrid(!layoutGrid);
          }}
          className={cx(
            'inline-flex h-[18px] items-center rounded-sm px-1.5 text-2xs font-medium',
            layoutGrid ? 'bg-accent-subtle text-accent-fg' : 'bg-hover text-fg-muted',
          )}
        >
          {i18n.t('editor.layout.grid')}
        </button>
        {split.size > 0 && (
          <Badge tone="warning">{i18n.t('editor.board.splitByFold', { count: split.size })}</Badge>
        )}
      </div>
    </div>
  );
}

type Rect = { x: number; y: number; width: number; height: number };

/**
 * What marks the selected node on the canvas: a ring with a halo and a light tint, a tag with its
 * name and size, and a dashed outline on its container, so a nested child never reads as its
 * parent. Drawn above every node and never in the way of the pointer.
 */
function SelectionChrome({
  rect,
  label,
  parent,
}: {
  rect: Rect;
  label: string;
  parent?: Rect | undefined;
}) {
  // Near the top of the screen the tag goes inside the node: the frame clips what sticks out.
  const inside = rect.y < 18;
  return (
    <>
      {parent && (
        <div
          aria-hidden
          className="pointer-events-none absolute outline-dashed outline-(--selection-color)/60 [outline-width:calc(1px*var(--inv-zoom))]"
          style={{ left: parent.x, top: parent.y, width: parent.width, height: parent.height }}
        />
      )}
      <div
        aria-hidden
        className="pointer-events-none absolute bg-[color-mix(in_oklch,var(--selection-color)_8%,transparent)] shadow-[0_0_0_calc(2px*var(--inv-zoom))_var(--selection-color),0_0_0_calc(5px*var(--inv-zoom))_var(--selection-halo)]"
        style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
      >
        <span
          className={cx(
            'tabular absolute left-0 flex scale-(--inv-zoom) items-center gap-1 rounded-sm bg-(--selection-color) px-1 font-mono text-[10px] leading-4 whitespace-nowrap text-on-accent',
            inside
              ? 'top-0 origin-top-left'
              : 'bottom-full mb-[calc(3px*var(--inv-zoom))] origin-bottom-left',
          )}
        >
          {label}
          <span className="opacity-75">
            {Math.round(rect.width)}×{Math.round(rect.height)}
          </span>
        </span>
      </div>
    </>
  );
}
