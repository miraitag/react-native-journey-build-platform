import {
  Component,
  createContext,
  createElement,
  memo,
  useContext,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { AppRegistry, Text, View } from 'react-native-web';
import { isScrollView, splitScrollStyle } from '@rnjb/core';
import {
  installHostRuntime,
  loadBundle,
  previewReactNative,
  previewShims,
} from './host-runtime.ts';
import {
  frameMessageSchema,
  hostMessageSchema,
  type FrameMessage,
  type HostMessage,
  type NodeRect,
  type Scene,
} from './protocol.ts';

type RenderMessage = Extract<HostMessage, { type: 'rnjb:render' }>;
type Libraries = ReadonlyMap<string, Record<string, unknown>>;

const post = (message: FrameMessage) =>
  window.parent.postMessage(frameMessageSchema.parse(message), '*');

/**
 * A library component that throws falls back to the placeholder instead of blanking the screen.
 * It tries again when the node or its component changes, so one bad prop is not remembered forever.
 */
class Guard extends Component<
  { fallback: ReactNode; attempt: unknown; children: ReactNode },
  { failed: boolean; attempt: unknown }
> {
  override state = { failed: false, attempt: this.props.attempt };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  static getDerivedStateFromProps(
    props: { attempt: unknown },
    state: { failed: boolean; attempt: unknown },
  ) {
    return props.attempt === state.attempt ? null : { failed: false, attempt: props.attempt };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const NOOP = () => {};

const isRenderable = (value: unknown): value is Parameters<typeof createElement>[0] =>
  typeof value === 'function' || (typeof value === 'object' && value !== null);

const palette = {
  light: { bg: '#ffffff', fg: '#1b1b1f', muted: '#6b6b76', line: '#c9c9d1', fill: '#f3f3f6' },
  dark: { bg: '#16161a', fg: '#ececf1', muted: '#9d9da8', line: '#3a3a44', fill: '#202026' },
} as const;

type SceneNodes = Scene['nodes'];

/**
 * Nodes of the scene on screen. A node equal to the one already shown keeps its object, and each
 * `PreviewNode` subscribes to its own: an edit re-renders the nodes it changed, not the screen (§5.2).
 */
const sceneStore = {
  nodes: {} as SceneNodes,
  texts: new Map<string, string>(),
  listeners: new Set<() => void>(),
  set(next: SceneNodes) {
    const nodes: SceneNodes = {};
    const texts = new Map<string, string>();
    for (const [id, node] of Object.entries(next)) {
      const text = JSON.stringify(node);
      const before = this.nodes[id];
      nodes[id] = before && this.texts.get(id) === text ? before : node;
      texts.set(id, text);
    }
    this.nodes = nodes;
    this.texts = texts;
    for (const listener of this.listeners) listener();
  },
  subscribe(listener: () => void) {
    sceneStore.listeners.add(listener);
    return () => sceneStore.listeners.delete(listener);
  },
};

const FrameContext = createContext<{
  colors: (typeof palette)[keyof typeof palette];
  libraries: Libraries;
}>({ colors: palette.light, libraries: new Map() });

// Named apart from the memoized component, which is the one the tree must use for its children.
const PreviewNode = memo(function PreviewNodeView({ id, depth }: { id: string; depth: number }) {
  const node = useSyncExternalStore(sceneStore.subscribe, () => sceneStore.nodes[id]);
  const { colors, libraries } = useContext(FrameContext);
  // Slots: the child node goes in as a prop. A component-type prop gets a component that draws it;
  // the function is kept while the node is, or the library would mount it again on every render.
  const slotProps = useMemo(() => {
    const props: Record<string, unknown> = {};
    for (const [prop, slot] of Object.entries(node?.slots ?? {})) {
      const element = <PreviewNode key={slot.id} id={slot.id} depth={depth + 1} />;
      props[prop] = slot.component ? () => element : element;
    }
    return props;
  }, [node, depth]);
  if (!node || depth > 64) return null;
  const children = node.children.map((child) => (
    <PreviewNode key={child} id={child} depth={depth + 1} />
  ));
  // Text-like props are shown so the screen reads like the real one; nothing is evaluated.
  const shown = Object.entries(node.props)
    .filter(([, value]) => typeof value === 'string' || typeof value === 'number')
    .slice(0, 2)
    .map(([name, value]) => `${name}: ${String(value)}`)
    .join(' · ');
  const placeholder = (
    <View
      style={{
        borderWidth: 1,
        borderStyle: node.kind === 'code' ? 'dashed' : 'solid',
        borderColor: colors.line,
        borderRadius: 6,
        backgroundColor: colors.fill,
        padding: 6,
        gap: 4,
      }}
    >
      <Text style={{ color: colors.fg, fontSize: 11, fontFamily: 'ui-monospace, monospace' }}>
        {node.label}
      </Text>
      {shown && <Text style={{ color: colors.muted, fontSize: 11 }}>{shown}</Text>}
      {Object.keys(node.slots ?? {}).map((prop) => (
        <PreviewNode key={prop} id={node.slots?.[prop]?.id ?? ''} depth={depth + 1} />
      ))}
      {children}
    </View>
  );
  const real = node.ref ? libraries.get(node.ref.package)?.[node.ref.component] : undefined;
  if (node.container && isRenderable(real)) {
    // A layout container is its own box: with a wrapper around it, `flex` and `flexDirection`
    // would lay out the wrapper and leave the children where they were. Empty, it shows where
    // components can be dropped; the outline exists only here, never in the exported screen.
    const hint = node.container.hint;
    const empty = hint
      ? {
          minHeight: 64,
          borderWidth: 1,
          borderStyle: 'dashed',
          borderColor: colors.line,
          borderRadius: 4,
          alignItems: 'center',
          justifyContent: 'center',
        }
      : undefined;
    // A ScrollView lays its children out in its content, as the exported screen does.
    const scroll = node.ref !== undefined && isScrollView(node.ref);
    const emptyScroll = scroll && empty ? splitScrollStyle(empty) : undefined;
    const { style, content } = scroll
      ? splitScrollStyle(node.style)
      : { style: node.style, content: undefined };
    return createElement<Record<string, unknown>>(
      real as Parameters<typeof createElement<Record<string, unknown>>>[0],
      {
        ...node.props,
        dataSet: { nodeId: node.selectId ?? id, ...(node.selectId ? { part: '' } : {}) },
        ...(scroll
          ? {
              style: emptyScroll ? [emptyScroll.style, style] : style,
              contentContainerStyle: emptyScroll ? [emptyScroll.content, content] : content,
            }
          : { style: empty ? [empty, style] : style }),
      },
      ...(hint
        ? [
            <Text key="hint" style={{ color: colors.muted, fontSize: 11, textAlign: 'center' }}>
              {node.label} · {hint}
            </Text>,
          ]
        : children),
    );
  }
  const defaultEntries = Object.entries(node.props).filter(([name]) => /^default[A-Z]/.test(name));
  const defaultKey = defaultEntries.length > 0 ? JSON.stringify(defaultEntries) : undefined;
  const runtimeProps: Record<string, unknown> = { ...node.props, ...slotProps };
  for (const [propName, propVal] of Object.entries(runtimeProps)) {
    if (
      /^on[A-Z]/.test(propName) &&
      typeof propVal === 'string' &&
      (propVal === '{ƒ}' || /^\{[a-zA-Z]+\..+\}$/.test(propVal))
    ) {
      runtimeProps[propName] = NOOP;
    }
  }
  return (
    <View
      dataSet={{ nodeId: node.selectId ?? id, ...(node.selectId ? { part: '' } : {}) }}
      style={node.style}
    >
      {isRenderable(real) ? (
        <Guard fallback={placeholder} attempt={node}>
          {createElement(
            real,
            { ...(defaultKey !== undefined ? { key: defaultKey } : {}), ...runtimeProps },
            ...children,
          )}
        </Guard>
      ) : (
        placeholder
      )}
    </View>
  );
});

const GENERIC_FONT =
  /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont|system|inherit|initial|unset)$/i;
const aliasedFonts = new Set<string>();
let seenRules = -1;
let probe: CanvasRenderingContext2D | null | undefined;

/** A family the machine lacks measures the same as the generic it falls back to, twice. */
function fontMissing(family: string): boolean {
  probe ??= document.createElement('canvas').getContext('2d');
  if (!probe) return false;
  const width = (font: string) => {
    probe!.font = `32px ${font}`;
    return probe!.measureText('mmmmmmmmmmlliWQ@').width;
  };
  return (
    width(`"${family}", monospace`) === width('monospace') &&
    width(`"${family}", serif`) === width('serif')
  );
}

/**
 * App fonts (bundled in the native app, not in the library) are missing here, and the browser
 * would draw them with its serif default. Each missing family is aliased to the system sans, in
 * the weight its name states, as React Native font names do (`Brand-Bold`). An approximation.
 */
function aliasMissingFonts(root: HTMLElement): void {
  // Styles from `StyleSheet.create` are CSS rules; plain style objects are inline.
  const declared = [...root.querySelectorAll<HTMLElement>('[style*="font-family"]')].map(
    (element) => element.style.fontFamily,
  );
  const rules = [...document.styleSheets].flatMap((sheet) => {
    try {
      return [...sheet.cssRules];
    } catch {
      return [];
    }
  });
  if (rules.length !== seenRules) {
    seenRules = rules.length;
    for (const rule of rules)
      if (rule instanceof CSSStyleRule) declared.push(rule.style.fontFamily);
  }
  const faces: string[] = [];
  for (const value of new Set(declared)) {
    // A list already names its own fallbacks.
    const family = value.includes(',') ? '' : value.trim().replace(/^["']|["']$/g, '');
    if (!family || GENERIC_FONT.test(family) || aliasedFonts.has(family)) continue;
    aliasedFonts.add(family);
    if (!/^[\w .-]+$/.test(family) || !fontMissing(family)) continue;
    const weight = /black|heavy|bold/i.test(family)
      ? ' Bold'
      : /medium|semi/i.test(family)
        ? ' Medium'
        : /light|thin/i.test(family)
          ? ' Light'
          : '';
    const sources = ['Helvetica Neue', 'Segoe UI', 'Roboto', 'Arial']
      .flatMap((name) => (weight ? [`${name}${weight}`, name] : [name]))
      .map((name) => `local("${name}")`)
      .join(', ');
    faces.push(`@font-face { font-family: "${family}"; src: ${sources}; }`);
  }
  if (faces.length === 0) return;
  const style = document.createElement('style');
  style.textContent = faces.join('\n');
  document.head.append(style);
}

/**
 * Box of a sheet or dialog: what its modal draws short of the whole screen (the sheet, the card),
 * so the dimmed backdrop still lets through to the nodes behind. A full-screen modal is the screen.
 */
function modalBox(modal: Element): DOMRect {
  const full = modal.getBoundingClientRect();
  const parts: DOMRect[] = [];
  const visit = (element: Element) => {
    for (const child of element.children) {
      const box = child.getBoundingClientRect();
      if (box.width < full.width - 1 || box.height < full.height - 1) {
        if (box.width > 0 && box.height > 0) parts.push(box);
      } else visit(child);
    }
  };
  visit(modal);
  if (parts.length === 0) return full;
  const left = Math.min(...parts.map((box) => box.left));
  const top = Math.min(...parts.map((box) => box.top));
  return new DOMRect(
    left,
    top,
    Math.max(...parts.map((box) => box.right)) - left,
    Math.max(...parts.map((box) => box.bottom)) - top,
  );
}

/**
 * The text drawn at a point, with the node it belongs to and how it is set: the editor matches it
 * to the prop that holds it and opens an input right over it.
 */
function textAt(x: number, y: number): Partial<Extract<FrameMessage, { type: 'rnjb:text' }>> {
  const element = document.elementFromPoint(x, y);
  const owner = element?.closest<HTMLElement>('[data-node-id]');
  const nodeId = owner?.dataset['nodeId'];
  // Text inside an instance belongs to its component: its value is set in the instance's props.
  if (!element || !nodeId || owner?.hasAttribute('data-part')) return {};
  const field =
    element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      ? element.value || element.placeholder
      : undefined;
  const own = [...element.childNodes].some(
    (child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim(),
  );
  const text = field ?? (own ? (element.textContent ?? '') : '');
  if (!text.trim()) return {};
  const box = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const fontSize = Number.parseFloat(style.fontSize) || 14;
  return {
    nodeId,
    text,
    rect: { x: box.x, y: box.y, width: box.width, height: box.height },
    fontSize,
    fontWeight: style.fontWeight,
    textAlign: style.textAlign,
    multiline: box.height > fontSize * 2.2,
  };
}

const MIN_OVERLAY_HIT = 56;

function collectRects(root: HTMLElement): Record<string, NodeRect> {
  const origin = root.getBoundingClientRect();
  const rects: Record<string, NodeRect> = {};
  for (const element of root.querySelectorAll<HTMLElement>('[data-node-id]')) {
    const id = element.dataset['nodeId'];
    // Parts of an instance share its id: the outermost element, which comes first, is its box.
    if (!id || rects[id]) continue;
    let box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) {
      // An overlay leaves its own node empty in the layout.
      const modal = element.querySelector(':scope > [data-rnjb-modal]');
      if (modal) {
        box = modalBox(modal);
        // An empty sheet is a sliver: it keeps a height that can be clicked and dropped into.
        const grow = Math.max(0, MIN_OVERLAY_HIT - box.height);
        box = new DOMRect(box.x, box.y - grow, box.width, box.height + grow);
      }
    }
    rects[id] = { x: box.x - origin.x, y: box.y - origin.y, width: box.width, height: box.height };
  }
  return rects;
}

/**
 * `react-native` is already here as react-native-web: its primitives render without a bundle
 * (its own sources are Flow for native and cannot be compiled for the web).
 */
const BUILT_IN: Libraries = new Map([
  ['react-native', previewReactNative],
  // The layout's SafeAreaView: the frame already sits between the device's insets.
  [
    'react-native-safe-area-context',
    previewShims['react-native-safe-area-context'] as Record<string, unknown>,
  ],
]);

/** Whether something under `target` can still scroll in the wheel's direction. */
function canScroll(target: EventTarget | null, deltaX: number, deltaY: number): boolean {
  for (
    let element = target instanceof Element ? target : null;
    element;
    element = element.parentElement
  ) {
    const style = getComputedStyle(element);
    const y = /(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight;
    const x = /(auto|scroll)/.test(style.overflowX) && element.scrollWidth > element.clientWidth;
    if (y && deltaY > 0 && element.scrollTop + element.clientHeight < element.scrollHeight - 1)
      return true;
    if (y && deltaY < 0 && element.scrollTop > 0) return true;
    if (x && deltaX > 0 && element.scrollLeft + element.clientWidth < element.scrollWidth - 1)
      return true;
    if (x && deltaX < 0 && element.scrollLeft > 0) return true;
  }
  return false;
}

/**
 * The editor pans and zooms its canvas with the wheel and the trackpad. Over the screen the
 * frame keeps the wheel only while its own content scrolls (§11.8); a pinch always goes out.
 */
function forwardWheel(event: WheelEvent) {
  const zoom = event.ctrlKey || event.metaKey;
  if (!zoom && canScroll(event.target, event.deltaX, event.deltaY)) return;
  event.preventDefault();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
  post({
    type: 'rnjb:wheel',
    deltaX: event.deltaX * unit,
    deltaY: event.deltaY * unit,
    zoom,
    x: event.clientX,
    y: event.clientY,
  });
}

// Safari reports a trackpad pinch as gesture events, not ctrl + wheel: each change goes out as the
// wheel delta that zooms the canvas by the same ratio (the canvas zooms by exp(-deltaY / 100)).
let gestureScale = 1;
function forwardGesture(event: Event) {
  event.preventDefault();
  const gesture = event as Event & { scale: number; clientX: number; clientY: number };
  if (event.type === 'gesturechange' && gesture.scale > 0) {
    post({
      type: 'rnjb:wheel',
      deltaX: 0,
      deltaY: -Math.log(gesture.scale / gestureScale) * 100,
      zoom: true,
      x: gesture.clientX,
      y: gesture.clientY,
    });
  }
  gestureScale = event.type === 'gesturechange' ? gesture.scale : 1;
}
const GESTURES = ['gesturestart', 'gesturechange', 'gestureend'];

function Frame() {
  const [state, setState] = useState<RenderMessage | undefined>();
  const [libraries, setLibraries] = useState<Libraries>(BUILT_IN);
  const rootRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    window.addEventListener('wheel', forwardWheel, { passive: false });
    for (const type of GESTURES) window.addEventListener(type, forwardGesture);
    return () => {
      window.removeEventListener('wheel', forwardWheel);
      for (const type of GESTURES) window.removeEventListener(type, forwardGesture);
    };
  }, []);

  useLayoutEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const parsed = hostMessageSchema.safeParse(event.data);
      if (!parsed.success) {
        post({ type: 'rnjb:error', message: 'Invalid message from the editor' });
        return;
      }
      const message = parsed.data;
      if (message.type === 'rnjb:render') {
        sceneStore.set(message.scene.nodes);
        setState(message);
        return;
      }
      if (message.type === 'rnjb:text-at') {
        post({ type: 'rnjb:text', id: message.id, ...textAt(message.x, message.y) });
        return;
      }
      try {
        const exported = loadBundle(message.globalName, message.code);
        setLibraries((previous) => new Map(previous).set(message.package, exported));
        post({ type: 'rnjb:library-loaded', key: message.key });
      } catch (error) {
        // A missing shim lands here: the library's components stay placeholders.
        post({
          type: 'rnjb:library-failed',
          key: message.key,
          message: error instanceof Error ? error.message : 'load failed',
        });
      }
    };
    window.addEventListener('message', onMessage);
    post({ type: 'rnjb:ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const reported = useRef('');
  useLayoutEffect(() => {
    if (state && rootRef.current) {
      aliasMissingFonts(rootRef.current);
      const rects = collectRects(rootRef.current);
      reported.current = JSON.stringify(rects);
      post({ type: 'rnjb:rects', screenId: state.scene.screenId, rects });
    }
  }, [state, libraries]);

  // A component can change its own layout after the render the editor asked for (a sheet that
  // slides in from an effect, a font that arrives): the geometry is reported again when it differs.
  const screenId = state?.scene.screenId;
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || screenId === undefined) return;
    let frame = 0;
    const report = () => {
      frame = 0;
      const rects = collectRects(root);
      const text = JSON.stringify(rects);
      if (text === reported.current) return;
      reported.current = text;
      post({ type: 'rnjb:rects', screenId, rects });
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(report);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    document.fonts.addEventListener('loadingdone', schedule);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', schedule);
      cancelAnimationFrame(frame);
    };
  }, [screenId]);

  const theme = state?.theme ?? 'light';
  // Stable while the theme and the libraries are: a new value would re-render every node.
  const frameContext = useMemo(() => ({ colors: palette[theme], libraries }), [theme, libraries]);
  if (!state) return null;
  const colors = frameContext.colors;
  return (
    <div
      ref={rootRef}
      style={{
        width: state.size.width,
        height: state.size.height,
        background: colors.bg,
        overflow: 'hidden',
        // A flex column, like the native root view: a root with `flex: 1` fills the screen.
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <FrameContext.Provider value={frameContext}>
        <PreviewNode id={state.scene.rootId} depth={0} />
      </FrameContext.Provider>
    </div>
  );
}

/** Entry point of the preview page: mounts the frame and starts listening to the editor. */
export function mountFrame(container: HTMLElement): void {
  document.documentElement.style.margin = '0';
  document.body.style.margin = '0';
  installHostRuntime();
  AppRegistry.registerComponent('RnjbPreview', () => Frame);
  AppRegistry.runApplication('RnjbPreview', { rootTag: container });
}
