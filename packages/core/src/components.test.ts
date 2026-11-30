import { applyPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import {
  addConnection,
  applyCommand,
  createDocument,
  duplicateScreen,
  insertNode,
  moveScreenOnBoard,
  removeNode,
  renameScreen,
  setConnectionTarget,
  setInitialScreen,
  setProp,
  type CommandContext,
} from './commands.ts';
import {
  createComponent,
  detachInstance,
  exposeProp,
  insertComponentFromBlock,
  instancesOf,
  moveHookToOwner,
  ownerOf,
  removeComponent,
  renameComponentProp,
  unexposeProp,
} from './components.ts';
import { captureNode, restoreNode } from './trash.ts';
import { extractFragment, insertFragment } from './fragment.ts';
import { resolveInsertion } from './nesting.ts';
import type { ComponentNode, RnjbDocument } from './entities.ts';
import type { RnjbError } from './errors.ts';

const ref = { package: 'react-native', component: 'View', version: '*' };
const view = (id: string, extra: Partial<ComponentNode> = {}): ComponentNode => ({
  id,
  kind: 'component',
  ref,
  props: {},
  children: [],
  layout: {},
  spacing: {},
  ...extra,
});

const ctx: CommandContext = {
  ids: { next: () => 'gen' },
  clock: { now: () => '2026-01-01T00:00:00.000Z' },
};

function docWithComponent(): RnjbDocument {
  const base = createDocument(
    {
      kind: 'journey',
      name: 'T',
      slug: 'tst',
      profile: { id: 'p', version: '1.0.0' },
      libraries: [],
      platformVersion: '0.0.0-test',
      formatVersion: 1,
    },
    ctx.clock,
  );
  return {
    ...base,
    screens: [
      {
        id: 's1',
        name: 'A',
        rootId: 'sr',
        nodes: { sr: view('sr', { children: ['i1'] }), i1: view('i1', { instanceOf: 'c1' }) },
        states: [],
        logic: { hooks: [], blocks: [] },
      },
    ],
    components: [
      {
        id: 'c1',
        name: 'OfferCard',
        rootId: 'r',
        nodes: { r: view('r') },
        logic: { hooks: [], blocks: [] },
        props: [],
      },
    ],
  };
}

describe('journey components', () => {
  it('finds a component like a screen', () => {
    const next = applyCommand(
      docWithComponent(),
      insertNode({ screenId: 'c1', parentId: 'r', index: 0, node: view('t') }),
      ctx,
    ).document;
    expect(next.components?.[0]?.nodes.r?.children).toHaveLength(1);
  });

  it('lists the instances of a component', () => {
    expect(instancesOf(docWithComponent(), 'c1')).toEqual([{ screenId: 's1', nodeId: 'i1' }]);
  });

  it('throws RNJB-602 for an unknown owner', () => {
    try {
      applyCommand(docWithComponent(), (draft) => void ownerOf(draft, 'nope'), ctx);
      expect.unreachable();
    } catch (error) {
      expect((error as RnjbError).code).toBe('RNJB-602');
    }
  });

  it('screen-only commands throw RNJB-602 for a component id', () => {
    const doc: RnjbDocument = {
      ...docWithComponent(),
      connections: [{ id: 'k1', fromScreenId: 's1', toScreenId: 's1', params: [] }],
    };
    const commands = [
      setInitialScreen('c1'),
      moveScreenOnBoard('c1', { x: 0, y: 0 }),
      addConnection({ fromScreenId: 'c1', toScreenId: 's1', params: [] }),
      addConnection({ fromScreenId: 's1', toScreenId: 'c1', params: [] }),
      setConnectionTarget('k1', 'c1'),
      duplicateScreen('c1', 'Copy'),
      renameScreen('c1', 'x'),
    ];
    for (const command of commands) {
      expect(() => applyCommand(doc, command, ctx)).toThrow(
        expect.objectContaining({ code: 'RNJB-602' }),
      );
    }
  });
});

describe('component commands', () => {
  let n = 0;
  const cx: CommandContext = {
    ids: { next: () => `n${++n}` },
    clock: { now: () => '2026-01-01T00:00:00.000Z' },
  };
  const lit = (value: string | number | boolean) => ({ type: 'literal' as const, value });

  function screenDoc(): RnjbDocument {
    const base = docWithComponent();
    return {
      ...base,
      screens: [
        {
          id: 's1',
          name: 'A',
          rootId: 'sr',
          nodes: {
            sr: view('sr', { children: ['a', 'i1'] }),
            a: view('a', {
              children: ['b'],
              layout: { flex: 1 },
              spacing: { gap: { type: 'literal', value: 4 } },
            }),
            b: view('b', { props: { title: lit('Hi') } }),
            i1: view('i1', { instanceOf: 'c1' }),
          },
          states: [],
          logic: {
            hooks: [
              {
                id: 'h1',
                hook: 'useX',
                library: 'l',
                version: '1',
                bindings: {},
                dependencies: [],
              },
            ],
            blocks: [],
          },
        },
        {
          id: 's2',
          name: 'B',
          rootId: 'r2',
          nodes: { r2: view('r2', { children: ['i2'] }), i2: view('i2', { instanceOf: 'c1' }) },
          states: [],
          logic: { hooks: [], blocks: [] },
        },
      ],
      components: [
        {
          id: 'c1',
          name: 'OfferCard',
          rootId: 'r',
          nodes: {
            r: view('r', { children: ['t'] }),
            t: view('t', { props: { title: lit('Hello') } }),
          },
          logic: { hooks: [], blocks: [] },
          props: [],
        },
      ],
    };
  }

  it('creates a component from a node and leaves an instance', () => {
    let ids: [string, string] = ['', ''];
    const doc = applyCommand(
      screenDoc(),
      createComponent('s1', ['a'], 'Card', (c, i) => (ids = [c, i])),
      cx,
    ).document;
    const comp = doc.components?.find((c) => c.id === ids[0]);
    expect(comp).toMatchObject({ name: 'Card', rootId: 'a', props: [] });
    expect(Object.keys(comp?.nodes ?? {}).sort()).toEqual(['a', 'b']);
    const inst = doc.screens[0]?.nodes[ids[1]] as ComponentNode;
    expect(inst).toMatchObject({ instanceOf: ids[0], children: [], layout: {}, spacing: {} });
    expect(comp?.nodes.a).toMatchObject({
      layout: { flex: 1 },
      spacing: { gap: { type: 'literal', value: 4 } },
    });
    expect(doc.screens[0]?.nodes.sr?.children).toEqual([ids[1], 'i1']);
    expect(doc.screens[0]?.nodes.a).toBeUndefined();
  });

  it('undo of createComponent restores the nodes', () => {
    const before = screenDoc();
    const { document, inversePatches } = applyCommand(
      before,
      createComponent('s1', ['a'], 'Card'),
      cx,
    );
    expect(applyPatches(document, inversePatches)).toEqual(before);
  });

  it('rejects an invalid or taken component name', () => {
    for (const name of ['card', 'OfferCard', 'A-b']) {
      expect(() => applyCommand(screenDoc(), createComponent('s1', ['a'], name), cx)).toThrow(
        expect.objectContaining({ code: 'RNJB-609' }),
      );
    }
  });

  it('a block inserted twice reuses one component', () => {
    const block = { key: 'blk', name: 'offer-card', rootId: 'x', nodes: { x: view('x') } };
    let doc = applyCommand(
      screenDoc(),
      insertComponentFromBlock('s1', 'sr', 0, block),
      cx,
    ).document;
    doc = applyCommand(doc, insertComponentFromBlock('s2', 'r2', 0, block), cx).document;
    const made = doc.components?.filter((c) => c.origin === 'blk') ?? [];
    expect(made).toHaveLength(1);
    expect(made[0]?.name).toBe('OfferCard2');
    expect(instancesOf(doc, made[0]?.id ?? '')).toHaveLength(2);
  });

  it('a linked block brings the texts it uses, without rewriting existing ones', () => {
    const text = (key: string): ComponentNode =>
      view('x', { props: { label: { type: 'string', key } } });
    const block = {
      key: 'blk',
      name: 'offer',
      rootId: 'x',
      nodes: { x: text('new.key') },
      strings: { 'new.key': 'Hola', 'old.key': 'Pisado' },
    };
    const base = screenDoc();
    base.strings['old.key'] = 'Original';
    const { document } = applyCommand(base, insertComponentFromBlock('s1', 'sr', 0, block), cx);
    expect(document.strings['new.key']).toBe('Hola');
    expect(document.strings['old.key']).toBe('Original');
  });

  it('exposing a prop moves its value to every instance', () => {
    const doc = applyCommand(screenDoc(), exposeProp('c1', 't', 'title', 'title'), cx).document;
    expect(doc.components?.[0]?.props).toEqual([{ name: 'title', type: 'string' }]);
    expect(
      doc.components?.[0]?.nodes.t?.kind === 'component' && doc.components[0].nodes.t.props.title,
    ).toEqual({
      type: 'binding',
      source: 'prop',
      path: 'title',
    });
    for (const id of ['i1', 'i2']) {
      const node = Object.values(doc.screens.flatMap((s) => Object.values(s.nodes))).find(
        (x) => x.id === id,
      ) as ComponentNode;
      expect(node.props.title).toEqual(lit('Hello'));
    }
  });

  it('exposing a text gives each instance its own key with the same text', () => {
    const base = screenDoc();
    const chip = base.components?.[0]?.nodes.t as ComponentNode;
    chip.props.title = { type: 'string', key: 'shared' };
    base.strings.shared = 'Hello';
    const doc = applyCommand(base, exposeProp('c1', 't', 'title', 'title'), cx).document;
    expect(doc.components?.[0]?.props).toEqual([{ name: 'title', type: 'string' }]);
    const values = ['i1', 'i2'].map((id) => {
      const node = doc.screens.flatMap((s) => Object.values(s.nodes)).find((x) => x.id === id);
      return (node as ComponentNode).props.title;
    });
    const keys = values.map((v) => (v?.type === 'string' ? v.key : ''));
    expect(keys[0]).not.toBe(keys[1]);
    expect(keys.map((key) => doc.strings[key])).toEqual(['Hello', 'Hello']);
  });

  it('renaming a prop renames it in every instance', () => {
    let doc = applyCommand(screenDoc(), exposeProp('c1', 't', 'title', 'title'), cx).document;
    doc = applyCommand(doc, renameComponentProp('c1', 'title', 'heading'), cx).document;
    expect(doc.components?.[0]?.props[0]?.name).toBe('heading');
    expect((doc.screens[0]?.nodes.i1 as ComponentNode).props).toHaveProperty('heading');
    expect((doc.screens[0]?.nodes.i1 as ComponentNode).props).not.toHaveProperty('title');
    expect((doc.components?.[0]?.nodes.t as ComponentNode).props.title).toMatchObject({
      path: 'heading',
    });
  });

  it("unexposing restores the first instance's value", () => {
    let doc = applyCommand(screenDoc(), exposeProp('c1', 't', 'title', 'title'), cx).document;
    doc = applyCommand(doc, setProp('s1', 'i1', 'title', lit('Custom')), cx).document;
    doc = applyCommand(doc, unexposeProp('c1', 'title'), cx).document;
    expect(doc.components?.[0]?.props).toEqual([]);
    expect((doc.components?.[0]?.nodes.t as ComponentNode).props.title).toEqual(lit('Custom'));
    expect((doc.screens[1]?.nodes.i2 as ComponentNode).props).toEqual({});
  });

  it('detaching copies the nodes with the instance values', () => {
    let doc = applyCommand(screenDoc(), exposeProp('c1', 't', 'title', 'title'), cx).document;
    doc = applyCommand(doc, setProp('s1', 'i1', 'title', lit('Custom')), cx).document;
    doc = applyCommand(doc, detachInstance('s1', 'i1'), cx).document;
    const screen = doc.screens[0];
    expect(screen?.nodes.i1).toBeUndefined();
    const rootId = screen?.nodes.sr?.children[1] as string;
    const copy = screen?.nodes[rootId] as ComponentNode;
    expect(copy.instanceOf).toBeUndefined();
    const child = screen?.nodes[copy.children[0] as string] as ComponentNode;
    expect(child.props.title).toEqual(lit('Custom'));
    expect(instancesOf(doc, 'c1')).toHaveLength(1);
  });

  it('a component with instances cannot be removed', () => {
    expect(() => applyCommand(screenDoc(), removeComponent('c1'), cx)).toThrow(
      expect.objectContaining({ code: 'RNJB-609' }),
    );
    const noInstances: RnjbDocument = { ...screenDoc(), screens: [] };
    expect(applyCommand(noInstances, removeComponent('c1'), cx).document.components).toEqual([]);
  });

  it('a hook moves from the screen to a component', () => {
    const doc = applyCommand(screenDoc(), moveHookToOwner('s1', 'h1', 'c1'), cx).document;
    expect(doc.screens[0]?.logic.hooks).toEqual([]);
    expect(doc.components?.[0]?.logic.hooks.map((h) => h.id)).toEqual(['h1']);
  });

  it('binds screen scope into props when creating a component', () => {
    const doc0 = screenDoc();
    const binding = { type: 'binding' as const, source: 'uiState' as const, path: 'title' };
    const screen = doc0.screens[0]!;
    screen.nodes.b = view('b', { props: { children: binding } });
    doc0.forms = [
      {
        id: 'f',
        screenId: 's1',
        name: 'F',
        dynamic: false,
        fields: [
          { id: 'ff', name: 'x', type: 'string', required: false, messages: {}, nodeId: 'b' },
        ],
      },
    ];
    let ids: [string, string] = ['', ''];
    const doc = applyCommand(
      doc0,
      createComponent('s1', ['a'], 'Card', (c, i) => (ids = [c, i])),
      cx,
    ).document;
    const comp = doc.components?.find((c) => c.id === ids[0]);
    expect(comp?.props).toEqual([{ name: 'children', type: 'unknown' }]);
    expect((comp?.nodes.b as ComponentNode).props.children).toEqual({
      type: 'binding',
      source: 'prop',
      path: 'children',
    });
    expect((doc.screens[0]?.nodes[ids[1]] as ComponentNode).props.children).toEqual(binding);
    expect(doc.forms[0]?.fields[0]).not.toHaveProperty('nodeId');
  });

  it('turns expressions reading a screen hook into props of the component', () => {
    const doc0 = screenDoc();
    const screen = doc0.screens[0]!;
    screen.logic.hooks = [
      {
        id: 'h1',
        hook: 'useState',
        name: 'open',
        library: 'react',
        version: '1',
        bindings: {},
        dependencies: [],
      },
    ];
    screen.nodes.b = view('b', {
      props: {
        visible: { type: 'expression', code: 'open' },
        onPress: { type: 'expression', code: '() => setOpen(true)' },
        label: { type: 'expression', code: 'route.open' },
      },
    });
    let ids: [string, string] = ['', ''];
    const doc = applyCommand(
      doc0,
      createComponent('s1', ['a'], 'Card', (c, i) => (ids = [c, i])),
      cx,
    ).document;
    const comp = doc.components?.find((c) => c.id === ids[0]);
    expect(comp?.props.map((p) => p.name).sort()).toEqual(['onPress', 'visible']);
    const inner = (comp?.nodes.b as ComponentNode).props;
    expect(inner.visible).toEqual({ type: 'binding', source: 'prop', path: 'visible' });
    expect(inner.label).toEqual({ type: 'expression', code: 'route.open' });
    const instance = doc.screens[0]?.nodes[ids[1]] as ComponentNode;
    expect(instance.props.visible).toEqual({ type: 'expression', code: 'open' });
    expect(instance.props.onPress).toEqual({ type: 'expression', code: '() => setOpen(true)' });
  });

  it('a hook cannot move while its screen still reads its result', () => {
    const useState = (id: string, name: string, extra = {}) => ({
      id,
      hook: 'useState',
      name,
      library: 'react',
      version: '1',
      bindings: {},
      dependencies: [],
      ...extra,
    });
    const reads = (patch: (screen: RnjbDocument['screens'][number]) => void) => {
      const doc0 = screenDoc();
      const screen = doc0.screens[0]!;
      screen.logic.hooks = [useState('h1', 'open')];
      patch(screen);
      return () => applyCommand(doc0, moveHookToOwner('s1', 'h1', 'c1'), cx);
    };
    const refused = expect.objectContaining({ code: 'RNJB-603' });
    expect(
      reads((s) => {
        s.nodes.b = view('b', { props: { x: { type: 'expression', code: 'open' } } });
      }),
    ).toThrow(refused);
    expect(
      reads((s) => {
        s.nodes.b = view('b', { props: { x: { type: 'expression', code: '() => setOpen(1)' } } });
      }),
    ).toThrow(refused);
    expect(
      reads((s) => {
        s.logic.blocks = [{ id: 'k', source: 'const x = open;', imports: [] }] as never;
      }),
    ).toThrow(refused);
    expect(
      reads((s) => {
        s.logic.hooks.push(useState('h2', 'other', { bindings: { initial: 'open' } }));
      }),
    ).toThrow(refused);
    expect(
      reads((s) => {
        s.nodes.b = view('b', { props: { x: { type: 'expression', code: 'route.open' } } });
      }),
    ).not.toThrow();
  });

  it('renaming a prop rewrites the component code', () => {
    const doc0 = screenDoc();
    const c = doc0.components![0]!;
    c.props = [{ name: 'title', type: 'string' }];
    c.logic.hooks = [
      {
        id: 'hm',
        hook: 'useMemo',
        library: 'react',
        version: '1',
        bindings: {},
        dependencies: [],
        body: { language: 'ts', source: '() => title.length + a.title', imports: [] },
      },
    ];
    const doc = applyCommand(doc0, renameComponentProp('c1', 'title', 'heading'), cx).document;
    expect(doc.components?.[0]?.logic.hooks[0]?.body?.source).toBe(
      '() => heading.length + a.title',
    );
  });

  it('detaching a component with logic is refused', () => {
    const doc0 = screenDoc();
    doc0.components![0]!.logic.hooks = [
      { id: 'hm', hook: 'useMemo', library: 'react', version: '1', bindings: {}, dependencies: [] },
    ];
    expect(() => applyCommand(doc0, detachInstance('s1', 'i1'), cx)).toThrow(
      expect.objectContaining({ code: 'RNJB-609' }),
    );
  });
});

describe('instances are leaves', () => {
  const cx: CommandContext = {
    ids: { next: () => `x${Math.random()}` },
    clock: { now: () => '2026-01-01T00:00:00.000Z' },
  };

  it('a drop onto an instance lands after it, never inside', () => {
    const doc = docWithComponent();
    const target = resolveInsertion(doc.screens[0]!, 'i1', undefined, () => undefined);
    expect(target).toMatchObject({ parentId: 'sr', index: 1 });
  });

  it('refuses a child under an instance', () => {
    expect(() =>
      applyCommand(
        docWithComponent(),
        insertNode({ screenId: 's1', parentId: 'i1', node: view('n') }),
        cx,
      ),
    ).toThrow(expect.objectContaining({ code: 'RNJB-609' }));
  });

  it('pasting an instance into a component is refused', () => {
    const doc = docWithComponent();
    const fragment = extractFragment(doc.screens[0]!, ['i1'])!;
    expect(() => applyCommand(doc, insertFragment('c1', 'r', 0, fragment), cx)).toThrow(
      expect.objectContaining({ code: 'RNJB-609' }),
    );
  });

  it('inserting an instance of a component the journey lacks is refused', () => {
    const doc = docWithComponent();
    const fragment = extractFragment(doc.screens[0]!, ['i1'])!;
    const bare: RnjbDocument = { ...doc, components: [] };
    expect(() => applyCommand(bare, insertFragment('s1', 'sr', 0, fragment), cx)).toThrow(
      expect.objectContaining({ code: 'RNJB-609' }),
    );
    // With the component present the same paste works.
    expect(() => applyCommand(doc, insertFragment('s1', 'sr', 0, fragment), cx)).not.toThrow();
  });
});

describe('trash inside a component', () => {
  const cx: CommandContext = {
    ids: { next: () => 'gen' },
    clock: { now: () => '2026-01-01T00:00:00.000Z' },
  };

  it('captures and restores a node of a component', () => {
    const base = docWithComponent();
    base.components![0]!.nodes = { r: view('r', { children: ['t'] }), t: view('t') };
    const payload = captureNode(base, 'c1', 't');
    expect(payload).toMatchObject({ screenId: 'c1', parentId: 'r', index: 0, nodeId: 't' });
    const removed = applyCommand(base, removeNode('c1', 't'), cx).document;
    expect(removed.components?.[0]?.nodes.t).toBeUndefined();
    const back = applyCommand(removed, restoreNode(payload), cx).document;
    expect(back.components?.[0]).toEqual(base.components?.[0]);
  });
});
