import { describe, expect, it } from 'vitest';
import type { RnjbDocument, Screen } from '@rnjb/core';
import { propSources } from './prop-sources.ts';

describe('propSources', () => {
  it('offers hook results (not effects) and the fields of the screen form', () => {
    const screen = {
      id: 'a',
      logic: {
        blocks: [],
        hooks: [
          { id: 'h', hook: 'useCart', library: 'x', version: '*', bindings: {}, dependencies: [] },
          {
            id: 'e',
            hook: 'useEffect',
            library: 'react',
            version: '*',
            bindings: {},
            dependencies: [],
          },
        ],
      },
    } as unknown as Screen;
    const document = {
      forms: [
        {
          id: 'f',
          screenId: 'a',
          name: 'Login',
          dynamic: false,
          fields: [{ id: 'x', name: 'email', type: 'email', required: true, messages: {} }],
        },
      ],
    } as unknown as RnjbDocument;
    expect(propSources(document, screen)).toEqual([
      {
        kind: 'hook',
        label: 'cartResult',
        origin: 'useCart',
        value: { type: 'expression', code: 'cartResult' },
      },
      {
        kind: 'form',
        label: "form.watch('email')",
        origin: 'Login',
        value: { type: 'binding', source: 'form', path: 'email' },
      },
    ]);
  });
});
