# Guía de uso: RN Journey Builder

RN Journey Builder diseña journeys de React Native de forma visual y los exporta como una feature library lista para compilar. Cada archivo `.rnjb` guarda un journey completo: sus pantallas, navegación, formularios, lógica y datos.

## Arrancar

Requisitos: Node 22.12 o superior y pnpm.

```sh
pnpm install
pnpm dev
```

`pnpm dev` levanta dos procesos:

| Proceso        | Dirección               | Para qué                                                    |
| -------------- | ----------------------- | ----------------------------------------------------------- |
| Web            | `http://localhost:5173` | La plataforma                                               |
| Servicio local | `http://127.0.0.1:4317` | Lee y escribe en disco, extrae librerías, exporta e importa |

Sin el servicio local la plataforma sigue funcionando con menos funciones: abre y guarda archivos sueltos, en Chrome y Edge abre también la carpeta del espacio de trabajo (**Abrir carpeta** en Inicio) y lista sus `.rnjb`, y la barra de estado indica qué no está disponible.

Variables del servicio local (opcionales):

| Variable               | Valor por defecto                             | Uso                                    |
| ---------------------- | --------------------------------------------- | -------------------------------------- |
| `RNJB_PORT`            | `4317`                                        | Puerto del servicio                    |
| `RNJB_ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Orígenes que pueden llamarlo           |
| `RNJB_HOME`            | `~/.rnjb`                                     | Ajustes de la máquina y caché          |
| `RNJB_BROWSE_ROOT`     | Tu carpeta personal                           | Hasta dónde puede navegar **Examinar** |

## Primeros pasos

La primera vez, Inicio muestra la tarjeta **Primeros pasos** con estos pasos en orden:

1. **Elegir el espacio de trabajo.** Es la carpeta donde viven `journeys/`, `templates/`, `packs/` y `rnjb.team.json`. Si está vacía, se crea la estructura.
2. **Importar el package.json del equipo.** Elige la carpeta de una feature library de referencia y, si quieres, la de su app de ejemplo. La plataforma propone las librerías y sus versiones, y las guarda en `rnjb.team.json`. Las dependencias que apuntan a rutas locales (`workspace:`, `file:`…) se omiten.
3. **Configurar las fuentes de librerías.** En **Ajustes**, indica dónde está el código de cada librería, para poder extraer sus componentes. Las librerías del equipo que aún no tienen fuente aparecen como botones: pulsa una para rellenar su nombre. Para las primitivas (`View`, `Text`, `TextInput`, `Button`…), usa como fuente la carpeta `node_modules/react-native` de cualquier app del equipo. La plataforma ya conoce sus reglas: `TextInput` o `Image` no aceptan hijos, `Text` solo acepta `Text`, y qué texto se edita en el lienzo. En la vista previa se dibujan con react-native-web, sin compilar nada.
4. **Agregar fuentes remotas** (opcional). Pega la URL de un repositorio de Bitbucket con journeys y plantillas compartidos. Son de solo lectura y usan las credenciales de git de tu máquina; la plataforma nunca guarda un token.
5. **Crear tu primer journey,** desde una plantilla o importando una feature library existente.

La tarjeta desaparece cuando terminas los pasos obligatorios. También puedes ocultarla.

## Journeys y pestañas

- **Crear:** **Crear journey** (`Alt N`). El slug se deriva del nombre y define el paquete exportado.
- **Buscar en Inicio:** por nombre, slug o librería, y con filtros de origen (local, importado, remoto), librería, perfil y fecha de modificación.
- **Abrir:** desde Inicio, o un `.rnjb` suelto con **Abrir archivo** (`Ctrl/⌘ O`) o arrastrándolo a la ventana.
- **Pestañas:** cada journey o plantilla abre en su pestaña. `Ctrl/⌘ 1–9` cambia de pestaña, las flechas recorren la barra y `Supr` cierra la pestaña enfocada. A partir de 8 pestañas, las menos usadas se descargan de memoria y vuelven con su historial al activarlas.
- **Guardado:** hay dos niveles. El borrador se guarda en el navegador casi al instante. El archivo `.rnjb` se guarda 5 s después del último cambio, al cerrar, al ocultar la ventana y con `Ctrl/⌘ S`. Si cierras con cambios sin guardar en el archivo, el borrador queda en Inicio.
- **Descargar .rnjb:** el botón con la flecha hacia abajo de la barra superior del editor (o **Descargar copia .rnjb** en la paleta, `Ctrl/⌘ K`) descarga una copia del journey para compartirla. La pestaña sigue guardando en su archivo de siempre.
- **Papelera:** los journeys, pantallas y nodos eliminados se conservan 48 h (configurable a 24 h) y se pueden restaurar.

## Cambios externos

Si un archivo abierto cambia en disco (por ejemplo, después de un `git pull`):

- Si la pestaña no tiene cambios, se recarga y aparece un aviso.
- Si tiene cambios, la plataforma pregunta qué hacer:
  - **Comparar:** muestra qué pantallas, conexiones y secciones difieren.
  - **Conservar los míos:** el siguiente guardado reemplaza la versión del disco.
  - **Recargar:** descarta tus cambios y abre la versión del disco.

## Editor

- **Lienzo:** las pantallas del journey y sus conexiones. Se navega como en Figma: dos dedos en el trackpad (o la rueda) desplazan, el pellizco o `Ctrl/⌘` + rueda acercan en el cursor, y `Espacio` + arrastrar mueve el lienzo con la mano. Funciona también encima de la pantalla en vivo. Seleccionar una pantalla no mueve la cámara; doble clic en su nombre la acerca. Las últimas pantallas seleccionadas siguen dibujadas con la vista previa real.
- **Flujo:** el botón **Flujo** (o `⇧F`) dibuja las navegaciones como un navigation graph: flechas de acento con la punta siempre visible, en arco por encima de las pantallas que saltan y por debajo cuando vuelven. Las navegaciones que salen de un elemento llevan una etiqueta con su nombre, y ese elemento se marca con un contorno punteado en la pantalla en vivo. Las flechas de la pantalla seleccionada se ven al 100 % y el resto atenuadas. La preferencia se recuerda.
- **Pantallas como flujo:** el panel **Pantallas** muestra el journey como un árbol: cada pantalla cuelga de la que navega a ella, empezando por la inicial. Arrastra una pantalla sobre otra para indicar que esa otra navega a ella; arriba o abajo de una fila, la deja al mismo nivel, y una línea marca dónde caerá: debajo de una fila, mueve el puntero a la izquierda para sacarla de nivel (la línea se recorre hasta el nivel de destino). La pantalla inicial es solo una; puedes moverla de lugar entre las de nivel superior, pero no anidarla. Al moverla se quita la navegación anterior si no tenía disparador; las que salen de un elemento solo se quitan en **Inspector › Navegación**. Una pantalla a la que se llega por otro camino, o un ciclo, aparece como referencia con el ícono de enlace. Sin mouse, el menú de cada pantalla tiene **Anidar bajo «…»** y **Sacar de «…»**.
- **Bienvenida y tour:** la primera vez que abres la plataforma ves una bienvenida de cinco pasos, y al abrir un journey, un tour que señala cada zona del editor (Esc lo cierra; ← → cambian de paso). Para verlos de nuevo: menú **Ayuda** arriba a la derecha (o la paleta de comandos, Ctrl/⌘ K) › **Ver la bienvenida y el tour de nuevo**.
- **Modo Prototipo:** como la vista de presentación de Figma, oculta el editor y muestra solo la pantalla actual sobre un fondo oscuro. Arriba ves el nombre de la pantalla y el paso, el botón de pantalla completa real y **Salir (Esc)**; abajo, una barra con lo que puedes hacer.
  - Los elementos con navegación (disparadores) se marcan; un clic fuera de ellos los resalta.
  - Las navegaciones sin disparador, como las del Journey básico, aparecen como botones en la barra.
  - **Atrás** (`⌫` o `←`), **Reiniciar** y **Salir** (`Esc`).
  - Si la pantalla no lleva a ninguna otra, la barra lo dice: selecciona un elemento y agrega una navegación en **Inspector › Navegación**.
- **Enfoque:** muestra solo la pantalla seleccionada.
- **Catálogo:** arrastra componentes de las librerías a la pantalla, o pulsa uno para añadirlo dentro del nodo seleccionado. Las zonas inválidas se marcan. Se agrupa por librería o por categoría; cada librería muestra su versión y avisa si el documento usa otra. La flecha de un componente despliega sus variantes, que se añaden o arrastran igual. Al volver a extraer una librería, si su manifiesto cambió, se muestran los componentes y props nuevos, eliminados o cambiados para aceptarlos o rechazarlos; nada se guarda antes de aceptar.
- **Selección y edición rápida:** `⇧`+clic, en Capas o en el lienzo, agrega o quita nodos de la selección. Con nodos seleccionados puedes copiar (`Ctrl/⌘ C`) y pegar (`Ctrl/⌘ V`) entre pantallas, pestañas y journeys (los textos viajan con ellos), duplicar (`Ctrl/⌘ D`), envolverlos en un contenedor (`Ctrl/⌘ G`, solo si son hermanos) y mover el nodo arriba o abajo (`Alt ↑/↓`).
- **Qué está seleccionado:** el nodo seleccionado se marca en el lienzo con un anillo, un halo y una etiqueta con su nombre y tamaño; su contenedor padre se ve con un contorno punteado, así un hijo anidado no se confunde con él. En **Capas**, la fila seleccionada lleva una barra de acento y el árbol se desplaza solo hasta ella.
- **Vínculos en Capas:** cada fila muestra íconos de lo que el nodo tiene asociado: formulario (campo vinculado), acción (handler), estado, parámetro de ruta, navegación, hook, modelo y bloque de código. Pasa el cursor sobre la fila para leer el detalle («Campo «email» del formulario «Login»», «Usa el hook useCart»…). La leyenda de arriba muestra solo los tipos presentes en la pantalla, y un clic en Formulario, Navegación, Hook o Modelo abre su panel. Los hooks y modelos se detectan cuando el código del nodo los nombra. Para mover un nodo, arrástralo por su fila (aparece la agarradera al pasar el cursor) o usa las flechas de la fila seleccionada.
- **Layout primero:** una pantalla vacía ofrece tres layouts de partida (área segura; con scroll; encabezado, contenido con scroll y pie). En el **Catálogo**, la sección **Layout** tiene siempre Área segura (`SafeAreaView`), Scroll (`ScrollView`), Fila y Columna, para seguir dividiendo. Los componentes solo se pueden soltar dentro de un contenedor de layout, nunca directamente sobre la pantalla; cada contenedor vacío se ve como una zona punteada con su nombre. Es una regla del equipo: se desactiva con `"rules": { "layoutFirst": false }` en `rnjb.team.json` (ADR 0013).
- **Retícula del layout:** con **Retícula** (abajo a la izquierda de la pantalla) activa, cada contenedor se ve con un contorno punteado y una etiqueta con su nombre. Un clic en la etiqueta lo selecciona; arrastrarla lo mueve a otro lugar: cerca del borde de otro contenedor queda antes o después, en su centro queda dentro (anidado). Lo mismo al soltar desde el catálogo: la línea azul indica dónde caerá. Las filas y columnas nuevas llevan su nombre, y **Capas** se actualiza con cada cambio.
- **Redimensionar:** la esquina inferior derecha del nodo seleccionado (el cuadrado azul con borde blanco, del mismo tamaño a cualquier zoom) lo escala en proporción (un contenedor de layout cambia ancho y alto por separado; con `⇧`, en proporción); el contorno y las medidas siguen al puntero y el cambio es un solo paso de deshacer. Con el teclado, las flechas sobre la esquina (con `⇧`, de diez en diez). Si el componente tiene sus propias reglas de tamaño, se respetan: un ícono escribe `customSize` y pasa `size` a `custom`; un componente con tamaños solo por nombre no muestra la esquina.
- **Ancho y alto:** con un nodo seleccionado, el inspector muestra arriba los campos **W** (ancho) y **H** (alto). Escribe la medida libremente: píxeles (`120` o `120px`), un porcentaje de su contenedor (`50%`), `llenar` o nada para automático; el botón ▾ junto a cada campo ofrece siempre todas las opciones (`llenar`, `25%`, `50%`, `75%`, `100%`, `auto`), haya o no una medida escrita. `llenar` ocupa el espacio que deja el contenedor: en su dirección es `flex: 1` y a lo ancho es `alignSelf: 'stretch'`. Una medida fija quita el «llenar» que la anularía. Se guarda en el layout del nodo en el `.rnjb` y se exporta tal cual. Un componente que define su tamaño con sus props (como un ícono con `customSize`) solo admite píxeles, y uno con tamaños solo por nombre no admite medidas libres. Al arrastrar la esquina, un nodo medido en porcentaje sigue en porcentaje.
- **Alineación:** un contenedor de layout seleccionado muestra en el inspector su **dirección** (columna, fila o invertidas), una **cuadrícula 3×3** para colocar a los hijos (arriba a la izquierda, al centro, abajo a la derecha…), la **distribución** (agrupados, espacio entre, alrededor o uniforme), **estirar hijos**, **varias líneas** y la **separación** entre hijos. La cuadrícula se lee como se ve en la pantalla, sea fila o columna: el editor traduce a `justifyContent` y `alignItems`. Cualquier nodo dentro de un contenedor tiene además **En su contenedor** (`alignSelf`). Todo se guarda en el layout del `.rnjb`, se exporta tal cual y se reconoce al importar.
- **Scroll:** un `ScrollView` acomoda a sus hijos en su contenido. Su alineación, dirección, separación y padding se exportan en `contentContainerStyle` (React Native rechaza `alignItems` y `justifyContent` en el `style` de un ScrollView); su tamaño y márgenes, en `style`. La vista previa hace lo mismo, y la importación junta los dos estilos de vuelta.
- **Tope y guías inteligentes:** al redimensionar, el nodo nunca pasa del contenido de su contenedor ni de la pantalla, así que la esquina no se pierde. El borde que arrastras se atrae (a 5 px de pantalla, con cualquier zoom) a los bordes y centros de los demás nodos, a sus mismos ancho o alto, al centro y bordes del contenedor y, en `%`, a 25, 33, 50, 66, 75 y 100 %. La guía se dibuja en magenta y la medida indica a qué se ajustó (`= Encabezado`, `50 %`). Con `Alt` se arrastra sin guías.
- **Reordenar en la pantalla:** arrastra un nodo ya colocado en la pantalla en vivo y suéltalo cerca del borde de otro para dejarlo antes o después, o en el centro de un contenedor para meterlo dentro. Una línea azul marca dónde quedará (roja si las reglas de anidación no lo permiten) y **Capas** se actualiza al soltar. En Capas, cada fila muestra además el texto del componente, para distinguir los que se repiten.
- **Hojas y diálogos (bottom sheets, modales):** al soltarlos se muestran presentados y, si el componente tiene una variante `content`, en ella, para que acepte hijos. Se dibujan sobre la pantalla como en la app; su zona de selección es la hoja o la tarjeta, no el fondo oscurecido, así que lo de atrás sigue siendo seleccionable. Arrastra componentes sobre la hoja para meterlos dentro. Los límites numéricos obligatorios (`maxHeight`) quedan sin valor para que los elijas: con 0 el componente no se vería.
- **Íconos y otros componentes dentro de una prop:** si un componente recibe otro en una prop (`icon`, `leadingIcon`, `trailingIcon`), suelta el ícono sobre él y ocupa la primera de esas props que esté libre; con todas ocupadas, queda después, como hermano. En **Capas** la fila indica la prop (`→ leadingIcon`) y en el inspector, **Va en** permite cambiarlo de prop o dejarlo como contenido. Al exportar se escribe `icon={<Icono />}`, o `icon={() => <Icono />}` si la prop espera un tipo de componente (ADR 0012). Vale para cualquier prop que reciba un componente, no solo íconos: elementos (`ReactNode`, `ReactElement`), tipos de componente y funciones que devuelven un componente (`renderHeader`), aunque el tipo esté detrás de un alias.
- **Props que dependen unas de otras:** algunas librerías solo admiten ciertos valores juntos (un ícono `name` según su `category`). Al elegir uno, el inspector ajusta los demás en el mismo paso: si eliges un nombre de otra categoría, la categoría cambia con él. Una combinación que la librería no admite aparece en **Problemas**, porque el componente no se dibuja. Esto sale del manifiesto: vuelve a extraer la librería si se extrajo antes de esta versión.
- **Editar textos en la pantalla:** haz doble clic sobre cualquier texto de un componente (título, cuerpo, etiqueta, pista) y se abre un campo justo encima, con su tamaño y peso; `Enter` o salir del campo confirma, `Esc` cancela y `⇧ Enter` hace un salto de línea en textos largos. Se edita la prop que contiene exactamente ese texto; si el texto lo genera el componente, se edita su texto principal.
- **Bloques:** selecciona uno o varios nodos, escribe un nombre en el panel **Bloques** y pulsa **Guardar como bloque**. El bloque se guarda en `packs/blocks/workspace.json` y se puede arrastrar o añadir en cualquier journey; al insertarlo, sus nodos reciben IDs nuevos. Si guardas varios nodos, quedan dentro de un `View`. El menú **⋯** de cada bloque permite renombrarlo, reemplazar su contenido con la selección actual o eliminarlo (con **Deshacer** en el aviso). Los bloques de otros packs del equipo se editan en su archivo JSON.
- **Inspector:** props, layout (flexbox) y espaciado del nodo seleccionado. Un valor puede ser literal, texto del documento, token, ícono, binding o expresión. Doble clic en un texto lo edita sobre el lienzo.
- **Estados de pantalla:** cada pantalla tiene estados (por ejemplo `loading` o `success`) con datos de muestra.
- **Formularios, lógica y datos:** formularios con validación, hooks con sus dependencias, efectos editados en Monaco, y modelos y gateways en el panel **Datos**.
- **Formas y colores de la lógica:** en Capas, Hooks, Lógica, Formularios y Datos cada tipo tiene siempre la misma marca: ● azul, un valor (resultado de un hook, estado, parámetro); ◆ ámbar, un efecto o una acción; ■ verde, un formulario; ▶ cian, una navegación; ▬ gris, un modelo; □, código propio. En **Lógica**, los hooks cuelgan de un riel en el orden en que se ejecutan, y una curva une cada hook con aquellos de los que depende.
- **Hooks:** el panel **Hooks** lista los hooks agrupados por librería, con su firma, su import y qué hacen. Vienen de tres orígenes: **integrado** (React, React Native, React Navigation y React Hook Form), **extraído** (las funciones `use*` que exporta cada librería al extraer su manifiesto en Ajustes, con la descripción de su JSDoc) y **pack del equipo** (`packs/hooks/*.json`, que manda si repite un hook). Arrastra un hook a una pantalla del lienzo (se marca al pasar por encima), o pulsa **+** para añadirlo a la seleccionada. Al soltarlo, la pantalla queda seleccionada, se abre **Lógica** con la tarjeta del hook resaltada y un aviso dice dónde se añadió.
- **Construir un hook (Lógica):** los hooks cuelgan de un riel en el orden en que se ejecutan; arrastra una fila para cambiar el orden y púlsala para abrir su constructor, que se lee en pasos. Un hook que da un valor: **1 Nombre del resultado** (como lo llamarás en la pantalla; `useState` y `useReducer` dan dos cosas, `count` y `setCount`), **2 Configúralo** (cada argumento con su tipo: Texto, Número, Sí/No, Variable o Código; el editor escribe el código, comillas incluidas, y las variables solo pueden ser resultados de hooks de arriba) y **3 Úsalo en la pantalla** (los nodos que leen el resultado; un clic los selecciona). Un efecto: **1 Qué hace** (su código) y **2 Cuándo corre** (al abrir la pantalla y cada vez que cambie el valor que marques). Al final, **Así queda en el código** muestra la línea exacta que se exportará (`const [count, setCount] = useState(0);`). La versión, las dependencias de un hook que no es efecto y los enlaces libres quedan en **Avanzado**. ⚠ en la fila avisa si falta un argumento o si lee un resultado que aún no existe. Las filas abiertas siguen abiertas al cambiar de panel.
- **Ver dónde queda cada hook en el código:** en **Lógica**, **Ver código de la pantalla** (o **Ver dónde queda** en un hook, o el ícono de código de su fila en **Capas**) abre lo que escribirá la exportación para esa pantalla, sin escribir nada: el view model, la pantalla y su UI state, con la ruta de cada archivo. Cada hook está marcado: dónde se declara en la pantalla (`línea 7`) y en qué líneas la usa su JSX. Los hooks, el formulario, los bloques de código y la navegación van en la pantalla; el view model guarda el estado de la UI y las acciones que lo cambian o llaman a APIs. Una acción que solo se llama desde el código de un hook y no está conectada a ningún nodo no se crea en el view model; para crearla, conéctala a un nodo. Para comparar con un proyecto exportado, mira la carpeta y la ruta que muestra el diálogo.
- **Hooks en Capas:** arriba del árbol, **Lógica** agrupa los hooks de la pantalla como capas, en el orden en que se ejecutan, y **Formularios** sus formularios; **Vista** es el árbol de nodos. Cada hook muestra el nombre de su resultado, el hook del que viene y cuántos nodos lo usan. Arrástralo para reordenar, haz doble clic para renombrar su resultado, pulsa para configurarlo en Lógica, o usa los íconos al pasar el cursor para verlo en el código o borrarlo. Al pasar el cursor sobre un hook se resaltan los nodos que lo usan. Los grupos se pliegan como cualquier capa.
- **Argumentos explicados:** cada argumento dice qué acepta en palabras (`cualquier valor o una función`, `texto`, `una lista`) y, en los hooks integrados, para qué sirve («Con qué valor empieza; p. ej. 0, "" o false»). El tipo exacto aparece al pasar el cursor.
- **Mostrar el resultado de un hook o un campo en la pantalla:** selecciona un nodo y, en **Inspector › Props**, pulsa 🔗 junto a la prop: elige el resultado de un hook (`windowdimensionsResult`) o un campo del formulario. Al exportar, el hook se declara en la pantalla. Un nodo vinculado a un campo se exporta envuelto en un `Controller` de react-hook-form, con las props que declara el `formBinding` de su componente en el pack de la librería (valor, cambio, blur y error); sin pack, las de `TextInput` y `Switch`.
- **Capas, como en Photoshop:** los contenedores se pliegan con su flecha; arrastra cualquier fila por su agarradera y una línea con un punto marca dónde caerá, a la profundidad en que quedará (arriba o abajo de una fila: antes o después; en su centro: dentro, resaltado). Si mantienes el arrastre sobre un grupo plegado, se abre. Al seleccionar en el lienzo, el árbol abre los grupos necesarios y se desplaza hasta el nodo. En **En esta pantalla**, los hooks también se reordenan arrastrándolos y se borran desde la papelera de su fila.
- **Problemas:** `Ctrl/⌘ ⇧ M` muestra los errores y avisos del journey.

La vista previa corre aislada en un iframe y nunca ejecuta las expresiones del documento.

## Componentes

Un componente es un trozo de pantalla que se define una vez y se usa en varias partes: cada uso es una **instancia** enlazada, y editar el componente cambia todas.

- **Crear uno:** selecciona nodos de una pantalla y, en **Inspector › Acciones de componente** (o en la paleta de comandos), pulsa **Crear componente** y ponle nombre. Los nodos pasan a ser el componente y en su lugar queda una instancia. La otra vía es **soltar un bloque** de la biblioteca (arrastrándolo o con **Añadir**): la primera vez crea el componente del bloque y cada vez que lo sueltas otra vez añade una instancia más del mismo. Un bloque que contiene instancias, o que se suelta en un slot o dentro de un componente, no se puede enlazar: se inserta como copia y un aviso lo dice.
- **Verlo en el lienzo:** cada componente con usos tiene su marco `◇ Nombre · N usos`. Pulsarlo lo selecciona, como una pantalla: Capas, Inspector, Lógica y Hooks trabajan dentro de él.
- **Marcar props:** dentro del componente, selecciona un nodo, pulsa 🔗 junto a una prop y elige **Hacer prop del componente**; dale nombre. **Dejar fija** la devuelve a un valor del componente. Un texto que se hace prop conserva su valor actual en cada instancia.
- **Rellenar las props en la instancia:** selecciona la instancia; el Inspector muestra **Props de Nombre**. **Asignar** da el valor de cada prop en esa instancia, y cada instancia guarda el suyo.
- **Separar:** en **Acciones de componente**, **Separar del componente** convierte la instancia en nodos normales de la pantalla, con los valores que tenía. Un componente sin instancias no tiene marco y no se exporta.
- **Dónde se exportan:** un componente que usa una sola pantalla va en la carpeta `components/` de esa pantalla; si lo usan dos o más, o está marcado como compartido, va en `screens/components/`. Cada componente genera `<nombre>.tsx` y `<nombre>.props.ts`; **Ver código** los muestra con su ruta (una pestaña `Nombre` y otra `Nombre.props` por cada componente que usa la pantalla). Si abres **Ver código** con el marco de un componente seleccionado, solo ves sus dos archivos.
- **Dónde viven sus hooks:** el encabezado de **Lógica** lo dice: «Hooks de la pantalla Inicio» o «Hooks del componente OfferCard». El panel **Hooks** y el arrastre al lienzo añaden el hook a lo que está seleccionado, pantalla o componente. Cada hook tiene **Mover a…**: dentro de un componente lista las pantallas que lo usan, y en una pantalla, los componentes que usa. Un hook que depende de otros, o del que otros dependen, no se puede mover: se avisa y no cambia nada.

## Dispositivos

En la barra superior del editor:

- **Dispositivo** y **Versión del sistema.** El chrome del sistema cambia según la versión: Liquid Glass en iOS 26 o superior, el estilo anterior en iOS 18, y Material 3 o Material 3 Expressive en Android. Es una aproximación visual, marcada con la insignia «Vista aproximada».
- **Orientación:** vertical u horizontal.
- **Postura:** en los plegables, cerrado, desplegado o medio abierto. Desplegado se dibuja la línea del pliegue. Medio abierto (libro o mesa) la app ve dos segmentos: los elementos que cruzan el pliegue se marcan en ámbar y la insignia «Cruzan el pliegue» dice cuántos son. Los contenedores y la pantalla pueden ocupar los dos segmentos; solo se marca lo que queda partido.
- **Comparar:** revisa cómo se adapta la pantalla seleccionada a otros tamaños y plataformas. Muestra el dispositivo principal y hasta 2 más, lado a lado y a la misma escala, con su tamaño y versión de SO. Al abrirlo por primera vez propone el primer dispositivo de la otra plataforma y el más estrecho de la misma. Quita uno con su **×** o añade otro con **Añadir dispositivo…**. El principal se actualiza al instante y los demás 300 ms después de dejar de editar. `Esc` vuelve al lienzo.
- **Dispositivos personalizados:** el ícono de teléfono crea dispositivos propios en `packs/devices/custom.json`.

Al cambiar de dispositivo, si estabas editando una pantalla de cerca, el lienzo la mantiene encuadrada; si no, vuelve a mostrar todo el journey.

En el pack integrado, los dispositivos con fuente (fichas de Apple, DeviceAtlas) citan de dónde sale su tamaño; las áreas seguras, los recortes y los radios son aproximados. Para usar datos curados, agrega a `packs/devices/` un pack con el mismo `id` de dispositivo.

## Exportar

**Exportar** genera la feature library con el perfil del journey.

1. Elige el destino: una carpeta nueva, o un repositorio existente con todo el proyecto o solo `src/`.
2. Revisa el diff de cada archivo antes de escribir. En un repositorio existente se hace un merge de 3 vías con la exportación anterior, registrada en `.rnjb/export.lock.json`. Cada conflicto se resuelve con tu versión, la del repositorio o editándolo a mano.
3. Confirma. Solo se escriben los archivos que cambiaron. Si el repositorio tiene cambios sin commit, se avisa antes. Junto al lock se escribe también `.rnjb/<slug>.rnjb`: el proyecto lleva su propio journey.
4. Opcional: **Ejecutar checks** corre los checks del perfil (tsc, eslint…) sobre la carpeta elegida.

Puedes exportar varias veces sin hacer commit entre una y otra: los archivos que no tocaste a mano se actualizan sin conflictos.

## Importar

**Importar** trae un journey a la plataforma desde un `.rnjb` o desde una feature library existente. El origen solo se lee.

- **Archivo .rnjb** (el modo por defecto): elige el archivo y se copia a `journeys/<slug>/<slug>.rnjb` del espacio de trabajo, y se abre. El `.rnjb` guarda todo el journey, así que desde ahí **Exportar** genera el proyecto completo con sus carpetas. Sirve el que descargas con **Descargar .rnjb** o el `.rnjb/<slug>.rnjb` de un proyecto exportado. Si ya existe un journey con ese slug, no se sobrescribe.

Con **Carpeta local** o **URL git** se analiza un repositorio:

- **Origen:** una carpeta local (**Examinar**) o una URL git con su rama, tag o commit. Se aceptan URLs de navegación de Bitbucket Cloud y Data Center: la plataforma toma de ellas el remoto, la rama y la carpeta. El clon usa las credenciales git de la máquina y se guarda en la caché.
- **Revisión:** **Analizar** muestra el reporte sin escribir nada. **Crear journey** escribe el `.rnjb` y lo abre en una pestaña. Si el repositorio usa git, el journey guarda en `provenance.importedFrom` el remoto y el commit, nunca la ruta local.
- **Perfil:** se detecta por la estructura de carpetas, y en el reporte puedes elegir otro. Si ningún perfil llega al 70 %, se usa el perfil por defecto y lo que no coincide queda como bloques de código.
- **Reporte:** muestra la cobertura por pantalla, los archivos conservados completos como bloques de código y los archivos de `src/` que no se leyeron (no son TypeScript o pasan de 512 KB). La exportación no regenera esos archivos.

## Atajos

`?` muestra todos los atajos. Siguen las convenciones de Figma, Adobe y Affinity. `Enter`, `Esc`, `Tab` y las flechas actúan cuando el foco está en el lienzo; en los paneles conservan su función habitual.

| Lienzo                               | Atajo                                  |
| ------------------------------------ | -------------------------------------- |
| Mover el lienzo (mano)               | `Espacio` + arrastrar, o botón central |
| Desplazar / horizontal               | Dos dedos o rueda / `⇧` + rueda        |
| Acercar o alejar en el cursor        | Pellizco o `Ctrl/⌘` + rueda            |
| Acercar / alejar                     | `Ctrl/⌘ +` / `Ctrl/⌘ −`                |
| Zoom al 100 %                        | `⇧ 0` o `Ctrl/⌘ 0`                     |
| Ajustar todo / ajustar a la pantalla | `⇧ 1` / `⇧ 2`                          |
| Mover la pantalla seleccionada       | Flechas (`⇧` ×10)                      |
| Mostrar u ocultar el flujo           | `⇧ F`                                  |

| Selección                        | Atajo             |
| -------------------------------- | ----------------- |
| Agregar o quitar de la selección | `⇧` + clic        |
| Seleccionar los hijos            | `Enter`           |
| Seleccionar el padre             | `Esc` o `⇧ Enter` |
| Siguiente / anterior hermano     | `Tab` / `⇧ Tab`   |
| Siguiente pantalla (sin nodo)    | `Tab`             |
| Seleccionar todos los hermanos   | `Ctrl/⌘ A`        |

| Edición                      | Atajo                         |
| ---------------------------- | ----------------------------- |
| Copiar / cortar / pegar      | `Ctrl/⌘ C` / `X` / `V`        |
| Duplicar                     | `Ctrl/⌘ D`                    |
| Envolver en un contenedor    | `Ctrl/⌘ G` (o `Ctrl/⌘ Alt G`) |
| Desenvolver                  | `Ctrl/⌘ ⇧ G`                  |
| Mover el nodo arriba / abajo | `Alt ↑/↓` o `Ctrl/⌘ [ / ]`    |
| Eliminar                     | `⌫`                           |

| General                | Atajo                     |
| ---------------------- | ------------------------- |
| Paleta de comandos     | `Ctrl/⌘ K`                |
| Ajustes                | `Ctrl/⌘ ,`                |
| Guardar / Guardar como | `Ctrl/⌘ S` / `Ctrl/⌘ ⇧ S` |
| Deshacer / Rehacer     | `Ctrl/⌘ Z` / `Ctrl/⌘ ⇧ Z` |
| Cambiar de pestaña     | `Ctrl/⌘ 1–9`              |
| Problemas              | `Ctrl/⌘ ⇧ M`              |

## Si algo falla

- **«El servicio local no está activo»:** comprueba que `pnpm dev` siga corriendo y pulsa **Reintentar** en Inicio.
- **«No se pudo guardar el archivo»:** abre **Problemas**. Si otro programa cambió el archivo, la plataforma te ofrece comparar, conservar tus cambios o recargar.
- **Un componente se ve como marcador:** su librería no tiene bundle (falta la fuente o un shim nativo). Revisa la fuente en **Ajustes**.
- **Pantalla estrecha:** con menos de 1024 px de ancho solo se muestra el lienzo; amplía la ventana para editar.
