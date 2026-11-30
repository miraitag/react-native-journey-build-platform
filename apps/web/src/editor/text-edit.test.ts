import { describe, expect, it } from 'vitest';
import type { DocumentNode } from '@rnjb/core';
import { textPropHolding, textPropOf } from './text-edit.ts';

const node = (props: Record<string, unknown>): DocumentNode =>
  ({
    kind: 'component',
    id: 'n',
    ref: { package: 'p', component: 'Text', version: '1' },
    props,
    children: [],
  }) as unknown as DocumentNode;

describe('textPropOf', () => {
  it('gives nothing for an instance', () => {
    const instance = { ...node({ title: { type: 'literal', value: 'Hi' } }), instanceOf: 'c1' };
    expect(textPropOf(instance as DocumentNode, {})).toBeUndefined();
  });

  it('prefers a text-like prop and resolves document strings', () => {
    expect(
      textPropOf(
        node({
          tone: { type: 'string', key: 'k.tone' },
          title: { type: 'string', key: 'k.title' },
        }),
        { 'k.title': 'Hola' },
      ),
    ).toEqual({ name: 'title', text: 'Hola' });
    expect(textPropOf(node({ other: { type: 'string', key: 'k' } }), {})).toEqual({
      name: 'other',
      text: '',
    });
  });

  it('accepts string literals only in text-like props', () => {
    expect(textPropOf(node({ label: { type: 'literal', value: 'x' } }), {})).toEqual({
      name: 'label',
      text: 'x',
    });
    expect(textPropOf(node({ tone: { type: 'literal', value: 'a' } }), {})).toBeUndefined();
    expect(textPropOf(node({ title: { type: 'literal', value: 3 } }), {})).toBeUndefined();
    expect(textPropOf(node({ title: { type: 'expression', code: 'x' } }), {})).toBeUndefined();
  });

  it('has no text for code nodes or missing nodes', () => {
    expect(textPropOf(undefined, {})).toBeUndefined();
    expect(
      textPropOf({ kind: 'code', id: 'c', children: [] } as unknown as DocumentNode, {}),
    ).toBeUndefined();
  });
});

describe('textPropHolding', () => {
  const sheet: DocumentNode = {
    id: 'n',
    kind: 'component',
    ref: { package: 'ui', component: 'Sheet', version: '1' },
    props: {
      header: { type: 'literal', value: 'Confirma' },
      body: { type: 'string', key: 'sheet.body' },
      count: { type: 'literal', value: 3 },
    },
    children: [],
    layout: {},
    spacing: {},
  };

  it('finds the prop whose text is the one drawn, literal or document string', () => {
    const strings = { 'sheet.body': 'Revisa los datos' };
    expect(textPropHolding(sheet, strings, 'Confirma')).toBe('header');
    expect(textPropHolding(sheet, strings, ' Revisa los datos ')).toBe('body');
    // A text the component made up, or a number, is not a prop to edit in place.
    expect(textPropHolding(sheet, strings, 'CONFIRMA')).toBeUndefined();
    expect(textPropHolding(sheet, strings, '3')).toBeUndefined();
  });
});
