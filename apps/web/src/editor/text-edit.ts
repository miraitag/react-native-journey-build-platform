import type { DocumentNode } from '@rnjb/core';

/** Props that normally carry a component's visible text, in order of preference. */
const TEXT_PROPS = ['children', 'title', 'label', 'text', 'header', 'body', 'message'];

/**
 * The prop holding the text a component node shows, if any, and its current text. A document
 * string (any prop) or a string literal in a text-like prop can be edited in place; bindings,
 * expressions and other literals are edited in the inspector.
 */
export function textPropOf(
  node: DocumentNode | undefined,
  strings: Record<string, string>,
): { name: string; text: string } | undefined {
  // An instance's text belongs to its component; its props are edited in the Inspector.
  if (node?.kind !== 'component' || node.instanceOf !== undefined) return undefined;
  const names = [
    ...TEXT_PROPS.filter((name) => name in node.props),
    ...Object.keys(node.props).filter((name) => !TEXT_PROPS.includes(name)),
  ];
  for (const name of names) {
    const value = node.props[name];
    if (value?.type === 'string') return { name, text: strings[value.key] ?? '' };
    if (value?.type === 'literal' && typeof value.value === 'string' && TEXT_PROPS.includes(name)) {
      return { name, text: value.value };
    }
  }
  return undefined;
}

/**
 * The prop of `node` whose text is exactly `shown` (what the screen draws at a point): a string
 * literal or a document string. Any prop counts, so every text of a component can be edited where
 * it is drawn, not only its main one.
 */
export function textPropHolding(
  node: DocumentNode,
  strings: Record<string, string>,
  shown: string,
): string | undefined {
  if (node.kind !== 'component') return undefined;
  const wanted = shown.trim();
  return Object.entries(node.props).find(([, value]) => {
    const text =
      value.type === 'string'
        ? strings[value.key]
        : value.type === 'literal' && typeof value.value === 'string'
          ? value.value
          : undefined;
    return text !== undefined && text.trim() === wanted && wanted !== '';
  })?.[0];
}
