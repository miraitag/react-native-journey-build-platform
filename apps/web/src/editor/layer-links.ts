import {
  escapeRegExp,
  hookVariables,
  isStateHook,
  setterOf,
  type DocumentNode,
  type RnjbDocument,
  type Screen,
} from '@rnjb/core';

/** What a node of the layers tree is tied to beyond the component itself. */
export type LayerLink =
  | { kind: 'form'; form: string; field: string }
  | { kind: 'handler'; prop: string; name: string }
  | { kind: 'state'; prop: string; path: string }
  | { kind: 'param'; prop: string; path: string }
  | { kind: 'navigation'; screen: string }
  | { kind: 'hook'; hook: string }
  | { kind: 'model'; model: string }
  | { kind: 'code' };

/** The code a node carries: expressions and binding paths in its props, or its own source. */
function codeOf(node: DocumentNode): string {
  if (node.kind === 'code') return node.code.source;
  return Object.values(node.props)
    .map((value) =>
      value.type === 'expression' ? value.code : value.type === 'binding' ? value.path : '',
    )
    .join('\n');
}

/**
 * Links of every node of `screen`: form fields it is bound to, bindings by source, the connection
 * it triggers, and the hooks and domain models its code mentions. Hooks match by name or by the
 * variable the exporter gives their result (`useCart` → `cartResult`, or the name it was given).
 */
export function layerLinks(document: RnjbDocument, screen: Screen): Map<string, LayerLink[]> {
  const links = new Map<string, LayerLink[]>();
  const push = (id: string, link: LayerLink) => links.set(id, [...(links.get(id) ?? []), link]);

  for (const form of document.forms) {
    if (form.screenId !== screen.id) continue;
    for (const field of form.fields) {
      if (field.nodeId && screen.nodes[field.nodeId])
        push(field.nodeId, { kind: 'form', form: form.name, field: field.name });
    }
  }
  for (const connection of document.connections) {
    if (connection.fromScreenId !== screen.id || !connection.triggerNodeId) continue;
    const target = document.screens.find((candidate) => candidate.id === connection.toScreenId);
    if (target) push(connection.triggerNodeId, { kind: 'navigation', screen: target.name });
  }

  const variables = hookVariables(screen);
  const hooks = screen.logic.hooks.map((usage) => {
    const variable = variables.get(usage.id);
    const names = [usage.hook, ...(variable ? [variable] : [])];
    if (variable && isStateHook(usage)) names.push(setterOf(variable));
    return {
      hook: usage.hook,
      pattern: new RegExp(`\\b(${names.map(escapeRegExp).join('|')})\\b`),
    };
  });
  const models = document.data.models.map((model) => ({
    model: model.name,
    pattern: new RegExp(`\\b${escapeRegExp(model.name)}\\b`),
  }));

  // Hooks belong to the screen: its root carries them, so the tree always shows them.
  if (screen.nodes[screen.rootId])
    for (const usage of screen.logic.hooks) push(screen.rootId, { kind: 'hook', hook: usage.hook });

  for (const node of Object.values(screen.nodes)) {
    if (node.kind === 'code') push(node.id, { kind: 'code' });
    else {
      for (const [prop, value] of Object.entries(node.props)) {
        if (value.type !== 'binding') continue;
        if (value.source === 'handler') push(node.id, { kind: 'handler', prop, name: value.path });
        else if (value.source === 'uiState')
          push(node.id, { kind: 'state', prop, path: value.path });
        else if (value.source === 'param') push(node.id, { kind: 'param', prop, path: value.path });
        else if (!links.get(node.id)?.some((link) => link.kind === 'form'))
          push(node.id, { kind: 'form', form: '', field: value.path });
      }
    }
    const code = codeOf(node);
    if (!code) continue;
    for (const { hook, pattern } of hooks)
      if (pattern.test(code)) push(node.id, { kind: 'hook', hook });
    for (const { model, pattern } of models)
      if (pattern.test(code)) push(node.id, { kind: 'model', model });
  }
  return links;
}
