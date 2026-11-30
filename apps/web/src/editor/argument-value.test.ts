import { describe, expect, it } from 'vitest';
import { modeForType, plainType, readArgument, writeArgument } from './argument-value.ts';

describe('hook arguments', () => {
  it('writes code that compiles whatever is typed', () => {
    expect(writeArgument('text', 'hola "mundo"')).toBe('"hola \\"mundo\\""');
    expect(writeArgument('number', ' 42 ')).toBe('42');
    expect(writeArgument('number', 'abc')).toBe('');
    expect(writeArgument('boolean', 'true')).toBe('true');
    expect(writeArgument('variable', 'count')).toBe('count');
  });

  it('reads stored code back into the control that wrote it', () => {
    const variables = ['count'];
    expect(readArgument('"hola"', variables, 'text')).toEqual({ mode: 'text', value: 'hola' });
    expect(readArgument("'it\\'s'", variables, 'text')).toEqual({ mode: 'text', value: "it's" });
    expect(readArgument('0', variables, 'text')).toEqual({ mode: 'number', value: '0' });
    expect(readArgument('false', variables, 'text')).toEqual({ mode: 'boolean', value: 'false' });
    expect(readArgument('count', variables, 'text')).toEqual({ mode: 'variable', value: 'count' });
    expect(readArgument('count + 1', variables, 'text')).toEqual({
      mode: 'code',
      value: 'count + 1',
    });
    expect(readArgument(undefined, variables, 'number')).toEqual({ mode: 'number', value: '' });
    for (const [mode, value] of [
      ['text', 'a b'],
      ['number', '3.5'],
      ['boolean', 'true'],
    ] as const)
      expect(readArgument(writeArgument(mode, value), variables, 'code')).toEqual({ mode, value });
  });

  it('starts each parameter in the mode its type suggests', () => {
    expect(modeForType('() => void')).toBe('code');
    expect(modeForType('boolean')).toBe('boolean');
    expect(modeForType('number')).toBe('number');
    expect(modeForType('S | (() => S)')).toBe('text');
  });

  it('says what a parameter type is in plain words', () => {
    expect(plainType('S | (() => S)')).toEqual([{ key: 'any' }, { key: 'function' }]);
    expect(plainType('string')).toEqual([{ key: 'text' }]);
    expect(plainType('number[] | null')).toEqual([{ key: 'list' }, { key: 'nothing' }]);
    expect(plainType('{ id: string }')).toEqual([{ key: 'object' }]);
    expect(plainType('(effect: () => void) => void')).toEqual([{ key: 'function' }]);
    expect(plainType('Context<T>')).toEqual([{ name: 'Context' }]);
    expect(plainType('boolean | boolean')).toEqual([{ key: 'boolean' }]);
  });
});
