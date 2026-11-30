export interface HookParam {
  name: string;
  type: string;
  optional: boolean;
}

const OPEN = '([{<';
const CLOSE = ')]}>';

/** Splits at commas outside brackets; the `>` of an arrow `=>` closes nothing. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] as string;
    if (OPEN.includes(char)) depth += 1;
    else if (CLOSE.includes(char) && !(char === '>' && text[index - 1] === '=')) depth -= 1;
    else if (char === ',' && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/**
 * The parameters a hook asks for, read from its signature (`useState<S>(initial: S): …`), in the
 * order the generated call passes them. An unreadable signature gives none.
 */
export function hookParams(signature: string): HookParam[] {
  const name = /^use\w*/.exec(signature)?.[0] ?? '';
  let index = name.length;
  // Generic parameters come first: `useState<S>(…)`.
  if (signature[index] === '<') {
    for (let depth = 0; index < signature.length; index += 1) {
      const char = signature[index];
      if (char === '<') depth += 1;
      else if (char === '>' && signature[index - 1] !== '=' && --depth === 0) {
        index += 1;
        break;
      }
    }
  }
  if (signature[index] !== '(') return [];
  let depth = 0;
  let end = index;
  for (; end < signature.length; end += 1) {
    const char = signature[end] as string;
    if ('([{'.includes(char)) depth += 1;
    else if (')]}'.includes(char) && --depth === 0) break;
  }
  return splitTopLevel(signature.slice(index + 1, end)).map((param) => {
    const at = topLevelColon(param);
    const rawName = (at < 0 ? param : param.slice(0, at)).trim().replace(/^\.\.\./, '');
    return {
      name: rawName.replace(/\?$/, ''),
      type: at < 0 ? '' : param.slice(at + 1).trim(),
      optional: rawName.endsWith('?'),
    };
  });
}

/** The first `:` outside brackets, so `{ a: 1 }: T` splits at the type annotation. */
function topLevelColon(text: string): number {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] as string;
    if ('([{<'.includes(char)) depth += 1;
    else if (')]}>'.includes(char) && !(char === '>' && text[index - 1] === '=')) depth -= 1;
    else if (char === ':' && depth === 0) return index;
  }
  return -1;
}
