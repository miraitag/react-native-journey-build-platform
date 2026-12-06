import { setProp, type Command, type ComponentNode, type PropValue } from '@rnjb/core';
import type { ComponentManifest } from '@rnjb/pack-schema';

type Literal = string | number | boolean;
/** Values one shape of the props admits per prop; an empty list forbids the prop (pack schema). */
export type Combination = Readonly<Record<string, readonly Literal[]>>;
type Values = Readonly<Record<string, Literal | undefined>>;

const isPrimitive = (value: unknown): value is Literal =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

/** Literal values of a node; bindings and expressions are unknown here, so they constrain nothing. */
export function literalsOf(node: ComponentNode): Record<string, Literal> {
  const values: Record<string, Literal> = {};
  for (const [name, value] of Object.entries(node.props))
    if (value.type === 'literal' && isPrimitive(value.value)) values[name] = value.value;
  return values;
}

const fitsIn = (allowed: readonly Literal[], value: Literal | undefined) =>
  value === undefined || allowed.includes(value);

/** Whether some shape of the props admits these values together. */
export function fitsSome(combinations: readonly Combination[], values: Values): boolean {
  return (
    combinations.length === 0 ||
    combinations.some((shape) =>
      Object.entries(shape).every(([prop, allowed]) => fitsIn(allowed, values[prop])),
    )
  );
}

/**
 * After `changed` took a new value: what the other props must become for the whole to be a
 * combination the library admits. The shape that keeps most of the current values is chosen; a
 * prop it forbids is removed (`undefined`), one with another value takes the shape's first, and a
 * missing one is filled when it is `required` or when it is what tells the shapes apart. Empty when nothing has to change.
 */
export function repairProps(
  combinations: readonly Combination[],
  values: Values,
  changed: string,
  required: (prop: string) => boolean,
): Record<string, Literal | undefined> {
  const candidates = combinations.filter(
    (shape) =>
      (!(changed in shape) || fitsIn(shape[changed] ?? [], values[changed])) &&
      // A shape that forbids a required prop cannot be written at all.
      !Object.entries(shape).some(([prop, allowed]) => allowed.length === 0 && required(prop)),
  );
  let best: Combination | undefined;
  let bestScore = -1;
  for (const shape of candidates) {
    const score = Object.entries(shape).filter(
      ([prop, allowed]) => prop !== changed && fitsIn(allowed, values[prop]),
    ).length;
    if (score > bestScore) [best, bestScore] = [shape, score];
  }
  const patch: Record<string, Literal | undefined> = {};
  for (const [prop, allowed] of Object.entries(best ?? {})) {
    if (prop === changed) continue;
    const value = values[prop];
    // A prop other shapes forbid tells the shapes apart (`type`): this one needs it written.
    const needed = required(prop) || combinations.some((shape) => shape[prop]?.length === 0);
    if (value === undefined ? needed && allowed.length > 0 : !allowed.includes(value))
      patch[prop] = allowed[0];
  }
  return patch;
}

/**
 * Sets a prop and, in the same step, whatever the library needs with it: an icon `name` from
 * another `category` moves the category too, and a `customSize` turns `size` to `custom`.
 */
export function setPropCommand(
  screenId: string,
  node: ComponentNode,
  manifest: Pick<ComponentManifest, 'props' | 'combinations'> | undefined,
  name: string,
  value: PropValue | undefined,
): Command {
  const literal = value?.type === 'literal' && isPrimitive(value.value) ? value.value : undefined;
  const repairs = Object.entries(
    manifest?.combinations && literal !== undefined
      ? repairProps(manifest.combinations, { ...literalsOf(node), [name]: literal }, name, (prop) =>
          manifest.props.some((candidate) => candidate.name === prop && !candidate.optional),
        )
      : {},
  )
    // A binding or an expression is the author's: it is never replaced.
    .filter(([prop]) => (node.props[prop]?.type ?? 'literal') === 'literal');
  return (draft, context) => {
    setProp(screenId, node.id, name, value)(draft, context);
    for (const [prop, next] of repairs)
      setProp(
        screenId,
        node.id,
        prop,
        next === undefined ? undefined : { type: 'literal', value: next },
      )(draft, context);
  };
}
