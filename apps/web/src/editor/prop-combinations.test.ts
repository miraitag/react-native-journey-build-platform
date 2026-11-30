import { describe, expect, it } from 'vitest';
import { fitsSome, repairProps, type Combination } from './prop-combinations.ts';

// An icon: each category has its own names; only `art` has a `type`, and it needs one.
const icon = [
  { category: ['nav'], name: ['Home', 'Close'], type: [] },
  { category: ['action'], name: ['Help', 'Close'], type: [] },
  // Declared by the library, but with no icons: it cannot be chosen.
  { category: ['art'], name: [], type: ['duotone'] },
  { category: ['art'], name: ['Sun'], type: ['filled', 'outlined'] },
];
const required = (prop: string) => prop === 'category' || prop === 'name';

describe('props that only go together in some combinations', () => {
  it('tells a combination the library admits from one it does not', () => {
    expect(fitsSome(icon, { category: 'action', name: 'Help' })).toBe(true);
    expect(fitsSome(icon, { category: 'nav', name: 'Help' })).toBe(false);
    expect(fitsSome(icon, { category: 'nav', name: 'Home', type: 'filled' })).toBe(false);
    expect(fitsSome([], { anything: 1 })).toBe(true);
  });

  it('picking a name moves the category to the one that has it', () => {
    expect(repairProps(icon, { category: 'nav', name: 'Help' }, 'name', required)).toEqual({
      category: 'action',
    });
    // A name both have keeps the category.
    expect(repairProps(icon, { category: 'action', name: 'Close' }, 'name', required)).toEqual({});
  });

  it('picking a category replaces a name it lacks and fills or removes what it needs', () => {
    expect(repairProps(icon, { category: 'art', name: 'Home' }, 'category', required)).toEqual({
      name: 'Sun',
      type: 'filled',
    });
    expect(
      repairProps(icon, { category: 'nav', name: 'Sun', type: 'outlined' }, 'category', required),
    ).toEqual({ name: 'Home', type: undefined });
  });

  it('a size typed by hand needs the size that admits it, and a named size drops it', () => {
    // As an icon declares it: `customSize` only with `size: 'custom'`.
    const sized: Combination[] = [
      { size: ['custom'] },
      { size: ['small', 'large'], customSize: [] },
    ];
    const none = () => false;
    expect(repairProps(sized, { size: 'small', customSize: 40 }, 'customSize', none)).toEqual({
      size: 'custom',
    });
    expect(repairProps(sized, { size: 'large', customSize: 40 }, 'size', none)).toEqual({
      customSize: undefined,
    });
  });
});
