import { describe, expect, it } from 'vitest';
import { hookParams } from './hook-params.ts';

describe('hookParams', () => {
  it('reads names, types and optionality, past generics, arrows and nested types', () => {
    expect(
      hookParams('useState<S>(initial: S | (() => S)): [S, Dispatch<SetStateAction<S>>]'),
    ).toEqual([{ name: 'initial', type: 'S | (() => S)', optional: false }]);
    expect(
      hookParams('useEffect(effect: () => void | (() => void), deps?: unknown[]): void'),
    ).toEqual([
      { name: 'effect', type: '() => void | (() => void)', optional: false },
      { name: 'deps', type: 'unknown[]', optional: true },
    ]);
    expect(
      hookParams('useCart(options: { id: string; size?: number }, ...rest: string[]): X'),
    ).toEqual([
      { name: 'options', type: '{ id: string; size?: number }', optional: false },
      { name: 'rest', type: 'string[]', optional: false },
    ]);
    expect(hookParams('useId(): string')).toEqual([]);
    expect(hookParams('s')).toEqual([]);
  });
});
