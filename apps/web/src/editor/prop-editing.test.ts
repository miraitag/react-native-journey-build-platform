import { describe, expect, it } from 'vitest';
import {
  initialPropValue,
  literalToInput,
  orderPropNames,
  parseLiteralInput,
} from './prop-editing.ts';

describe('parseLiteralInput', () => {
  it('parses numbers and rejects what is not one', () => {
    expect(parseLiteralInput('number', ' 16 ')).toEqual({ type: 'literal', value: 16 });
    expect(parseLiteralInput('number', '-2.5')).toEqual({ type: 'literal', value: -2.5 });
    expect(parseLiteralInput('number', '')).toBeUndefined();
    expect(parseLiteralInput('number', 'abc')).toBeUndefined();
    expect(parseLiteralInput('number', 'Infinity')).toBeUndefined();
  });

  it('parses JSON objects and arrays and rejects mismatched JSON', () => {
    expect(parseLiteralInput('object', '{"text":"Hola"}')).toEqual({
      type: 'literal',
      value: { text: 'Hola' },
    });
    expect(parseLiteralInput('object', '[1,2]')).toBeUndefined();
    expect(parseLiteralInput('array', '["a","b"]')).toEqual({
      type: 'literal',
      value: ['a', 'b'],
    });
    expect(parseLiteralInput('array', '{"a":1}')).toBeUndefined();
    expect(parseLiteralInput('object', '{bad')).toBeUndefined();
  });

  it('parses DimensionValue as numbers or percentage/auto strings', () => {
    expect(parseLiteralInput('unknown', '120', 'DimensionValue')).toEqual({
      type: 'literal',
      value: 120,
    });
    expect(parseLiteralInput('unknown', '50%', 'DimensionValue')).toEqual({
      type: 'literal',
      value: '50%',
    });
    expect(parseLiteralInput('unknown', 'auto', 'DimensionValue')).toEqual({
      type: 'literal',
      value: 'auto',
    });
  });

  it('keeps text as typed for the other kinds', () => {
    expect(parseLiteralInput('string', ' hola ')).toEqual({ type: 'literal', value: ' hola ' });
    expect(parseLiteralInput('unknown', '')).toEqual({ type: 'literal', value: '' });
  });
});

describe('literalToInput', () => {
  it('shows null as empty, objects/arrays as JSON and the rest as text', () => {
    expect(literalToInput({ type: 'literal', value: null })).toBe('');
    expect(literalToInput({ type: 'literal', value: 3 })).toBe('3');
    expect(literalToInput({ type: 'literal', value: false })).toBe('false');
    expect(literalToInput({ type: 'literal', value: { text: 'Hi' } })).toBe('{"text":"Hi"}');
    expect(literalToInput({ type: 'literal', value: ['a', 'b'] })).toBe('["a","b"]');
  });
});

describe('initialPropValue', () => {
  it('returns an editable value for every prop kind', () => {
    expect(
      initialPropValue(
        { name: 'items', kind: 'array', item: { kind: 'string' }, optional: false },
        'Chips',
      ),
    ).toEqual({ type: 'literal', value: ['Option 1', 'Option 2'] });
    expect(initialPropValue({ name: 'onPress', kind: 'function', optional: true }, 'Btn')).toEqual({
      type: 'expression',
      code: '() => {}',
    });
    expect(
      initialPropValue({ name: 'icon', kind: 'unknown', slot: 'component', optional: true }, 'Btn'),
    ).toEqual({ type: 'expression', code: '' });
    expect(initialPropValue({ name: 'extra', kind: 'unknown', optional: true }, 'Btn')).toEqual({
      type: 'literal',
      value: '',
    });
  });
});

describe('orderPropNames', () => {
  it('puts set props first, then required ones, each group alphabetical', () => {
    const set = new Set(['style', 'children']);
    const required = new Set(['title']);
    expect(
      orderPropNames(
        ['accessible', 'title', 'style', 'children', 'zIndex'],
        (name) => set.has(name),
        (name) => required.has(name),
      ),
    ).toEqual(['children', 'style', 'title', 'accessible', 'zIndex']);
  });
});
