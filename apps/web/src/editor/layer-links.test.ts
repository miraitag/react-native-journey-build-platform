import { describe, expect, it } from 'vitest';
import { createDocument, type ComponentNode, type RnjbDocument } from '@rnjb/core';
import { layerLinks } from './layer-links.ts';

const component = (id: string, props: ComponentNode['props'] = {}): ComponentNode => ({
  id,
  kind: 'component',
  ref: { package: 'react-native', component: 'Text', version: '*' },
  props,
  children: [],
  layout: {},
  spacing: {},
});

describe('layerLinks', () => {
  it('ties nodes to forms, bindings, connections, hooks, models and code', () => {
    const document: RnjbDocument = createDocument(
      {
        kind: 'journey',
        name: 'Demo',
        slug: 'demo',
        profile: { id: 'feature-library', version: '1.0.0' },
        libraries: [],
        platformVersion: '0.1.0',
        formatVersion: 1,
      },
      { now: () => '2025-01-01T00:00:00.000Z' },
    );
    document.screens = [
      {
        id: 'a',
        name: 'Inicio',
        rootId: 'root',
        nodes: {
          root: { ...component('root'), children: ['email', 'send', 'total', 'raw'] },
          email: component('email', { value: { type: 'binding', source: 'form', path: 'email' } }),
          send: component('send', {
            onPress: { type: 'binding', source: 'handler', path: 'onSend' },
          }),
          total: component('total', {
            children: { type: 'expression', code: 'cartResult.items.length as Order' },
          }),
          raw: {
            id: 'raw',
            kind: 'code',
            code: { language: 'tsx', source: '<X />', imports: [] },
            children: [],
          },
        },
        states: [],
        logic: {
          hooks: [
            {
              id: 'h',
              hook: 'useCart',
              library: 'x',
              version: '*',
              bindings: {},
              dependencies: [],
            },
          ],
          blocks: [],
        },
      },
      {
        id: 'b',
        name: 'Pago',
        rootId: 'r',
        nodes: {},
        states: [],
        logic: { hooks: [], blocks: [] },
      },
    ];
    document.forms = [
      {
        id: 'f',
        screenId: 'a',
        name: 'Login',
        dynamic: false,
        fields: [
          { id: 'e', name: 'email', type: 'email', required: true, messages: {}, nodeId: 'email' },
        ],
      },
    ];
    document.connections = [
      { id: 'c', fromScreenId: 'a', triggerNodeId: 'send', toScreenId: 'b', params: [] },
    ];
    document.data.models = [{ id: 'm', name: 'Order', fields: [] }];

    const links = layerLinks(document, document.screens[0]!);
    expect(links.get('email')).toEqual([{ kind: 'form', form: 'Login', field: 'email' }]);
    expect(links.get('send')).toEqual([
      { kind: 'navigation', screen: 'Pago' },
      { kind: 'handler', prop: 'onPress', name: 'onSend' },
    ]);
    expect(links.get('total')).toEqual([
      { kind: 'hook', hook: 'useCart' },
      { kind: 'model', model: 'Order' },
    ]);
    expect(links.get('raw')).toEqual([{ kind: 'code' }]);
    expect(links.get('root')).toEqual([{ kind: 'hook', hook: 'useCart' }]);
  });
});
