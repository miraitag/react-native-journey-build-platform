import { describe, expect, it } from 'vitest';
import { layoutForSize, parseSizeInput } from './node-size.ts';

describe('size fields', () => {
  it('read pixels, percentages, fill and automatic, however they are written', () => {
    expect(parseSizeInput('120')).toEqual({ type: 'px', value: 120 });
    expect(parseSizeInput(' 120px ')).toEqual({ type: 'px', value: 120 });
    expect(parseSizeInput('12,5')).toEqual({ type: 'px', value: 12.5 });
    expect(parseSizeInput('50%')).toEqual({ type: 'percent', value: 50 });
    expect(parseSizeInput('50 %')).toEqual({ type: 'percent', value: 50 });
    expect(parseSizeInput('Llenar')).toEqual({ type: 'fill' });
    expect(parseSizeInput('flex')).toEqual({ type: 'fill' });
    expect(parseSizeInput('')).toEqual({ type: 'auto' });
    expect(parseSizeInput('auto')).toEqual({ type: 'auto' });
  });

  it('refuse what React Native would not take', () => {
    for (const text of ['0', '-4', '150%', '0%', 'grande', '12em']) {
      expect(parseSizeInput(text), text).toBeUndefined();
    }
  });

  it('fill grows along the parent and stretches across it; a fixed size replaces the fill', () => {
    // In a column the main axis is the height.
    expect(layoutForSize('height', 'height', { type: 'fill' })).toEqual({
      height: undefined,
      flex: 1,
    });
    expect(layoutForSize('height', 'width', { type: 'fill' })).toEqual({
      width: undefined,
      alignSelf: 'stretch',
    });
    expect(layoutForSize('height', 'height', { type: 'percent', value: 40 })).toEqual({
      height: '40%',
      flex: undefined,
      flexGrow: undefined,
    });
    expect(layoutForSize('height', 'width', { type: 'px', value: 120 })).toEqual({
      width: 120,
      alignSelf: undefined,
    });
    expect(layoutForSize('width', 'width', { type: 'auto' })).toEqual({
      width: undefined,
      flex: undefined,
      flexGrow: undefined,
    });
  });
});
