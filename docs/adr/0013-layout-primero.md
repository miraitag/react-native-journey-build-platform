# ADR 0013 — Layout primero y redimensionado en el lienzo

- Estado: aceptada (2026-11-14)

## Contexto

Una pantalla se armaba soltando componentes directamente sobre su raíz, sin decidir antes dónde va cada cosa. Tampoco había forma de cambiar el tamaño de un componente en el lienzo, solo su margen y su padding.

## Decisión

### Layout primero

- **Contenedores de layout:** `View`, `ScrollView` y `KeyboardAvoidingView` de `react-native`, y `SafeAreaView` de `react-native-safe-area-context` (React Native dejó obsoleto el suyo). Están siempre en el catálogo, en la sección **Layout**, aunque el equipo no tenga ninguna librería extraída: Área segura, Scroll, Fila y Columna.
- **Regla del equipo `rules.layoutFirst`** en `rnjb.team.json`, activa si no se indica lo contrario: directamente sobre la raíz de la pantalla solo van contenedores de layout. Cualquier otro componente va dentro de uno. Aplica al soltar, al pegar y al mover. No invalida pantallas ya construidas: solo rige las operaciones nuevas.
- **Pantalla vacía:** con la regla activa, el lienzo ofrece tres layouts de partida (área segura; con scroll; encabezado, contenido con scroll y pie). Ponen `flex: 1` en la raíz si no lo tiene, porque la pantalla exportada lo necesita para ocupar el dispositivo.
- **Vista previa:** un contenedor de layout se dibuja como su propia caja (sin el envoltorio que llevan los demás nodos), para que `flex` y `flexDirection` actúen sobre sus hijos. Vacío, muestra un contorno punteado con su nombre; ese contorno solo existe en el editor.

### Redimensionar

La esquina del nodo seleccionado lo escala en proporción. Dónde se escribe el tamaño lo decide el manifiesto del componente:

| El componente tiene…                       | El tamaño se escribe en…         |
| ------------------------------------------ | -------------------------------- |
| `customSize` o `size` numérico             | esa prop (el lado mayor)         |
| `width` y `height` numéricos               | ambas props                      |
| `size` solo con nombres (`small`, `large`) | nada: no se puede arrastrar      |
| ninguna de las anteriores                  | `layout.width` y `layout.height` |

Las reglas entre props salen de `combinations` (ADR 0012 y el manifiesto): ahora cada forma registra también las props que **prohíbe**, sean enumeradas o no. Así, escribir `customSize` cambia `size` a `custom`, y elegir un `size` con nombre quita `customSize`, en el mismo paso.

### Unidades, tope y guías

- Ancho y alto se escriben en dos campos del inspector, libres: píxeles, **%** de su contenedor, `llenar` o vacío (automático). `llenar` es `flex: 1` en la dirección del contenedor y `alignSelf: 'stretch'` a lo ancho. El campo y el arrastre de la esquina usan la misma función (`node-size.ts`), así que siempre escriben lo mismo. Todo se guarda en `layout` del nodo, que ya admitía `width`/`height` como número o porcentaje y `flex`; el `.rnjb` no cambia de formato. La exportación escribe esos valores en el `StyleSheet` y la importación los lee de vuelta (prueba de propiedad).
- Fijar el tamaño en el eje principal del contenedor quita `flex`/`flexGrow`, que lo anularían.
- El redimensionado se limita al contenido del contenedor (su caja menos su padding literal) y a la pantalla visible.
- Guías inteligentes: bordes, centros y tamaños de los demás nodos, bordes y centro del contenedor, y fracciones usuales en `%`. Atraen a 5 px de pantalla; `Alt` las desactiva.

### Alineación y ScrollView

- La alineación se edita con controles visuales (dirección, cuadrícula 3×3, distribución, estirar, varias líneas, separación y `alignSelf`) que escriben flexbox puro en `layout` y `spacing.gap`. La cuadrícula se mapea según la dirección: en una fila `justifyContent` es horizontal, en una columna vertical, y una dirección invertida empieza por el otro extremo (`alignment.ts`, con prueba de ida y vuelta por celda y dirección).
- Un `ScrollView` de `react-native` exporta `flexDirection`, `justifyContent`, `alignItems`, `flexWrap`, `gap` y el padding en `contentContainerStyle`, y el resto en `style`. La importación reconoce `contentContainerStyle` solo en ese componente y junta ambos en el layout del nodo. La vista previa aplica la misma división. La prueba de propiedad de ida y vuelta incluye ScrollView, alineación, `flexWrap`, `flexGrow`, porcentajes y márgenes.

- `rules` es un campo opcional nuevo de `rnjb.team.json`; un equipo que no quiera la regla pone `"layoutFirst": false`.
- Los packs extraídos antes no tienen las props prohibidas en `combinations`: hay que volver a extraer para que el redimensionado respete esas reglas.
- El tamaño mínimo al arrastrar es de 8 px en el lado corto; no se conocen los mínimos y máximos propios de cada componente.
- Un padding con token del pack no se descuenta del tope (no se conoce su valor en el lienzo): el tope puede quedar unos píxeles por fuera.
