# DESIGN.md — Centroamérica desde el espacio (rediseño, noviembre de 2026)

**Producto:** atlas web con datos satelitales abiertos de Honduras y El Salvador (luz nocturna, inundación, lagos, riesgo).
**Quién lo usa:** el jurado de la UNAH el 9 de noviembre; después técnicos de COPECO y público general, mucho desde el celular.
**Trabajo de la portada:** que en 5 segundos se vea que esto son *mediciones reales desde el espacio* y que haya un camino claro a cada hallazgo.
**Trabajo de Eta e Iota:** contar un hallazgo verificable (qué vio el satélite tras Eta) y dejar comprobarlo municipio por municipio.

Alcance de esta ronda: `index.html` y `valle-sula.html`. El resto del sitio adopta el sistema después de la UNAH.
Stack: HTML estático + Leaflet (no Next.js). Las reglas de *Arquitectura* de Next.js no aplican; el resto sí.

---

## Concepto

**«Atlas nocturno»: la imagen manda, la interfaz se retira.** Cada página abre con una imagen real de la NASA a sangre; el texto se apoya en ella y la interfaz (botones, cajas) aparece solo donde se interactúa.

## Color

Pocos colores, y cada uno significa algo en los datos. Ninguno se usa como adorno.

| Token | Hex (claro / oscuro) | Rol | Por qué |
|---|---|---|---|
| `--fondo` | `#F3F5F7` / `#0E1116` | Fondo de página | Gris frío neutro: no compite con la imagen y no es el crema de siempre. |
| `--tinta` | `#11161C` / `#E8ECF1` | Texto principal | Contraste 16:1 sobre el fondo. |
| `--tenue` | `#56606B` / `#9AA4AF` | Texto secundario, fuentes | 5,6:1 sobre `--fondo` claro (AA). |
| `--noche` | `#04060A` | Marco de las imágenes satelitales | Es el negro real del espacio en las imágenes; solo vive detrás de ellas, nunca como fondo de página. |
| `--sodio` | `#F2B045` | Luz medida (datos) | Es el color real de las lámparas de sodio en Black Marble. Solo para datos de luz y para el foco de teclado; nunca para palabras del titular ni botones. |
| `--agua` | `#3B7DD8` | Agua, inundación | Coherente con las capas de SWOT y OPERA. |
| `--perdida` | `#C23B2A` | Caída de luz, alerta | Solo para «por debajo de lo normal». Texto en rojo: 5,2:1 sobre `--fondo`. |

## Tipografía

Una sola familia: **Public Sans** (Google Fonts, licencia OFL). Es la tipografía del sistema de diseño del gobierno de EE. UU.: institucional, legible, con números tabulares. Sobria a propósito: el carácter lo pone la imagen.

| Rol | Tamaño / peso | Uso |
|---|---|---|
| Titular de página | `clamp(2.6rem, 7vw, 5.2rem)` / 800, interletra -0,03em | Una vez por página, sobre la imagen. |
| Cifra | `clamp(2.4rem, 5vw, 3.6rem)` / 700, números tabulares | Los hallazgos («37 %», «2,8 m»). |
| Subtítulo | 1,5rem / 700 | Secciones. |
| Cuerpo | 1,0625rem / 400, interlineado 1,6 | Texto corrido, **máximo 64 caracteres por línea**. |
| Nota | 0,875rem / 400, `--tenue` | Fuentes, método, advertencias. |

Escala: 0,875 · 1,0625 · 1,5 · 2,4–3,6 · 2,6–5,2 rem.

## Layout

**Portada: el título vive en la oscuridad de La Mosquitia.**

```
┌────────────────────────────────────────────────────────────┐
│ [Black Marble a sangre: HN y SV de noche]                    │
│   · San Pedro Sula                                           │
│                           · Tegucigalpa      ░░░░░░░░░░░░░░░ │
│ · San Salvador                               Centroamérica   │
│                                              desde el espacio│
│                                              Honduras y El    │
│                                              Salvador, medidos│
│                                              noche por noche. │
└────────────────────────────────────────────────────────────┘
  Lo que encontramos                               (fondo claro)

  37 %          La Lima tenía el 37 % de su luz normal la
                primera noche que el satélite pudo ver tras Eta.
                Eta e Iota: lo que el satélite pudo ver

  2,8 m         Bajó el Lago de Yojoa entre noviembre de 2023
                y julio de 2024, medido por SWOT.
                Plataforma en vivo

  +12 %         Creció la luz de las ciudades de Honduras
                de 2014 a 2025.
                Honduras de noche

  Más: Mi municipio hoy, El Salvador de noche, Mapa de estrellas
  ─ pie: fuentes, aviso de COPECO, derechos ─
```
En celular la imagen se recorta hacia el centro del país y el título baja debajo de la imagen (no encima) para mantener contraste.

**Sección tipo (Eta e Iota):**
```
┌─ cortina antes/después a sangre (27 sep | 8 nov) ───────────┐
│  27 de septiembre            ┃            8 de noviembre     │
└──────────────────────────────┃──────────────────────────────┘
  Eta e Iota: lo que el satélite pudo ver
  [hallazgo en prosa, ≤64 caracteres por línea, cifras en negrita]
  Fechas:  27 sep y 8 nov · 27 sep y 14 nov · 27 sep y 1 ene   (enlaces de texto)

  ¿Qué vio el satélite en cada municipio?
  ┌──────── mapa ────────┐  San Pedro Sula
  │                      │  73 %   primera noche visible
  │                      │  104 %  noches de noviembre
  └──────────────────────┘  [gráfica]
```
Alineación: una columna de lectura de 64ch alineada a la izquierda; imágenes y mapas rompen la columna a todo el ancho.

## Principios

1. **La imagen es el contenido.** Nada se pone encima de una imagen satelital salvo el titular y etiquetas de lugar.
2. **Cada cifra lleva su fuente al lado**, en `--tenue`, no en una nota al pie lejana.
3. **Sin cajas por defecto.** Se separa con espacio y tamaño, no con bordes, sombras ni tarjetas. Una caja solo si agrupa controles.
4. **El color es dato.** Ámbar = luz, azul = agua, rojo = pérdida. Si no es dato, es tinta o gris.
5. **Lo que no se pudo medir se dice igual de grande** que lo que sí.

## Dónde se gasta la audacia

**El titular puesto en la oscuridad de La Mosquitia**, sobre la imagen real de la NASA. La zona más oscura del país es justo el espacio que deja libre la propia medición. Todo lo demás es disciplinado.

Movimiento: un solo momento. En Eta e Iota, al cargar, la cortina se desliza una vez desde la izquierda hasta la mitad (1,2 s) para enseñar que se puede arrastrar. Con `prefers-reduced-motion` aparece quieta en la mitad.

---

## Auditoría contra los defaults de diseño generado por IA

| Default | Cómo estaba | Qué cambio |
|---|---|---|
| Crema + serif + terracota | No aplicaba | — |
| Negro casi puro + acento ácido | Azul marino con degradado + ámbar en todo | El negro queda solo detrás de las imágenes reales; el fondo de página es gris claro. El ámbar solo marca datos de luz. |
| Layout de periódico con filetes | No aplicaba | Separo con espacio, no con líneas. |
| Todo en tarjetas idénticas | Portada: 6 tarjetas iguales con emoji | Sin tarjetas: hallazgos como cifras grandes + enlace de texto. |
| Eyebrow en mayúsculas | No aplicaba | — |
| Metadatos con «·» | En botones de fecha, tooltips, listas («27 sep · 8 nov») | Comas, «y» o saltos de línea. |
| «→» pegado a botones | No aplicaba | Enlaces sin flecha. |
| Monoespaciada para etiquetas | No aplicaba | — |
| Una palabra del titular en otro color | «desde el espacio» en ámbar | Titular de un solo color. |

Además: quito los emojis como iconos (🌃🌋🛰️…) y los botones en forma de píldora para cosas que son enlaces.

## Suelo de calidad (a verificar antes de entregar)

Contraste AA, foco visible en `--sodio`, áreas táctiles de 44 px, sin scroll horizontal a 360/768/1280/1920, imagen de portada con `width`/`height` fijos y precarga (LCP < 2,5 s, CLS < 0,1), metadatos, OG y canonical, `prefers-reduced-motion`.

**Quitar un accesorio antes de entregar:** la lista de etiquetas de ciudades sobre la imagen se limita a 3 (San Pedro Sula, Tegucigalpa, San Salvador).

---

# Anexo (noviembre de 2026): el mapa — símbolos y movimiento

Alcance: `plataforma.html` (con `herramientas.js`) y `valle-sula.html`. Países y Mi municipio adoptan la misma gramática después.

## Diagnóstico

| Hoy | Problema |
|---|---|
| Sismos, ríos, ciclones, hospitales, escuelas y lagos son círculos con borde blanco | No se distingue medición de modelo ni de infraestructura; el borde blanco brilla más que el dato. |
| Lluvia, calor, UV y aire son píldoras de color con un número | Píldora = estética de app genérica; la lluvia llena el mapa de «0» sin unidad. |
| La Estación Espacial es un emoji 🛰️ con estela punteada | El emoji contradice la regla «sin emojis como iconos» y se ve distinto en cada sistema. |
| Las capas aparecen de golpe | No se ve qué cambió ni en qué orden ocurrió. |
| Mapa base con muchos nombres al mismo peso que los datos | Los nombres compiten con el dato. |

## Gramática de símbolos: la forma dice qué tipo de dato es

| Familia | Forma | Dónde | Reglas |
|---|---|---|---|
| **Observación puntual** (algo que pasó ahí) | Círculo **relleno**, sin borde blanco; contorno de 1 px de `--noche` al 50 % | Sismos, ciclones, lagos SWOT, sismos desde 1900 | El **tamaño** es la magnitud. El color, la familia del dato (amenaza = escala de rojo, agua = `--agua`). |
| **Modelo por lugar** (un pronóstico) | **Número sin caja**, con halo oscuro, sobre un punto de 3 px | Lluvia, calor, UV, calidad del aire, caudal | El color del número es la escala. **No se dibujan valores sin importancia**: lluvia < 1 mm, UV < 3. La unidad va en la leyenda y en el tooltip. |
| **Infraestructura** (algo que existe) | Círculo **hueco**, 2 px, sin relleno | Hospitales y salud (`--perdida` claro), escuelas (`--sobre-noche`) | Más pequeño que cualquier observación: nunca compite con el dato. |
| **En movimiento** | Punto brillante de 5 px con **estela que se desvanece** (no punteada) | Estación Espacial, satélites visibles | Sin emoji. La estela muestra los próximos 90 minutos con opacidad decreciente. |
| **Zona** | Relleno sin contorno | Inundación, municipios | Igual que hoy. |

**Selección:** el elemento elegido recibe un anillo de 2 px en `--sobre-noche`.
**Mapa base:** los nombres de lugares bajan al 55 % de opacidad; el dato siempre va por encima.

## Movimiento: responde a lo que haces

Nada se mueve solo, salvo lo que se mueve en la realidad (la Estación Espacial). Cada transición cuenta algo del dato.

| Acción | Movimiento | Duración |
|---|---|---|
| Encender una capa de puntos | Los puntos aparecen **en el orden del dato**: los sismos del más viejo al más reciente; los demás, del valor mayor al menor. Cada punto crece de 0 a su tamaño. | 700 ms en total, 220 ms por punto, *ease-out* |
| Encender una capa de números | Cada número sube 4 px y aparece; los valores altos primero. | 500 ms en total |
| Encender o apagar una capa de imagen | Fundido | 250 ms |
| Apagar una capa de puntos | Fundido | 180 ms |
| Elegir un lugar en una lista o en la búsqueda | El mapa vuela hasta él y un **anillo late una vez** y se apaga | 700 ms |
| Cambiar el modo en Eta e Iota | Los municipios cambian de color con una transición | 300 ms |

**Con «reducir movimiento»** (`prefers-reduced-motion`) o con la pestaña en segundo plano, todo aparece en su estado final, sin animar.

## Auditoría de este anexo

- Sin píldoras, sin emojis, sin «·».
- Un solo momento orquestado por página: en Eta e Iota sigue siendo la cortina; en la plataforma no se agrega ninguno (la Estación Espacial se mueve porque se mueve de verdad).
- **Quitar un accesorio:** descarto la idea de animar el conteo de los números de 0 a su valor; basta con que aparezcan en orden.

# Anexo 2 (noviembre de 2026): la plataforma como visor, al estilo Google Earth

Pedido del usuario: «un mapa grande en la plataforma y íconos para las herramientas tipo Google Earth».

## Diagnóstico (celular, 375 px)
- El mapa empezaba a 856 px: una pantalla entera de título, texto y enlaces antes de verlo.
- 22 herramientas como enlaces de texto sin orden, 888 px de alto, **debajo** del mapa: al tocar una, el mapa quedaba fuera de la pantalla y el resultado aparecía aún más abajo.

## Concepto
El mapa es la página. Ocupa todo el ancho y el alto disponible bajo la barra del sitio; todo lo demás flota sobre él como placas oscuras.

```
┌──────────────────────────────────────────────────────────────┐
│ Centroamérica desde el espacio   Eta e Iota  Plataforma  …   │  barra del sitio
├────┬─────────────────────────────────────────────┬───────────┤
│ ◇  │ ┌ Agua ───────────────┐                      │ [Buscar ] │
│Capas│ │ Zonas que se inundan│                      │       [+] │
│ ▶  │ │ Casas en zonas …    │        MAPA          │       [−] │
│Reco│ │ Lagos y ríos        │                      │           │
│ ◌  │ └─────────────────────┘                      │           │
│Agua│ ┌ Resultado ─────────────────────── [Ocultar]┐│  leyenda  │
│ …  │ │ texto de la herramienta + su panel         ││           │
│ ⋯  │ └────────────────────────────────────────────┘│           │
└────┴─────────────────────────────────────────────┴───────────┘
  riel   cajón (uno a la vez)       hoja de resultados
```
En el celular el riel pasa a ser una barra inferior y el cajón y la hoja suben desde abajo (hojas inferiores), nunca a la vez.

## Riel de íconos
- 7 botones: Capas, Recorrido, Agua, Bosque, Noche, Tierra, Más. Ícono de trazo propio (SVG en línea, sin emojis) con la palabra debajo: en el celular no hay «hover» para un tooltip.
- 48 × 48 px como mínimo; `aria-expanded` y `aria-controls` hacia el cajón; Esc cierra.
- Un punto ámbar sobre el ícono avisa que una herramienta de ese grupo está encendida.

## Reglas
1. Una herramienta de datos a la vez: encender una apaga la anterior (como el recorrido guiado). Las utilidades (¿Qué hay aquí?, medir, sismos) conviven.
2. El resultado siempre aparece **sobre el mapa** (hoja), nunca fuera de la pantalla.
3. El título, el texto de presentación y el aviso completo de «no es un sistema oficial de alerta» bajan debajo del visor; sobre el mapa queda una versión corta permanente del aviso.
4. Zoom y buscador a la derecha; la leyenda abajo a la derecha.

## Auditoría
- No es «todo en tarjetas idénticas»: hay tres piezas con funciones distintas (riel, cajón, hoja), todas de la placa oscura existente.
- Sin eyebrows en mayúsculas, sin «→» en botones, sin monoespaciada.
- Lo que se quitó: la barra de 22 enlaces bajo el mapa.
