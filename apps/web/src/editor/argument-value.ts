/** How an argument of a hook is filled in: the editor writes the code for each. */
export type ArgumentMode = 'text' | 'number' | 'boolean' | 'variable' | 'code';

export const ARGUMENT_MODES: readonly ArgumentMode[] = [
  'text',
  'number',
  'boolean',
  'variable',
  'code',
];

const NUMBER = /^-?\d+(\.\d+)?$/;

/** The mode a parameter starts in, from its declared type. */
export function modeForType(type: string): ArgumentMode {
  // A function type has an arrow outside any parentheses: `S | (() => S)` is a value.
  let flat = type;
  for (let previous = ''; previous !== flat;)
    [previous, flat] = [flat, flat.replace(/\([^()]*\)/g, '')];
  if (flat.includes('=>')) return 'code';
  if (/^boolean$/.test(type.trim())) return 'boolean';
  if (/^number$/.test(type.trim())) return 'number';
  return 'text';
}

/** What a stored argument is, so the editor shows it with the right control. */
export function readArgument(
  code: string | undefined,
  variables: readonly string[],
  fallback: ArgumentMode,
): { mode: ArgumentMode; value: string } {
  const text = code?.trim() ?? '';
  if (text === '' || text === 'undefined') return { mode: fallback, value: '' };
  if (/^"(?:[^"\\]|\\.)*"$/.test(text)) return { mode: 'text', value: JSON.parse(text) as string };
  if (/^'(?:[^'\\]|\\.)*'$/.test(text))
    return { mode: 'text', value: text.slice(1, -1).replace(/\\(.)/g, '$1') };
  if (NUMBER.test(text)) return { mode: 'number', value: text };
  if (text === 'true' || text === 'false') return { mode: 'boolean', value: text };
  if (variables.includes(text)) return { mode: 'variable', value: text };
  return { mode: 'code', value: text };
}

/** The code for `value` in `mode`; `''` leaves the argument out. */
export function writeArgument(mode: ArgumentMode, value: string): string {
  switch (mode) {
    case 'text':
      return JSON.stringify(value);
    case 'number':
      return NUMBER.test(value.trim()) ? value.trim() : '';
    case 'boolean':
      return value === 'true' ? 'true' : 'false';
    case 'variable':
    case 'code':
      return value.trim();
  }
}

/** Splits at `|` outside any brackets. */
function unionParts(type: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < type.length; index += 1) {
    const char = type[index] as string;
    if ('([{<'.includes(char)) depth += 1;
    else if (')]}>'.includes(char) && !(char === '>' && type[index - 1] === '=')) depth -= 1;
    else if (char === '|' && depth === 0) {
      parts.push(type.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(type.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** One part of a type in plain words: a message key, or the type's own name. */
type Plain =
  | { key: 'any' | 'text' | 'number' | 'boolean' | 'function' | 'list' | 'object' | 'nothing' }
  | { name: string };

function plainPart(part: string): Plain {
  let text = part.trim();
  while (/^\(.*\)$/.test(text) && modeForType(text.slice(1, -1)) === modeForType(text)) {
    const inner = text.slice(1, -1).trim();
    if (inner === text) break;
    text = inner;
  }
  if (modeForType(text) === 'code' || /^\(.*\)\s*=>/.test(text)) return { key: 'function' };
  if (text === 'string') return { key: 'text' };
  if (text === 'number') return { key: 'number' };
  if (text === 'boolean' || text === 'true' || text === 'false') return { key: 'boolean' };
  if (text === 'null' || text === 'undefined' || text === 'void') return { key: 'nothing' };
  if (/\[\]$/.test(text) || /^(readonly\s+)?(Array|ReadonlyArray)</.test(text) || /^\[/.test(text))
    return { key: 'list' };
  if (text.startsWith('{')) return { key: 'object' };
  if (/^[A-Z]\w?$/.test(text) || text === 'unknown' || text === 'any') return { key: 'any' };
  return { name: /^[\w.$]+/.exec(text)?.[0] ?? text };
}

/** A parameter type in plain words, one entry per alternative (`S | (() => S)` → any, function). */
export function plainType(type: string): Plain[] {
  const seen = new Set<string>();
  return unionParts(type)
    .map(plainPart)
    .filter((plain) => {
      const key = 'key' in plain ? plain.key : plain.name;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
