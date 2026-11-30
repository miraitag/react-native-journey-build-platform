import type { HookManifest } from '@rnjb/pack-schema';

type Entry = [
  name: string,
  signature: string,
  description: string,
  isEffect?: boolean,
  params?: Record<string, string>,
];

const from = (library: string, entries: Entry[]): HookManifest[] =>
  entries.map(([name, signature, description, isEffect = false, params]) => ({
    name,
    importPath: library,
    library,
    signature: `${name}${signature}`,
    isEffect,
    allowedLayers: ['presentation'],
    description,
    ...((params ?? PARAMS[name]) ? { params: params ?? PARAMS[name] } : {}),
  }));

/** What each parameter of a built-in hook is for, by hook. */
const PARAMS: Record<string, Record<string, string>> = {
  useState: { initial: 'Con qué valor empieza; p. ej. 0, "" o false.' },
  useReducer: {
    reducer: 'La función que recibe el estado y una acción y devuelve el estado nuevo.',
    initial: 'Con qué estado empieza.',
  },
  useMemo: {
    factory: 'Una función que calcula el valor; p. ej. () => items.length.',
    deps: 'Los valores que, al cambiar, lo recalculan; p. ej. [items].',
  },
  useCallback: {
    callback: 'La función a memorizar.',
    deps: 'Los valores que, al cambiar, crean una función nueva.',
  },
  useRef: { initial: 'Con qué valor empieza; null si apuntará a un componente.' },
  useContext: { context: 'El contexto a leer, creado con createContext.' },
  useDeferredValue: { value: 'El valor que puede quedar atrás mientras la interfaz responde.' },
  useSyncExternalStore: {
    subscribe: 'Cómo suscribirse a los cambios del store.',
    getSnapshot: 'Cómo leer el valor actual del store.',
  },
  useImperativeHandle: {
    ref: 'La ref que recibe el componente.',
    create: 'Una función que devuelve lo que verá el padre.',
    deps: 'Los valores que, al cambiar, la vuelven a crear.',
  },
  useDebugValue: { value: 'La etiqueta que mostrará React DevTools.' },
  useOptimistic: {
    state: 'El estado real.',
    update: 'Cómo queda el estado mientras la acción termina.',
  },
  useActionState: {
    action: 'La acción asíncrona; devuelve el estado nuevo.',
    initial: 'Con qué estado empieza.',
  },
  useNavigationState: { selector: 'Qué parte del estado leer; p. ej. (state) => state.index.' },
  useScrollToTop: { ref: 'La ref del ScrollView o FlatList a subir.' },
  useForm: { options: 'Opcional: valores iniciales, modo de validación o resolver.' },
  useController: { props: 'El nombre del campo y el control del formulario.' },
  useWatch: { props: 'El control del formulario y, si quieres, el nombre del campo a observar.' },
  useFieldArray: { props: 'El control del formulario y el nombre de la lista de campos.' },
  useFormState: { props: 'Opcional: el control del formulario.' },
};

/**
 * Hooks every exported project has: React and React Native themselves, plus React Navigation and
 * React Hook Form, which the feature-library profile always depends on. Hooks of other libraries
 * come from their extracted packs.
 */
export const BUILT_IN_HOOKS: readonly HookManifest[] = [
  ...from('react', [
    [
      'useState',
      '<S>(initial: S | (() => S)): [S, Dispatch<SetStateAction<S>>]',
      'Estado local de la pantalla: devuelve el valor y la función que lo cambia y vuelve a renderizar.',
    ],
    [
      'useEffect',
      '(effect: () => void | (() => void), deps?: unknown[]): void',
      'Ejecuta un efecto después de pintar (cargar datos, suscribirse) y lo limpia al desmontar o cuando cambian sus dependencias.',
      true,
    ],
    [
      'useLayoutEffect',
      '(effect: () => void | (() => void), deps?: unknown[]): void',
      'Como useEffect, pero antes de pintar: para medir o ajustar el layout sin parpadeo.',
      true,
    ],
    [
      'useInsertionEffect',
      '(effect: () => void | (() => void), deps?: unknown[]): void',
      'Efecto que corre antes que los de layout; pensado para librerías de estilos que insertan CSS.',
      true,
    ],
    [
      'useMemo',
      '<T>(factory: () => T, deps: unknown[]): T',
      'Memoriza un valor calculado y solo lo recalcula cuando cambian sus dependencias.',
    ],
    [
      'useCallback',
      '<T extends Function>(callback: T, deps: unknown[]): T',
      'Memoriza una función para que su identidad no cambie entre renders (útil para hijos memorizados).',
    ],
    [
      'useRef',
      '<T>(initial: T): { current: T }',
      'Valor mutable que persiste entre renders sin provocarlos; también referencia a un componente nativo.',
    ],
    [
      'useContext',
      '<T>(context: Context<T>): T',
      'Lee el valor del Provider más cercano de un contexto (tema, sesión, configuración).',
    ],
    [
      'useReducer',
      '<S, A>(reducer: (state: S, action: A) => S, initial: S): [S, Dispatch<A>]',
      'Estado con transiciones explícitas mediante acciones; alternativa a useState para lógica compleja.',
    ],
    [
      'useId',
      '(): string',
      'Genera un ID único y estable, por ejemplo para enlazar etiquetas de accesibilidad.',
    ],
    [
      'useTransition',
      '(): [isPending: boolean, startTransition: (action: () => void) => void]',
      'Marca una actualización como no urgente para que la interfaz siga respondiendo mientras se procesa.',
    ],
    [
      'useDeferredValue',
      '<T>(value: T): T',
      'Devuelve una versión diferida del valor: la parte lenta de la UI se actualiza después.',
    ],
    [
      'useSyncExternalStore',
      '<T>(subscribe: (onChange: () => void) => () => void, getSnapshot: () => T): T',
      'Se suscribe a un store externo (fuera de React) y devuelve su valor actual de forma consistente.',
    ],
    [
      'useImperativeHandle',
      '<T>(ref: Ref<T>, create: () => T, deps?: unknown[]): void',
      'Define qué expone un componente a su padre a través de una ref.',
    ],
    ['useDebugValue', '<T>(value: T): void', 'Etiqueta un hook propio en React DevTools.'],
    [
      'useOptimistic',
      '<S, A>(state: S, update: (current: S, action: A) => S): [S, (action: A) => void]',
      'Muestra un estado optimista mientras una acción asíncrona termina (React 19).',
    ],
    [
      'useActionState',
      '<S, P>(action: (state: S, payload: P) => Promise<S>, initial: S): [S, (payload: P) => void, boolean]',
      'Estado que se actualiza con el resultado de una acción asíncrona e indica si está pendiente (React 19).',
    ],
  ]),
  ...from('react-native', [
    [
      'useWindowDimensions',
      '(): { width: number; height: number; scale: number; fontScale: number }',
      'Ancho, alto y escala de la ventana; se actualiza al rotar o redimensionar.',
    ],
    [
      'useColorScheme',
      "(): 'light' | 'dark' | null",
      'Esquema de color del sistema (claro u oscuro); cambia cuando el usuario lo cambia.',
    ],
  ]),
  ...from('@react-navigation/native', [
    [
      'useNavigation',
      '<T>(): T',
      'Objeto navigation de la pantalla: navigate, goBack, setOptions… sin recibirlo por props.',
    ],
    [
      'useRoute',
      '<T>(): T',
      'Ruta actual: su nombre y los params con los que se abrió la pantalla.',
    ],
    [
      'useFocusEffect',
      '(effect: () => void | (() => void)): void',
      'Ejecuta un efecto cada vez que la pantalla gana el foco y lo limpia al perderlo; envuelve el efecto en useCallback.',
    ],
    [
      'useIsFocused',
      '(): boolean',
      'Indica si la pantalla tiene el foco y vuelve a renderizar cuando cambia.',
    ],
    [
      'useNavigationState',
      '<T>(selector: (state: NavigationState) => T): T',
      'Lee una parte del estado del navegador (por ejemplo, el índice o las rutas de la pila).',
    ],
    [
      'useScrollToTop',
      '(ref: RefObject<ScrollableView>): void',
      'Hace scroll al inicio cuando se vuelve a tocar la pestaña activa.',
    ],
    [
      'useTheme',
      '(): Theme',
      'Tema de React Navigation (colores de fondo, texto, borde) del NavigationContainer.',
    ],
  ]),
  ...from('react-hook-form', [
    [
      'useForm',
      '<T>(options?: UseFormProps<T>): UseFormReturn<T>',
      'Crea un formulario: registro de campos, validación, errores y envío.',
    ],
    [
      'useController',
      '<T>(props: UseControllerProps<T>): UseControllerReturn<T>',
      'Conecta un input controlado (TextInput, Switch) con el formulario.',
    ],
    [
      'useWatch',
      '<T>(props: { control: Control<T>; name?: string }): unknown',
      'Observa el valor de uno o varios campos y vuelve a renderizar solo cuando cambian.',
    ],
    [
      'useFieldArray',
      '<T>(props: { control: Control<T>; name: string }): UseFieldArrayReturn<T>',
      'Listas dinámicas de campos: añadir, quitar y reordenar filas.',
    ],
    [
      'useFormContext',
      '<T>(): UseFormReturn<T>',
      'Accede al formulario de un FormProvider superior sin pasarlo por props.',
    ],
    [
      'useFormState',
      '<T>(props?: { control?: Control<T> }): FormState<T>',
      'Estado del formulario (errores, isDirty, isSubmitting) aislado para no renderizar todo el form.',
    ],
  ]),
];
