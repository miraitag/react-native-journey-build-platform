import { describe, expect, it } from 'vitest';
import { addScreen, applyCommand, createDocument, type CommandContext } from './commands.ts';
import {
  addHook,
  hookDeclaration,
  hookVariables,
  moveHook,
  moveHookTo,
  removeHook,
  setHookBody,
  updateHook,
} from './logic.ts';
import { RnjbError } from './errors.ts';

function setup() {
  let n = 0;
  const ctx: CommandContext = {
    ids: { next: () => `id${++n}` },
    clock: { now: () => '2026-01-01T00:00:00.000Z' },
  };
  let screenId = '';
  let doc = createDocument(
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
  doc = applyCommand(
    doc,
    addScreen(
      { name: 'A', root: { package: 'react-native', component: 'View', version: '*' } },
      (id) => (screenId = id),
    ),
    ctx,
  ).document;
  return { ctx, doc, screenId };
}

const codeOf = (action: () => unknown) => {
  try {
    action();
  } catch (error) {
    return error instanceof RnjbError ? error.code : 'other';
  }
  return 'none';
};

describe('screen logic', () => {
  it('adds hooks, links dependencies and drops links when a hook is removed', () => {
    const { ctx, doc, screenId } = setup();
    let a = '';
    let b = '';
    const input = { library: '@tanstack/react-query', version: '5.0.0' };
    let next = applyCommand(
      doc,
      addHook(screenId, { hook: 'useQuery', ...input }, (id) => (a = id)),
      ctx,
    ).document;
    next = applyCommand(
      next,
      addHook(screenId, { hook: 'useUser', ...input }, (id) => (b = id)),
      ctx,
    ).document;
    next = applyCommand(
      next,
      updateHook(screenId, b, { dependencies: [a], bindings: { id: 'param.id' } }),
      ctx,
    ).document;
    expect(next.screens[0]?.logic.hooks[1]).toMatchObject({
      dependencies: [a],
      bindings: { id: 'param.id' },
    });

    next = applyCommand(next, removeHook(screenId, a), ctx).document;
    expect(next.screens[0]?.logic.hooks[0]?.dependencies).toEqual([]);
  });

  it('rejects cycles, unknown hooks and invalid names', () => {
    const { ctx, doc, screenId } = setup();
    let a = '';
    let b = '';
    const input = { library: 'x', version: '1.0.0' };
    let next = applyCommand(
      doc,
      addHook(screenId, { hook: 'useA', ...input }, (id) => (a = id)),
      ctx,
    ).document;
    next = applyCommand(
      next,
      addHook(screenId, { hook: 'useB', ...input }, (id) => (b = id)),
      ctx,
    ).document;
    next = applyCommand(next, updateHook(screenId, a, { dependencies: [b] }), ctx).document;

    expect(
      codeOf(() => applyCommand(next, updateHook(screenId, b, { dependencies: [a] }), ctx)),
    ).toBe('RNJB-603');
    expect(
      codeOf(() => applyCommand(next, updateHook(screenId, a, { dependencies: [a] }), ctx)),
    ).toBe('RNJB-603');
    expect(
      codeOf(() => applyCommand(next, updateHook(screenId, a, { dependencies: ['nope'] }), ctx)),
    ).toBe('RNJB-608');
    expect(
      codeOf(() => applyCommand(next, addHook(screenId, { hook: 'notAHook', ...input }), ctx)),
    ).toBe('RNJB-609');
    expect(codeOf(() => applyCommand(next, addHook('nope', { hook: 'useX', ...input }), ctx))).toBe(
      'RNJB-602',
    );
    expect(
      codeOf(() => applyCommand(next, updateHook(screenId, a, { bindings: { '': 'x' } }), ctx)),
    ).toBe('RNJB-609');
  });

  it('stores and clears the body of an effect', () => {
    const { ctx, doc, screenId } = setup();
    let id = '';
    let next = applyCommand(
      doc,
      addHook(
        screenId,
        { hook: 'useEffect', library: 'react', version: '19.0.0' },
        (hookId) => (id = hookId),
      ),
      ctx,
    ).document;
    next = applyCommand(
      next,
      setHookBody(screenId, id, { source: 'console.log(1)' }),
      ctx,
    ).document;
    expect(next.screens[0]?.logic.hooks[0]?.body).toMatchObject({
      language: 'ts',
      source: 'console.log(1)',
    });
    next = applyCommand(next, setHookBody(screenId, id, { source: '  ' }), ctx).document;
    expect(next.screens[0]?.logic.hooks[0]?.body).toBeUndefined();
  });

  it('moves hooks, but never before one they depend on', () => {
    const { ctx, doc, screenId } = setup();
    const ids: string[] = [];
    let next = doc;
    for (const hook of ['useA', 'useB', 'useC'])
      next = applyCommand(
        next,
        addHook(screenId, { hook, library: 'x', version: '*' }, (id) => ids.push(id)),
        ctx,
      ).document;
    const [a, b, c] = ids as [string, string, string];
    const order = () => next.screens[0]?.logic.hooks.map((hook) => hook.hook);
    next = applyCommand(next, moveHook(screenId, c, -1), ctx).document;
    expect(order()).toEqual(['useA', 'useC', 'useB']);
    next = applyCommand(next, moveHook(screenId, a, -1), ctx).document;
    expect(order()).toEqual(['useA', 'useC', 'useB']);

    next = applyCommand(next, updateHook(screenId, b, { dependencies: [c] }), ctx).document;
    expect(codeOf(() => applyCommand(next, moveHook(screenId, b, -1), ctx))).toBe('RNJB-603');
    expect(codeOf(() => applyCommand(next, moveHook(screenId, c, 1), ctx))).toBe('RNJB-603');

    // Dragged to any place: first, then last (useB depends on useC, so useC stays above it).
    next = applyCommand(next, moveHookTo(screenId, b, 2), ctx).document;
    expect(order()).toEqual(['useA', 'useC', 'useB']);
    next = applyCommand(next, moveHookTo(screenId, c, 0), ctx).document;
    expect(order()).toEqual(['useC', 'useA', 'useB']);
    expect(codeOf(() => applyCommand(next, moveHookTo(screenId, c, 2), ctx))).toBe('RNJB-603');
  });

  it('names each hook result like the exported view model does', () => {
    const hook = (id: string, name: string) => ({
      id,
      hook: name,
      library: 'x',
      version: '*',
      bindings: {},
      dependencies: [],
    });
    const variables = hookVariables({
      logic: {
        hooks: [hook('1', 'useCart'), hook('2', 'useCart'), hook('3', 'useRoute')],
        blocks: [],
      },
    });
    expect([...variables.values()]).toEqual(['cartResult', 'cartResult2', 'routeResult']);
  });

  it('names a result, and gives a state hook room for its setter', () => {
    const usage = (id: string, hook: string, name?: string) => ({
      id,
      hook,
      library: 'react',
      version: '*',
      bindings: {},
      dependencies: [],
      ...(name ? { name } : {}),
    });
    const variables = hookVariables({
      logic: {
        hooks: [
          usage('a', 'useState', 'count'),
          usage('b', 'useMemo', 'setCount'),
          usage('c', 'useMemo', 'total'),
        ],
        blocks: [],
      },
    });
    // `setCount` is taken by the setter of `count`.
    expect([...variables.values()]).toEqual(['count', 'setCount2', 'total']);

    // `styles` is module-level, and the screen's actions and `goTo` functions share its scope.
    const shared = hookVariables(
      {
        logic: {
          hooks: [usage('a', 'useState', 'styles'), usage('b', 'useMemo', 'submit')],
          blocks: [],
        },
      },
      ['submit', 'goToDetalle'],
    );
    expect([...shared.values()]).toEqual(['styles2', 'submit2']);

    const { ctx, doc, screenId } = setup();
    let id = '';
    let next = applyCommand(
      doc,
      addHook(
        screenId,
        { hook: 'useState', library: 'react', version: '*' },
        (created) => (id = created),
      ),
      ctx,
    ).document;
    next = applyCommand(next, updateHook(screenId, id, { name: ' count ' }), ctx).document;
    expect(next.screens[0]?.logic.hooks[0]?.name).toBe('count');
    expect(codeOf(() => applyCommand(next, updateHook(screenId, id, { name: '1x' }), ctx))).toBe(
      'RNJB-609',
    );
    // A reserved word, or the hook itself, would export code that does not run.
    expect(codeOf(() => applyCommand(next, updateHook(screenId, id, { name: 'class' }), ctx))).toBe(
      'RNJB-609',
    );
    expect(codeOf(() => applyCommand(next, updateHook(screenId, id, { name: 'a$' }), ctx))).toBe(
      'RNJB-609',
    );
    next = applyCommand(next, updateHook(screenId, id, { name: 'useState' }), ctx).document;
    expect([...hookVariables(next.screens[0] as never).values()]).toEqual(['useState2']);
    next = applyCommand(next, updateHook(screenId, id, { name: '' }), ctx).document;
    expect(next.screens[0]?.logic.hooks[0]?.name).toBeUndefined();
  });

  it('keeps the arguments in call order when the file sorts the keys', () => {
    const { ctx, doc, screenId } = setup();
    let id = '';
    let next = applyCommand(
      doc,
      addHook(screenId, { hook: 'useMemo', library: 'react', version: '*' }, (c) => (id = c)),
      ctx,
    ).document;
    next = applyCommand(
      next,
      updateHook(screenId, id, { bindings: { factory: '() => items.length', deps: '[items]' } }),
      ctx,
    ).document;
    const hook = next.screens[0]?.logic.hooks[0];
    if (!hook) throw new Error('no hook');
    // What a saved `.rnjb` reads back: keys in alphabetical order.
    const reopened = { ...hook, bindings: { deps: '[items]', factory: '() => items.length' } };
    expect(hookDeclaration(reopened, 'total')).toBe(
      'const total = useMemo(() => items.length, [items]);',
    );
  });
});
