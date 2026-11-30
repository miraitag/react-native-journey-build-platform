import { describe, expect, it } from 'vitest';
import type { Screen } from '@rnjb/core';
import { hookDeclarations, hookReads, hookUses } from './hook-lines.ts';

const usage = (id: string, hook: string, name?: string) => ({
  id,
  hook,
  library: 'react',
  version: '*',
  bindings: {},
  dependencies: [],
  ...(name ? { name } : {}),
});

const screen = {
  logic: {
    blocks: [],
    hooks: [usage('s', 'useState', 'count'), usage('e1', 'useEffect'), usage('e2', 'useEffect')],
  },
} as unknown as Screen;

describe('hook lines', () => {
  it('finds each hook where the screen declares it, repeated effects included', () => {
    const viewModel = [
      "import { useEffect, useState } from 'react';",
      'export function useInicioScreenViewModel() {',
      "  const [uiState] = useState({ status: 'success' });",
      '  const [count, setCount] = useState(0);',
      '  useEffect(() => {}, [count]);',
      '  useEffect(() => {}, []);',
      '  return { count, setCount, uiState };',
      '}',
    ].join('\n');
    expect([...hookDeclarations(viewModel, screen)]).toEqual([
      ['s', 4],
      ['e1', 5],
      ['e2', 6],
    ]);
  });

  it('marks the lines that read a result or its setter', () => {
    const code = ['<Text>{count}</Text>', '<Button onPress={setCount} />', '<View />'].join('\n');
    expect([...hookReads(code, screen)]).toEqual([
      [1, ['s']],
      [2, ['s']],
    ]);
  });

  it('hookUses counts only JSX lines', () => {
    const code = [
      'export function InicioScreen() {',
      '  const [count, setCount] = useState(0);',
      '  useEffect(() => {}, [count]);',
      '  return (',
      '    <Chip label={count} />',
      '  );',
      '}',
    ].join('\n');
    expect(hookUses(code, screen).get('s')).toBe(1);
  });

  it('hookUses ignores a return ( in a block above the screen function', () => {
    const code = [
      'function Helper() {',
      '  return (',
      '    <Text>{count}</Text>',
      '  );',
      '}',
      'export function InicioScreen() {',
      '  const [count, setCount] = useState(0);',
      '  return (',
      '    <Chip label={count} />',
      '  );',
      '}',
    ].join('\n');
    expect(hookUses(code, screen).get('s')).toBe(1);
  });
});

describe('hookUses in a component file', () => {
  it('counts the reads in the JSX of `export const Name = (`', () => {
    const code = [
      'export const OfferCard = ({ title }: Props) => {',
      '  const [count, setCount] = useState(0);',
      '  return (',
      '    <Chip label={count} />',
      '  );',
      '};',
    ].join('\n');
    expect(hookUses(code, screen).get('s')).toBe(1);
  });
});
