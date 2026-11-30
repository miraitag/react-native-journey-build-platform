import { z } from 'zod';

/**
 * Typed message protocol between the editor and the preview iframe (ADR 0005). Both sides parse
 * every incoming message: the iframe has an opaque origin, so the shape is the only contract.
 */

const display = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const sceneNodeSchema = z.strictObject({
  id: z.string(),
  kind: z.enum(['component', 'code']),
  /** Component name, or the label of a code block. */
  label: z.string(),
  /** Which library component a node is, so the frame can render the real one when loaded. */
  ref: z.strictObject({ package: z.string(), component: z.string() }).optional(),
  /** Props already resolved to display values; bindings and expressions are never evaluated. */
  props: z.record(z.string(), display),
  /** Layout and spacing as plain numeric/keyword style, validated while the scene is built. */
  style: z.record(z.string(), z.union([z.string(), z.number()])),
  children: z.array(z.string()),
  /** Part of an instance: a click or highlight goes to this node instead of its own id. */
  selectId: z.string().optional(),
  /** A layout container: its style is its own box, and `hint` labels it while it is empty. */
  container: z.strictObject({ hint: z.string().optional() }).optional(),
  /** Child nodes passed as a prop instead (`icon`): as an element, or as a component type. */
  slots: z
    .record(z.string(), z.strictObject({ id: z.string(), component: z.literal(true).optional() }))
    .optional(),
});

export const sceneSchema = z.strictObject({
  screenId: z.string(),
  rootId: z.string(),
  nodes: z.record(z.string(), sceneNodeSchema),
});

const rectSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

export const hostMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('rnjb:library'),
    package: z.string().min(1),
    key: z.string().min(1),
    /** Global the compiled script assigns its exports to; never an arbitrary expression. */
    globalName: z.string().regex(/^RnjbLib_[A-Za-z0-9_]+$/),
    code: z.string(),
  }),
  z.strictObject({
    type: z.literal('rnjb:render'),
    scene: sceneSchema,
    size: z.strictObject({ width: z.number().positive(), height: z.number().positive() }),
    theme: z.enum(['light', 'dark']),
  }),
  /** Which text is drawn at a point of the screen (a double click), to edit it in place. */
  z.strictObject({
    type: z.literal('rnjb:text-at'),
    id: z.number().int(),
    x: z.number(),
    y: z.number(),
  }),
]);

export const frameMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('rnjb:ready') }),
  z.strictObject({
    type: z.literal('rnjb:rects'),
    screenId: z.string(),
    rects: z.record(z.string(), rectSchema),
  }),
  z.strictObject({ type: z.literal('rnjb:error'), message: z.string() }),
  z.strictObject({ type: z.literal('rnjb:library-loaded'), key: z.string() }),
  z.strictObject({ type: z.literal('rnjb:library-failed'), key: z.string(), message: z.string() }),
  /** Answer to `rnjb:text-at`; without `nodeId`, there is no text at that point. */
  z.strictObject({
    type: z.literal('rnjb:text'),
    id: z.number().int(),
    nodeId: z.string().optional(),
    text: z.string().optional(),
    rect: rectSchema.optional(),
    fontSize: z.number().optional(),
    fontWeight: z.string().optional(),
    textAlign: z.string().optional(),
    multiline: z.boolean().optional(),
  }),
  /** Wheel or pinch the screen does not use itself, handed to the editor's canvas. */
  z.strictObject({
    type: z.literal('rnjb:wheel'),
    deltaX: z.number(),
    deltaY: z.number(),
    zoom: z.boolean(),
    x: z.number(),
    y: z.number(),
  }),
]);

export type SceneNode = z.infer<typeof sceneNodeSchema>;
export type Scene = z.infer<typeof sceneSchema>;
export type NodeRect = z.infer<typeof rectSchema>;
export type HostMessage = z.infer<typeof hostMessageSchema>;
export type FrameMessage = z.infer<typeof frameMessageSchema>;
