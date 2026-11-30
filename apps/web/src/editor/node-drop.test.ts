import { describe, expect, it } from 'vitest';
import { dropPositionIn, siblingAxis } from './node-drop.ts';

const box = { x: 100, y: 100, width: 200, height: 40 };

describe('dropping a node on the canvas', () => {
  it('reads the flow of the siblings from their layout', () => {
    expect(siblingAxis([box, { ...box, y: 150 }])).toBe('y');
    expect(siblingAxis([box, undefined, { ...box, x: 310 }])).toBe('x');
    expect(siblingAxis([box])).toBe('y');
  });

  it('uses the edges for before/after and the middle for inside', () => {
    expect(dropPositionIn(box, { x: 200, y: 104 }, 'y', true)).toBe('before');
    expect(dropPositionIn(box, { x: 200, y: 120 }, 'y', true)).toBe('inside');
    expect(dropPositionIn(box, { x: 200, y: 136 }, 'y', true)).toBe('after');
    expect(dropPositionIn(box, { x: 290, y: 120 }, 'x', true)).toBe('after');
  });

  it('splits a target that takes no children in two halves', () => {
    expect(dropPositionIn(box, { x: 200, y: 115 }, 'y', false)).toBe('before');
    expect(dropPositionIn(box, { x: 200, y: 125 }, 'y', false)).toBe('after');
  });
});
