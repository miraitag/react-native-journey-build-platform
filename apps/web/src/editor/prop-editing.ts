import { defaultPropValue, type JsonValue, type PropShape, type PropValue } from '@rnjb/core';

const DIMENSION_TYPE = /\bDimensionValue\b/;

/**
 * Parses what the user typed into a literal for a prop of `kind`.
 * `undefined` means "not a valid value": the caller keeps the previous one.
 */
export function parseLiteralInput(
  kind: string,
  text: string,
  typeText?: string,
): Extract<PropValue, { type: 'literal' }> | undefined {
  if (kind === 'number') {
    const trimmed = text.trim();
    const value = Number(trimmed);
    return trimmed !== '' && Number.isFinite(value) ? { type: 'literal', value } : undefined;
  }
  if (kind === 'object' || kind === 'array') {
    try {
      const parsed = JSON.parse(text) as JsonValue;
      if (kind === 'array' && !Array.isArray(parsed)) return undefined;
      if (
        kind === 'object' &&
        (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
      ) {
        return undefined;
      }
      return { type: 'literal', value: parsed };
    } catch {
      return undefined;
    }
  }
  if (typeText && DIMENSION_TYPE.test(typeText)) {
    const trimmed = text.trim();
    const numeric = Number(trimmed);
    if (trimmed !== '' && Number.isFinite(numeric)) return { type: 'literal', value: numeric };
    return { type: 'literal', value: trimmed };
  }
  return { type: 'literal', value: text };
}

/** Text shown in the editor of a literal. */
export const literalToInput = (value: Extract<PropValue, { type: 'literal' }>): string =>
  value.value === null
    ? ''
    : typeof value.value === 'object'
      ? JSON.stringify(value.value)
      : String(value.value);

/**
 * Initial value when the user clicks `+` on an unset prop in the inspector: every prop kind
 * produces an editable value (literal for data kinds, expression for functions and slots).
 */
export function initialPropValue(
  prop: PropShape & { slot?: 'element' | 'component' | undefined },
  componentName: string,
): PropValue {
  const literal = defaultPropValue(prop, componentName);
  if (literal) return literal;
  if (prop.kind === 'function') return { type: 'expression', code: '() => {}' };
  if (prop.kind === 'node' || prop.slot) return { type: 'expression', code: '' };
  return { type: 'literal', value: '' };
}

/**
 * Inspector order: props with a value first, then required ones, then the rest, each group
 * alphabetical. A React Native `Text` has 65 props and the useful ones must not hide behind a
 * dozen `accessibility…` rows.
 */
export function orderPropNames(
  names: readonly string[],
  isSet: (name: string) => boolean,
  isRequired: (name: string) => boolean,
): string[] {
  const rank = (name: string) => (isSet(name) ? 0 : isRequired(name) ? 1 : 2);
  return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
