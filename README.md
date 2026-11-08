# Centroamérica desde el espacio

Mapas de contaminación lumínica de Honduras y El Salvador con imagen nocturna real de la NASA y cifras del sensor VIIRS.

## Contenido

- `index.html`: portada con enlaces a los dos mapas.
- `honduras.html` y `el_salvador.html`: los mapas.
- `plataforma.html`: riesgos, mar, ambiente, infraestructura y cielo con datos en vivo (sin claves). Incluye tabla de fuentes con estado, licencia y límites, y la hoja de ruta.
- `data/`: aquí van los JSON con datos reales. Los mapas los cargan solos.
- `exportar_viirs.py`: genera esos JSON con Google Earth Engine.
- `actualizar_datos.py` y `exportar_osm.py`: copian a `data/` los ciclones del NHC, la órbita de la Estación Espacial, los satélites más brillantes y los hospitales y escuelas de OSM.
- `build.mjs` y `package.json`: arman `dist/`, lo único que se publica.
- `.github/workflows/actualizar-datos.yml`: tarea de GitHub Actions que ejecuta esos dos scripts sola (ver sección 4).

## 1. Publicar en Cloudflare (gratis, con el código privado)

Sitio publicado: https://centroamerica-desde-el-espacio.prodbymontu.workers.dev/

El repositorio es privado. Cloudflare Workers lo lee, ejecuta `npm run build` y publica **solo** la carpeta `dist/`, porque así lo indica `wrangler.jsonc`. Esa carpeta la arma `build.mjs`:

- Copia las cuatro páginas y los datos de `data/`, con HTML, CSS y JavaScript comprimidos.
- No publica los scripts de Python, la tarea de GitHub Actions, el README ni la licencia.

**No borres `wrangler.jsonc`.** Sin ese archivo, Cloudflare sube la carpeta entera y cualquiera puede descargar los scripts.

Configuración en Cloudflare (Workers & Pages → el proyecto → Settings → Build):

| Campo | Valor |
|---|---|
| Repositorio | `centroamerica-desde-el-espacio`, rama `main` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Root directory | `/` |

Cada cambio en `main`, incluidos los de la tarea automática, publica de nuevo el sitio. El plan gratis de Workers Builds da 3000 minutos de compilación al mes. Cada publicación tarda menos de un minuto y la tarea solo guarda cuando un dato cambió (normalmente entre 250 y 400 veces al mes), así que sobra margen. Si alguna vez se pasara, el sitio sigue en línea con la última versión publicada.

Para ver la versión publicada en tu Mac: `npm install`, luego `npm run build`, y abre `dist/` con un servidor local.

Si abres los archivos con doble clic desde tu computadora, el mapa funciona, pero no carga la carpeta `data/` automáticamente (el navegador lo bloquea). En ese caso usa el botón “Cargar datos reales (JSON)”.

## Derechos

© 2026 Iso Corporations. Todos los derechos reservados (ver `LICENSE`). Ten en cuenta que ningún sitio web puede ocultar su HTML y JavaScript a quien lo visita: la compresión lo hace difícil de leer y copiar, y el aviso legal da base para reclamar, pero no lo vuelven imposible.

## 2. Generar las cifras reales

```bash
pip install earthengine-api
earthengine authenticate
python exportar_viirs.py --project TU-PROYECTO-GEE --pais honduras
python exportar_viirs.py --project TU-PROYECTO-GEE --pais el_salvador
```

Los archivos quedan en `data/honduras_viirs.json` y `data/el_salvador_viirs.json`. Súbelos a GitHub y los mapas mostrarán las cifras y las tendencias por año.

Generados el 2026-11-03 con el proyecto `maps-513613` (cuenta prodbymontu@gmail.com), años 2014–2025 (NOAA publica hasta septiembre de 2026, así que 2026 aún no está completo).

- La radiancia de cada área protegida se calcula sobre su polígono oficial de WDPA, pero **el polígono no se copia al sitio**: la licencia de WDPA no permite redistribuirlo sin permiso de UNEP-WCMC. En el mapa, las áreas aparecen como puntos aproximados. Con permiso escrito, agrega `--poligonos` al comando.
- En 2026 WDPA renombró el campo `WDPAID` a `SITE_ID` / `SITE_PID`; el script ya acepta ambos.
- Si Earth Engine dice "Caller does not have required permission to use project", revisa la cuenta con la que iniciaste sesión: debe ser la dueña del proyecto. Repite `earthengine authenticate --force` y elige la cuenta correcta.

## 3. Mapa de estrellas

Ya está conectado a AstroMap (https://astromap-green.vercel.app) en cuatro lugares. Para cambiarlo:

- En `index.html` y `plataforma.html`: `const ASTRO_URL = "...";`.
- En `honduras.html` y `el_salvador.html`: `"Ver mapa de estrellas", "url": "..."`.

## 4. Copia automática de datos (GitHub Actions)

Al subir la carpeta `.github/` al repositorio, GitHub ejecuta sola la tarea "Actualizar datos". No usa claves.

| Qué | Cada cuánto | Archivo |
|---|---|---|
| Ciclones activos del NHC | Cada hora | `data/nhc_current.json` |
| Órbita de la Estación Espacial (CelesTrak) | Cada 6 horas | `data/iss_tle.txt` |
| Satélites más brillantes (grupo «visual» de CelesTrak) | Cada 6 horas | `data/visual_tle.txt` |
| Hospitales y escuelas (OpenStreetMap) | Los lunes | `data/osm_health.json`, `data/osm_schools.json` |

- Primera vez: pestaña **Actions** → "Actualizar datos" → **Run workflow** (opción `todo`). Así no esperas al primer horario.
- Si una fuente falla, la tarea conserva la copia anterior y marca el paso con un aviso. Nunca escribe datos con forma inesperada.
- Solo guarda cambios cuando algo cambió. La copia del NHC se renueva al menos cada 6 h aunque no haya ciclones; si la página encuentra una copia de más de 12 h, avisa que puede estar desactualizada en lugar de decir "sin ciclones".
- Cada cambio guardado hace que Cloudflare Pages publique de nuevo el sitio.

Si algo no funciona:

- Error 403 al guardar: Settings → Actions → General → Workflow permissions → "Read and write permissions" (ya quedó activado).
- El repositorio privado usa minutos de GitHub Actions: el plan gratis trae 2000 al mes y esta tarea gasta unos 850 (unas 850 ejecuciones al mes; GitHub cobra cada una como un minuto mínimo). Revísalo en Settings → Billing.
- Los horarios de GitHub pueden retrasarse varios minutos en horas de mucha carga.

Para correrlo en tu Mac: `python3 actualizar_datos.py` (o `nhc` / `tle` para uno solo).

## 5. Páginas nuevas (noviembre de 2026)

| Página | Qué muestra | Datos |
|---|---|---|
| `valle-sula.html` | Eta e Iota (2020): cortina antes/después con imagen diaria de la NASA (cualquier fecha desde 2012) y, por municipio de Honduras, días que el satélite estuvo ciego por nubes y la luz de las noches despejadas de noviembre frente a su rango normal. Hallazgo: del 4 al 9 de noviembre no hubo noches despejadas sobre el Valle de Sula; el satélite no pudo ver el apagón | `data/eta_iota.json`, `data/municipios.geojson` |
| `municipios.html` | Mi municipio hoy: lluvia de hoy a pasado mañana, población, escuelas, salud y luz de noche, cada dato por separado, sin índice de riesgo inventado | `data/municipios.json`, `data/lluvia_municipios.json` |
| `plataforma.html` + `herramientas.js` | Copiar enlace de la vista, ¿qué hay aquí?, sismos de magnitud 6 o más desde 1900, descargar capas visibles (GeoJSON), imprimir | Archivos del sitio y USGS |

Cómo se generan:

- `python exportar_municipios.py --project maps-513613`: límites (geoBoundaries), población (WorldPop 2025), luz 2014 y 2025, conteo de escuelas y salud de OSM, y la serie diaria de Eta e Iota. Se corre una vez; tarda unos 15 minutos.
- `python actualizar_lluvia.py`: pronóstico por municipio. Lo corre solo `.github/workflows/lluvia-municipios.yml` dos veces al día.

Advertencias que la página ya muestra:

- El Salvador tiene 44 municipios desde el 1 de mayo de 2024; los 262 anteriores son ahora distritos. geoBoundaries trae los distritos, y así se llaman en la página. Confirmar con el CNR antes de un uso institucional.
- Una baja de luz tras Eta puede ser apagón, inundación o casas destruidas: el satélite no distingue cuál.
- WorldPop es una estimación por modelo y queda por debajo de las cifras oficiales (9,4 millones en Honduras, 5,5 en El Salvador).

## 6. Nivel de lagos con SWOT (NASA/CNES)

Herramienta «Nivel de lagos (SWOT)» en la plataforma: 7 lagos y embalses (Yojoa, El Cajón, Ilopango, Coatepeque, Güija, Cerrón Grande, Olomega) con su nivel desde 2023.

- `python exportar_swot.py`: busca el código de cada lago en la base de lagos de SWOT (necesita cuenta gratuita de NASA Earthdata en `~/.netrc`; baja archivos de ~100 MB a `.cache_swot/`, que no se sube) y guarda `data/swot_ids.json` y `data/swot_lagos.json`.
- Con los códigos ya guardados, `python exportar_swot.py --series` no pide cuenta. Lo corre `.github/workflows/swot-lagos.yml` cada miércoles.
- Los embalses son alargados: el script elige el lago más grande a menos de 10 km del punto, no el más cercano (con el más cercano, El Cajón y Cerrón Grande quedaban emparejados con lagunas de menos de 1 km²).
- Hallazgo: el Lago de Yojoa bajó 2,8 m, de 636,2 m (28 de noviembre de 2023) a 633,3 m (15 de julio de 2024), en la sequía de El Niño, y estaba en 638,3 m el 27 de octubre de 2026.
- SWOT es un producto provisional: errores de decímetros posibles, una pasada cada ~21 días, nivel sobre el geoide. No sirve para operar embalses.

## 7. Zonas que se inundan en el Valle de Sula (OPERA, NASA)

Herramienta «Zonas que se inundan (Valle de Sula)» en la plataforma: porcentaje de pasadas del radar con agua en cada píxel de 30 m, y escuelas y centros de salud de OpenStreetMap con agua frecuente (15 % de las pasadas o más) a menos de 100 m.

- Fuente: OPERA DSWx-S1 de la NASA (radar Sentinel-1: ve a través de las nubes), desde agosto de 2024, en Google Earth Engine. Se quita el agua permanente con JRC Global Surface Water (ocurrencia ≥ 75 %).
- `python exportar_inundacion.py --project maps-513613`: la primera vez lanza una tarea de Earth Engine (unas 1150 imágenes; 30–60 minutos) que guarda el resultado en `projects/maps-513613/assets/inundacion_sula_frec`. Después reutiliza ese resultado. Para recalcular con datos nuevos, borra el asset en el Code Editor y vuelve a correrlo.
- Límites: solo el Valle de Sula; dos temporadas de lluvia (Eta e Iota quedan fuera: el producto empieza en 2024); el radar puede confundir pavimento mojado o sombras con agua. Es una estimación por satélite, no un mapa oficial de amenaza: confirmar con COPECO antes de usarlo para decidir.

## 8. Profundidad del mar en las Islas de la Bahía (ICESat-2, NASA)

Herramienta «Profundidad del mar (Islas de la Bahía)» en la plataforma: profundidad del fondo marino alrededor de Utila, Roatán y Guanaja medida por el láser del satélite ICESat-2 (producto ATL24, batimetría costera), en celdas de unos 55 m.

- `python exportar_batimetria.py`: pide a NASA Harmony (servicio trajectory-subsetter) que recorte todas las pasadas de ATL24 a la caja de las islas, así se bajan pocos MB en vez de ~10 GB. Toma los fotones clasificados como fondo (clase 40), sin marcas de baja confianza ni de profundidad excedida, y guarda la mediana por celda en `data/batimetria_islas.json`.
- Necesita la cuenta de NASA Earthdata en `~/.netrc`; crea su propio token (se guarda en `.cache_icesat/`, que no se sube). Si se corta, al volver a correrlo retoma el mismo trabajo de Harmony.
- Filtro (verificado el 3 de noviembre de 2026): solo celdas con al menos 5 fotones, en el mar (sin tierra) y a menos de 3 km de la costa. Más lejos, las celdas tenían pocos fotones (mediana 4) y «profundidades» de 14 a 23 m donde el mar tiene cientos de metros: era ruido del clasificador.
- Límites: el láser solo ve el fondo en agua clara (hasta unos 30–40 m) y deja huecos entre pasadas. Es una ayuda científica, **no una carta de navegación**.

## 9. Pérdida de bosque en La Mosquitia (OPERA DIST-ALERT, NASA)

Herramienta «Pérdida de bosque (La Mosquitia)» en la plataforma: dónde el satélite confirmó pérdida de vegetación en los últimos 12 meses en Gracias a Dios, Iriona, Dulce Nombre de Culmí y Catacamas, en celdas de ~1 km, con hectáreas por mes y por área protegida (Río Plátano, Tawahka, Patuca, Rus Rus, Warunta, Mocorón).

- Fuente: OPERA DIST-ALERT-HLS v1 (NASA JPL, LP DAAC), Landsat + Sentinel-2 a 30 m. Códigos según la especificación OPERA DIST HLS V1, tabla 4-1: se cuenta solo pérdida **confirmada** (fuerte = códigos 6 y 8, más de la mitad de la vegetación; parcial = 3 y 7). Las detecciones «primera» y «provisional» se ignoran.
- `python exportar_bosque.py`: busca en CMR el gránulo más reciente de cada cuadro MGRS (cada uno arrastra el estado de un año), baja dos capas por cuadro (~1,5 MB; caché en `.cache_dist/`, que no se sube) y escribe `data/bosque_mosquitia.json`. Usa la cuenta de Earthdata de `~/.netrc`.
- Áreas protegidas: los polígonos de WDPA se sacan una vez de Earth Engine (`--areas`) a `insumos/areas_mosquitia.geojson`. Esa carpeta no se publica: la licencia de WDPA no permite redistribuir los polígonos.
- Automático: `.github/workflows/bosque-mosquitia.yml`, los lunes. **Necesita** los secretos `EARTHDATA_USER` y `EARTHDATA_PASS` en GitHub (Settings → Secrets and variables → Actions); sin ellos, la tarea avisa y no hace nada.
- Límites (bosque): pérdida de vegetación **no es lo mismo que deforestación**: incluye quemas de sabana de pino (el pico es marzo–abril), huracanes y ríos que cambian de cauce. Las nubes retrasan la detección. Es una alerta para revisar en el terreno, no un dato oficial; la autoridad forestal es el ICF.

## 10. Islas de calor en Tegucigalpa, San Pedro Sula y San Salvador (ECOSTRESS, NASA)

Herramienta «Islas de calor (ciudades)» en la plataforma: qué zonas de cada ciudad tienen la superficie más caliente que su entorno en las tardes despejadas, y qué escuelas y centros de salud de OpenStreetMap quedan en las zonas más calientes (+4 °C o más).

- Fuente: ECOSTRESS (sensor térmico de la NASA en la Estación Espacial), producto ECO_L2T_LSTE v002, 70 m, desde 2018. Se usa la v002 porque la v003 solo trae 2025–2026. La Estación pasa a horas distintas cada día: se toman solo las pasadas de 12:00 a 15:59, el momento más caliente (Landsat pasa a las 10:30 y no lo ve).
- `python exportar_calor.py`: lee solo el recorte de cada ciudad de cada imagen (COG por HTTP con el token de Earthdata; sin bajar la imagen entera), quita nubes, agua y pasadas con menos del 80 % despejado o con mediana menor a 15 °C (nubes que la máscara no vio). En cada pasada resta la mediana del recuadro y luego toma la mediana por píxel (mínimo 5 pasadas). Escribe `data/calor.json` y `data/calor_<ciudad>.png`.
- No tiene tarea automática: el patrón de calor de una ciudad cambia en años, no en semanas. Correrlo una vez al año basta.
- Límites: es la temperatura de la **superficie** (techos, asfalto, suelo), no del aire; no sirve para dar alertas de calor. El suelo desnudo y los potreros secos de los cerros también salen calientes. La comparación es contra la mediana del recuadro, así que depende de cuánto campo y bosque entra en él: en San Salvador casi toda el área metropolitana queda caliente frente a su anillo verde (399 de 441 escuelas y centros de salud). Sirve para decidir dónde plantar árboles, poner techos claros o priorizar escuelas.

## 11. Casas en zonas que se inundan del Valle de Sula (Open Buildings + OPERA)

Herramienta «Casas en zonas que se inundan (Valle de Sula)» en la plataforma: cuántos techos detectados por satélite quedan donde el radar vio agua seguido (15 % o más de las pasadas) o a veces (5–15 %), por cuadro de 1 km y por municipio.

- Fuentes: Google Open Buildings v3 en Earth Engine (polígonos de edificios detectados con IA en imágenes de alta resolución; solo confianza ≥ 0,75 y ≥ 15 m²; licencia CC BY 4.0 / ODbL) y la frecuencia de agua de la sección 7 (asset `inundacion_sula_frec`, que debe existir antes).
- `python exportar_casas_inundables.py --project maps-513613`: cuenta los edificios por su centro en la malla de 30 m del radar y suma por municipio (geoBoundaries) y por cuadro de 0,01°, como tareas de Earth Engine que guardan tablas `casas_inundables_*` en el proyecto. Para recalcular, borra esas tablas.
- Privacidad: no se publica ningún edificio suelto, solo conteos por cuadro de ~1 km.
- Resultado (4 nov 2026): 1875 techos donde se vio agua seguido y 921 a veces, de 609 261 en el recuadro; Puerto Cortés encabeza (965). **Es un mínimo**: el radar Sentinel-1 casi no detecta agua dentro de zonas urbanas (doble rebote en las paredes: la calle inundada se ve brillante, no oscura) y el periodo 2024–2026 no tuvo un evento como Eta e Iota (La Lima sale con 98 techos). Para barrios inundados en un huracán, usar una huella de inundación del evento (por ejemplo, de Copernicus EMS) en una fase 2.
- Límites: un techo no es una vivienda (incluye bodegas, galeras, iglesias); Open Buildings tiene errores en techos pequeños o bajo árboles; el radar empieza en agosto de 2024 y puede confundir parcelas inundadas a propósito con crecidas. Estimación por satélite, no un mapa oficial de amenaza.

## 12. La noche año por año (VIIRS, 2014 a hoy)

Herramienta «La noche año por año» en la plataforma: deslizador (y botón de reproducir) con la luz nocturna de Honduras y El Salvador de cada año, y los 10 municipios que más superficie iluminada ganaron.

- Fuente: NOAA VIIRS DNB VCMSLCFG en Earth Engine (la misma de las cifras del sitio). Cada año es la mediana de sus meses; se dibuja desde 1 nW/cm²/sr en escala logarítmica hasta 50 nW.
- `python exportar_noche_anual.py --project maps-513613`: escribe `data/noche_<año>.png` y `data/noche_anual.json` (por municipio y año: luz media y km² con más de 1 nW). Correrlo una vez al mes basta para el año en curso.
- 2012–2013 no entran: la serie mensual empieza en 2014 y el Black Marble de 2012 tiene otro procesamiento.
- El año en curso es **parcial y no comparable**: con 9 meses (nov 2026) pesan más la estación seca y los incendios, que este producto no filtra, y el área iluminada «sube» 25 % de golpe. El ranking usa solo años completos.
- Resultado: de 2014 a 2025 el área con luz nocturna pasó de 5539 a 9089 km² (+64 %). Más ganancia: Distrito Central (+145 km²), Choloma (+78), Juticalpa (+72), San Miguel (+65). VIIRS ve mal la luz blanca de los LED, así que subestima el crecimiento reciente.

## 13. Altura del bosque en La Mosquitia y Celaque (GEDI, NASA)

Herramienta «Altura del bosque (GEDI)» en la plataforma: altura del dosel medida por el láser GEDI de la NASA (desde la Estación Espacial, abril 2019 a julio 2025), por celdas de ~1,1 km en La Mosquitia y ~280 m en Celaque, y cuánto bosque alto (30 m o más) hay dentro y fuera del área protegida.

- Fuente: `LARSE/GEDI/GEDI02_A_002_MONTHLY` en Earth Engine. Altura = rh98. Solo disparos con quality_flag = 1, degrade_flag = 0, sensibilidad ≥ 0,98 y fuera del agua (persistencia Landsat < 10 %). Áreas protegidas de WDPA, solo para el cálculo (no se publican).
- `python exportar_gedi.py --project maps-513613`: escribe `data/bosque_altura.json`. GEDI ya no toma datos nuevos con regularidad; no necesita tarea automática.
- Resultado (4 nov 2026): Río Plátano, 36,8 % de los disparos con bosque de 30 m o más dentro de la Biosfera contra 29,5 % fuera (en el mismo recuadro, que incluye Patuca y Tawahka). Celaque, 50,3 % dentro del parque contra 11,8 % fuera.
- Límites: el láser mide en franjas con huecos, no un mapa continuo. En laderas empinadas (Celaque) el pulso se ensancha y la altura puede salir varios metros más alta.

## 14. Estrés de la vegetación en el Corredor Seco (ECOSTRESS ESI, NASA)

Herramienta «Estrés de la vegetación (Corredor Seco)»: diferencia del índice de estrés evaporativo (ESI = evapotranspiración real / potencial) de los últimos 60 días frente a la misma época de 2019–2025, a ~500 m, y los municipios con más estrés que lo normal.

- `python exportar_corredor_seco.py` (cuenta de Earthdata): lee unas 1000 pasadas de ECO_L4T_ESI v002 (de día, 08–17 h) sin bajarlas enteras, saca la mediana por época y escribe `data/corredor_seco.{png,json}`. Tarda 20–30 minutos. Correrlo una vez al mes en temporada.
- Resultado (4 nov 2026, ventana 5 sep–4 nov): 69 % de la zona vista con más estrés que lo normal; los peores, Orópoli, Distrito Central, Maraita y San Sebastián (ESI ≈ 0,4–0,5 frente a ≈ 0,8 normal). Verificado contra la realidad: Cenaos reportó déficits de lluvia de ~50 % en el Corredor Seco y canícula hasta mediados de septiembre de 2026. Comprobé que no es un artefacto: la mediana regional por pasada no cambia con el procesamiento (builds 0712 y 0713).
- Límites: en lluvias hay pocas pasadas despejadas por punto (unas 3 en Tegucigalpa), y las despejadas tienden a ser días secos: es una señal regional, no de cada parcela. Mezcla bosque, potrero y cultivo. No es un pronóstico de cosecha.

## 15. Color del Golfo de Fonseca (Sentinel-2)

Herramienta «Color del Golfo de Fonseca»: sedimento (NDTI, Lacaux et al. 2007) y algas (NDCI, Mishra y Mishra 2012) en la época seca y en la de lluvias, a 20 m.

- Por qué no PACE (como decía el documento de ideas): PACE OCI tiene píxel de 1 km y datos desde 2024; el golfo mide 40 × 70 km y sus esteros, cientos de metros. Sentinel-2 (20 m, desde 2017) los ve.
- `python exportar_fonseca.py --project maps-513613`: compuesto mediano sin nubes (Cloud Score+ ≥ 0,65), solo agua (JRC ≥ 50 % y NDWI > 0); la escala de color va del percentil 2 al 98 de las dos épocas juntas. Escribe `data/fonseca.json` y 4 PNG con paleta (~300 KB cada uno).
- Resultado (2026): mucho sedimento en el 25,9 % del golfo en lluvias (agosto–octubre) frente al 10,6 % en la seca (enero–abril). Las algas casi no cambian (~3 %).
- Límites: índices relativos, no concentraciones (mg/L): no dicen si el agua es apta; eso lo mide un laboratorio.

## 16. Índice anual de oscuridad

Dentro de «La noche año por año»: los 569 municipios ordenados del más oscuro al más iluminado por luz media del último año completo, con descarga en CSV (luz de cada año desde 2014). Sale de `data/noche_anual.json`; no necesita script propio. Para darle DOI (Zenodo) hay que subirlo con una cuenta propia. geoBoundaries trae en El Salvador 10 polígonos sin nombre («Null», cuerpos de agua): se excluyen.

## 17. Nivel de ríos con SWOT

La herramienta «Nivel de lagos y ríos (SWOT)» suma tramos de río: el Ulúa junto a El Progreso (tramo de 128 m de ancho) y el Lempa cerca de su desembocadura (243 m), con unas 55 pasadas buenas cada uno desde 2023.

- `python exportar_swot_rios.py`: busca el tramo (reach_id de SWORD) en un archivo RiverSP Reach (~8 MB, cuenta Earthdata, una sola vez; los códigos quedan en `data/swot_rios_ids.json`) y pide la serie a Hydrocron. `--series` solo actualiza las series, sin cuenta: se puede sumar a la tarea semanal de SWOT.
- El Chamelecón y el Choluteca **no** se pueden medir: no tienen tramos de 60 m o más en SWORD cerca de las ciudades.
- SWOT pasa cada ~21 días: sirve para ver la temporada, no para avisar de crecidas.

## 18. Fallas activas y volcanes

Herramienta «Fallas y volcanes»: 33 volcanes del Holoceno (Smithsonian GVP; triángulo rojo si hizo erupción desde 1900) y 74 fallas activas (GEM Global Active Faults / CCAF-DB, CC BY-SA 4.0), coloreadas por tipo de movimiento.

- `python exportar_fallas_volcanes.py` (sin cuenta) escribe `data/fallas_volcanes.json` (64 KB). De los volcanes se guardan solo datos básicos y el enlace a la ficha del Smithsonian, no sus textos. El archivo de fallas derivado queda bajo CC BY-SA 4.0.
- Escala regional: la traza de una falla puede diferir cientos de metros. No es un mapa oficial de amenaza.

## 19. Recorrido guiado, sin internet y medir

- **Recorrido guiado** (botón en la barra del mapa): 9 pasos para presentar (noche, bosque perdido, bosque alto, casas inundables, Corredor Seco, calor, Golfo de Fonseca, arrecife, fallas y volcanes). Cada paso enciende una herramienta y apaga la anterior; Esc termina. Las frases de cada paso citan cifras de noviembre de 2026 (Celaque ×4, golfo ×2, lluvia a la mitad): si se recalculan los datos, revisar `RECORRIDO` en `herramientas.js`.
- **Sin internet** (`sw.js`, service worker): guarda páginas, estilos, Leaflet y datos principales; con conexión siempre pide lo más nuevo. El botón «Guardar para usar sin internet» baja además las capas pesadas (~1,5 MB). No guarda el mapa base de Esri (sus condiciones no lo permiten): sin señal se ven los datos sin fondo. Al cambiar la lista de archivos, subir `VERSION` en `sw.js`.
- **Medir distancia y área**: toques en el mapa; distancia en línea recta y área esférica con 3 puntos o más.

## 20. Reporte de apagones después de un desastre

Herramienta «Reporte de apagones»: tras un huracán, sismo o inundación, qué municipios de Honduras y El Salvador tienen menos luz de noche que lo normal, medido por la NASA (Black Marble VNP46A2). Es el método de Eta e Iota para cualquier fecha.

- Cuando ocurra algo (Black Marble llega a Earth Engine con **~3 días de retraso**, así que el reporte sale a las ~72 h, no a las 48):
  ```
  python reporte_apagon.py --project maps-513613 --fecha AAAA-MM-DD --nombre "Nombre del evento"
  ```
  luego `git add data/reporte_apagon.json`, commit y push; Cloudflare lo publica solo.
- Compara las noches despejadas desde el impacto con la mediana de los 30 días anteriores, solo en zonas iluminadas el año anterior. Rojo: la mediana de después cae bajo el percentil 10 de antes (bajó varias noches). Ámbar: solo la primera noche despejada (puede ser una nube no detectada; revisar).
- Validado con Eta (el ejemplo publicado hoy): La Lima da 40 % en su primera noche despejada (el análisis original daba 37 %) y luego se recupera.
- Existe una versión casi en tiempo real (VNP46A1_NRT, 1–2 días), pero sin la corrección de ángulo y luna que hace comparables las noches; no se usa.
- Para correrlo desde GitHub Actions haría falta una cuenta de servicio de Earth Engine guardada como secreto; hoy se corre desde la Mac.

## 21. Antes y después (Sentinel-2 cloudless)

Herramienta «Antes y después (satélite)»: cortina entre dos mosaicos anuales sin nubes de Sentinel-2 (EOX), de 2016 y de 2018 a 2025, a 10 m. Sirve para ver colonias nuevas, cultivos, ríos y bosque que cambiaron. Sin script: las imágenes vienen del servicio de EOX.

- Licencias: 2016, CC BY 4.0; 2018–2025, **CC BY-NC-SA 4.0 (solo uso no comercial)**. Si el sitio llegara a cobrarse, hay que quitar esos años o pagar la licencia comercial de EOX.

## 22. Preguntas al mapa

Herramienta «Preguntas al mapa»: 4 preguntas que cruzan capas, calculadas en el navegador con los archivos del sitio (sin servidor ni base de datos), con tabla, puntos en el mapa y descarga en CSV: escuelas y salud con agua cerca seguido, en las zonas más calientes, municipios con más estrés y más gente en el Corredor Seco, y techos en zonas inundables con sus escuelas. No usa DuckDB-WASM (lo proponía el documento de ideas): pesaría varios MB en el celular para datos que caben en unos pocos JSON. Para sumar una pregunta, agregar un objeto a `PREGUNTAS` en `herramientas.js`.

## 23. La plataforma como visor (noviembre de 2026)

La plataforma es un mapa a pantalla completa al estilo Google Earth (DESIGN.md, anexo 2): riel de íconos a la izquierda (Capas, Recorrido, Agua, Bosque, Noche, Tierra, Más), un cajón con las herramientas del grupo y una hoja con el resultado, ambos sobre el mapa. En el celular el riel es una barra inferior y el cajón y la hoja suben desde abajo. Encender una herramienta de datos apaga la anterior. Todo se arma en `herramientas.js` (`GRUPOS`, `RIEL`); para sumar una herramienta, agregarla a su grupo en `GRUPOS` y, si es de datos, a `EXCLUSIVAS`.

## 24. Emergencias: personas con lluvia fuerte y ayuda más cercana (piloto para COPECO)

- **Personas con lluvia fuerte**: suma la lluvia pronosticada (Open-Meteo, `data/lluvia_municipios.json`, se actualiza cada 6 h) y cuenta la población 2025 de WorldPop de los municipios que pasan un umbral que elige quien mira (25–300 mm). Agrupa por departamento con `data/departamentos.json` (`python exportar_departamentos.py --project maps-513613`, geoBoundaries 6.0 ADM1). Tabla por municipio en CSV. Son órdenes de magnitud, no afectados: un punto por municipio y población modelada.
- **Ayuda más cercana**: al tocar el mapa, los 3 hospitales y las 3 clínicas más cercanos (OpenStreetMap) y, si existen, los 3 albergues más cercanos. Distancia en línea recta.
- **Albergues de COPECO**: COPECO llena `plantilla_albergues.csv` (no se publica) y se convierte con `python importar_albergues.py hoja.csv --fecha AAAA-MM-DD`. El script rechaza la hoja entera si una fila tiene coordenadas fuera de HN/SV o datos mal escritos. Solo teléfonos institucionales. Mientras no haya lista, `data/albergues.json` va vacío.

## 25. Nombres de municipios

geoBoundaries trae los nombres sin tildes y con erratas («Roatan», «Ahuachpan», «San Francsico Chinameca»). `nombres_municipios.py` guarda las correcciones, cotejadas con los anexos de municipios de Wikipedia en español, y las aplican `exportar_municipios.py`, `reporte_apagon.py` y `exportar_casas_inundables.py`. `exportar_cielo.py` y `exportar_corredor_seco.py` toman los nombres de `municipios.geojson`, ya corregidos. Para corregir los datos ya exportados sin volver a Earth Engine: `python nombres_municipios.py`. Los buscadores ignoran tildes, así que «roatan» sigue encontrando Roatán.

## 26. Mapa vivo: íconos animados y focos de calor punto por punto

- **Focos de calor**: `python actualizar_datos.py focos` copia a `data/focos.json` los archivos regionales de NASA FIRMS (VIIRS de NOAA-20, NOAA-21 y Suomi NPP, últimas 48 h, sin clave), recortados a HN/SV y sus vecinos. La tarea «Actualizar datos» lo corre cada 3 h. Cada foco es una llama que titila y crece con la potencia (FRP); al alejar se agrupan en círculos con número (Leaflet.markercluster 1.5.3, se baja solo al encender la capa) y solo late el grupo con un fuego de 20 MW o más. Si la copia tiene más de 12 h, la capa vuelve a la imagen de GIBS.
- **Ríos**: una ola que corre más rápido cuanto más agua lleva el río respecto de su promedio de 14 días. **Calor**: termómetro cuyo mercurio sube hasta el valor. **Lluvia**: gota que se balancea. **UV**: sol con rayos que giran.
- **Motion graphics (`vivo.js`)**: un solo `<canvas>` para todas las partículas; las estelas salen de borrar solo un poco cada cuadro. Se apaga durante el zoom y vuelve con un fundido.
  - **Agua que corre**: `data/cauces.json` (`python exportar_cauces.py --project maps-513613`, WWF HydroSHEDS Free Flowing Rivers, ríos con 15 m³/s o más de caudal medio, 1 566 tramos, todos comprobados en sentido río abajo). Las partículas pasan de un tramo al de abajo hasta el mar. El río cuyo punto GloFAS lleva hoy más que su promedio corre más rápido y más claro; los demás, a ritmo normal.
  - **Chispas**: cada foco suelta brasas que suben, más donde el fuego es más potente; menos al alejar.
  - **«Ver cómo avanzó el fuego (48 h)»**: repasa las 48 h en 12 s; cada foco se enciende a su hora y una estela une focos a ≤ 4 km detectados uno tras otro (≤ 24 h). Muestra hacia dónde se movió la detección, no el recorrido exacto.
  - **Viento**: capa «Viento» (Riesgos). `python actualizar_viento.py` copia a `data/viento.json` el viento a 10 m de Open-Meteo en una cuadrícula de 0,5° (273 puntos, unas 2200 consultas al día); la tarea «Actualizar datos» lo corre cada 3 h junto con los focos. Las partículas leen una rejilla de pantalla calculada una vez por vista. Con «reducir movimiento», flechas quietas.
  - **Lluvia que cae**: con «Lluvia, calor y UV» en lluvia, gotas en diagonal sobre cada municipio con 5 mm o más pronosticados para hoy (`data/lluvia_municipios.json`).
  - **Resplandor**: halos que respiran sobre las celdas de pantalla con más fuego.
  - **Entrada de cine**: en una visita sin `#v=` en la dirección, la cámara baja desde el espacio (zoom 3) hasta la vista inicial en 3,2 s mientras la frontera se traza. Se salta con cualquier toque, rueda o tecla, y a los 5 s llega igual si el navegador frena la animación.
  - **Calidad adaptable**: si dibujar un cuadro tarda más de 8 ms en promedio, baja la cantidad de partículas (hasta 30 %). En una Mac, con todo encendido: 1,5 ms de mediana por cuadro.
- **Zoom**: el dibujo vectorial cubre una pantalla extra por lado (`L.svg({padding:1})`), así al alejar no se ven los bordes de la máscara oscura; las animaciones se pausan durante el zoom y se apagan con «reducir movimiento».

## 27. Oleaje animado y recorrido «En vivo ahora» (7 nov 2026)

**Oleaje.** `actualizar_olas.py` guarda en `data/olas.json` la altura, la dirección y el periodo de las olas de Open-Meteo Marine (CC BY 4.0) en la misma cuadrícula de 0,5° que el viento; en tierra quedan en null. Lo corre la tarea «Actualizar datos» cada 6 h (con los TLE), unas 1100 consultas al día: con lluvia (2300) y viento (2200) suman ~5600 de las 10 000 gratuitas. La capa «Oleaje» (grupo Riesgos) dibuja frentes de ola que avanzan hacia donde van las olas: más largos y claros con olas más altas, más rápidos con periodo largo. Cerca de la costa y dentro del Golfo de Fonseca el modelo es menos preciso; no sirve para navegar. Con «reducir movimiento», flechas quietas.

**Recorrido.** El botón «Guía» ahora ofrece dos recorridos: «Lo que ve el satélite» (los 10 pasos de siempre) y «En vivo ahora» (6 escenas: apagón de Eta 2020 como ejemplo, focos de 48 h con su repaso, ríos, lluvia, viento y oleaje). «En vivo ahora» avanza solo cada 16 s y vuelve a empezar al final, para proyectarlo; «Pausar», «Anterior» y «Siguiente» siguen a mano. Solo apaga las capas que encendió él.

**Arreglos.** El filtro que oculta números encimados tenía una línea anulada por un comentario y fallaba al mover el mapa (podía frenar las animaciones). Los ríos ahora sí bajan partículas cuando la calidad adaptable baja. El enlace de la vista se actualiza al cambiar capas desde el recorrido o desde un enlace pegado. El modo sin conexión guarda también viento, oleaje, NHC y TLE.

## 28. Nubes en vivo, sismos que laten, riesgos de hoy y el apagón de Eta (7 nov 2026)

**Nubes en vivo.** Capa «Nubes en vivo (satélite)» (Riesgos): imágenes GeoColor del GOES-Este cada 20 min, unas 3 h en bucle, desde NASA GIBS (`GOES-East_ABI_GeoColor`, sin clave). GIBS publica cada imagen con ~1 h de retraso y a veces falta alguna: la página pregunta cuál es la última (cabecera `layer-time-actual`) y comprueba cada cuadro antes de pedirlo. Pesa: unos 9 cuadros de mosaicos de ~140 KB, del orden de 3–5 MB en celular y 8–11 MB en pantalla grande. Con «reducir movimiento» o ahorro de datos baja solo la última y el bucle se pide con un botón.

**Sismos que laten.** En la capa de sismos, los de la última semana sueltan ondas (vivo.js): más grandes con más magnitud, más vivas y seguidas en las últimas 24 h.

**Riesgos de hoy.** Botón en «Riesgo»: una fila por fuente (focos 48 h, lluvia de hoy por municipio con la gente que vive donde pasa de 50 mm, viento, oleaje, sismos de 7 días del USGS y ciclones a menos de 1500 km). Cada fila falla sola y al tocarla enciende su capa y va al valor más alto. Los niveles en color son referencias del sitio, no umbrales de alerta.

**Antes y después de Eta.** En «Antes y después», «Comparar: Luz de noche» pone en la cortina la luz diaria de NASA Black Marble (VNP46A2, vía GIBS) antes (20 oct a 1 nov de 2020) y después (6 a 18 nov). Con contraste alto para apagar el grano de nubes. Es una vista; las cifras por municipio siguen en «Apagones tras un desastre».

El recorrido «En vivo ahora» suma dos escenas al inicio (riesgos de hoy y nubes) y una al final (sismos): 9 escenas.

## 29. Lluvia medida por satélite, rayos y reporte del día (7 nov 2026)

**Lluvia medida.** Capa «Lluvia medida por satélite» (Riesgos): NASA GPM IMERG de 30 min (`IMERG_Precipitation_Rate_30min` en GIBS), 12 cuadros = 6 h en bucle, encima de las nubes. Llega con unas 5–6 h de retraso: es lo que ya llovió. Subestima aguaceros cortos y lluvia en montaña. El bucle de nubes y el de lluvia comparten `bucleGIBS()` en plataforma.html.

**Rayos.** Capa «Dónde caen más rayos (1998–2013)»: climatología del sensor LIS (NASA, satélite TRMM), destellos por km² al año. Es histórica: no hay una fuente gratuita y abierta de rayos en vivo para esta región (GOES GLM no está en GIBS; Blitzortung no permite este uso).

**Reporte del día.** En «Riesgos de hoy», el botón «Abrir el reporte del día» arma una página blanca para imprimir o guardar en PDF: mapa esquemático con un número por tema (sin mosaicos, imprime nítido), la tabla con valores, detalle y fuente de cada fila, los niveles de referencia y el aviso de que no es una alerta oficial. Si el navegador bloquea la ventana, se descarga como archivo .html.

El recorrido «En vivo ahora» suma la escena de la lluvia medida: 10 escenas.

## 30. Inundaciones, deslizamientos, alertas GDACS y modo proyector (7 nov 2026)

**Inundaciones vistas por satélite.** Capa con el producto de inundación casi en tiempo real de NASA LANCE MODIS (`MODIS_Combined_Flood_3-Day` en GIBS, ~250 m, 3 días). Las nubes tapan el agua y las sombras pueden dar falsos positivos.

**Deslizamientos.** Capa «Amenaza de deslizamientos» (SEDAC, modelo de 2000, ~5 km) y herramienta «Deslizamientos con lluvia de hoy» (Riesgo): lee el color de las imágenes de GIBS en hasta 36 puntos por municipio (color más parecido de la paleta), y cruza la clase más alta con la lluvia de hoy de `data/lluvia_municipios.json`. Umbral de lluvia ajustable (25–150 mm); muestra municipios con amenaza media a alta o mayor y la gente que vive en ellos. Prioriza; no predice.

**Alertas GDACS.** `python3 actualizar_datos.py gdacs` guarda en `data/gdacs.json` los eventos de GDACS en curso que tocan la región, más los que nombran a Honduras o El Salvador y terminaron hace menos de 30 días (sequías). Corre cada hora con el NHC. Se copia porque la protección antibots de GDACS corta algunas lecturas desde el navegador; si la copia falta o tiene más de 12 h, la página prueba la API directa. Aparece como capa y como fila de «Riesgos de hoy» y del reporte.

**Modo proyector con QR.** En «Más»: pantalla completa sin la barra del sitio y un QR (qrcode-generator 1.4.4, MIT, cdnjs con SRI) con el enlace de la vista; se rehace al mover el mapa o cambiar capas. Esc o el mismo botón para salir.

El recorrido «En vivo ahora» suma inundaciones y deslizamientos: 12 escenas.

## 31. Gas de volcanes y comparar dos días (7 nov 2026)

**Gas de volcanes.** Capa «Gas de volcanes (SO₂)» (Ambiente): dióxido de azufre en la troposfera baja medido por OMPS en NOAA-20 (`OMPS_NOAA20_SO2_Lower_Troposphere` en GIBS), una pasada al día, celdas de ~50 km. Un día sin color no prueba que el volcán no emita. La vigilancia oficial es la del MARN y COPECO.

**Comparar dos días.** «Antes y después» ahora compara también, con fechas libres: la foto del satélite (VIIRS NOAA-20 color real, desde 2018), la lluvia medida del día (IMERG diario, desde 2000; vienen puestos Eta, 4 nov 2020, e Iota, 17 nov 2020) y el gas de volcanes (desde oct 2024). Fechas en UTC, como las publica la NASA.

## 32. Mi municipio completo, volcanes, historial diario, velocidad y SEO (7 nov 2026)

**Mi municipio.** La ficha suma «Hoy en el municipio»: focos de calor de 48 h (dentro o el más cercano), sismos de 7 días a menos de 100 km (USGS), alertas GDACS del país o a menos de 300 km, amenaza de deslizamientos y agua de inundación de 3 días (leídas del color de las imágenes de GIBS dentro del polígono, un punto por píxel), y aire y calor de hoy (Open-Meteo). Cada fila falla sola. La lectura de imágenes vive en `muestras.js`, compartida con la herramienta de laderas.

**Volcanes.** `python3 actualizar_datos.py volcanes` copia a `data/volcanes_semana.json` los volcanes de Centroamérica del reporte semanal del Smithsonian y el USGS (RSS en ISO-8859-1, sin CORS); corre cada 6 h. Capa «Volcanes activos esta semana»: los del reporte en naranja con su texto (en inglés) y los de Honduras y El Salvador en gris. Avisa si el reporte tiene más de 10 días (al 7 nov, el último era del 15 oct).

**Historial diario.** `python3 actualizar_datos.py historial` agrega una fila por día a `data/historial.json` (focos, lluvia máxima pronosticada, personas con 50 mm o más, viento, ola, sismos, alertas GDACS naranja o roja, ciclones cerca) con las copias de data/ y el USGS; corre a las 18:33 UTC. Del 3 al 6 nov se rehicieron con las copias de esos días en el historial de git (lo que no existía quedó en null). La plataforma lo muestra en la tarjeta «Riesgos día a día».

**Velocidad y SEO.** El build escribe `robots.txt` (con el sitemap) y `_headers` (nosniff, Referrer-Policy, Permissions-Policy; imágenes 7 días y datos fijos 1 día en caché). Todas las páginas tienen Open Graph completo y `twitter:card`; la portada, JSON-LD de WebSite.

## 33. Catálogo de 17 mapas de la NASA, app instalable, mi municipio y CSV (7 nov 2026)

**Catálogo.** `CATALOGO` en plataforma.html suma 17 capas de GIBS en tres grupos nuevos y en «Mar»: clorofila (VIIRS NOAA-20), calor del suelo de día y de noche (MODIS Terra), humo y polvo (AOD Deep Blue), polvo del Sahara en vivo (GOES-Este), NO₂ (TROPOMI), tormentas altas (temperatura de nubes), humedad del aire (AIRS); frecuencia histórica de ciclones, inundaciones y volcanes y riesgo para la vida por ciclones e inundaciones (SEDAC NDH); zonas construidas (Landsat 2010, 30 m), costa baja de menos de 10 m (LECZ), expansión urbana a 2030 y cultivos 2000. Las diarias muestran el día anterior (el de hoy aún está incompleto). Se descartaron las que GIBS ya no actualiza (salinidad SMAP, viento CYGNSS, MOPITT, OMPS NOAA-20 AI, AMSR2) y las represas GRanD (vienen como teselas vectoriales). El menú tiene un buscador de capas.

**App instalable.** `manifest.webmanifest` (empieza en la plataforma, atajos a Mi municipio), íconos PNG en img/ dibujados con Python puro, botón «Instalar en el celular» en «Más» (Android: aviso del navegador; iPhone: instrucciones). municipios.html también registra el service worker.

**Mi municipio guardado.** Botón «Guardar como mi municipio» (solo en este navegador): al volver, abre su ficha y muestra avisos con los niveles de referencia del sitio (lluvia de 50 mm hoy, focos dentro, alerta GDACS naranja o roja del país, sismo de magnitud 4,5 o más a menos de 100 km en 24 h). Se revisa cada 30 min con la página abierta; con permiso, como notificación del navegador. Sin servidor no puede avisar con la página cerrada.

**CSV.** Historial diario, «Riesgos de hoy» y la ficha del municipio se descargan en CSV con BOM (Excel lee las tildes) y una línea «#» con fuente y aviso.

## 34. Lluvia de 48 horas, huracanes históricos, ranking de municipios y portada en inglés (7 nov 2026)

**Lluvia de las próximas 48 horas.** `actualizar_lluvia_horaria.py` copia cada 3 h (con focos y viento) la lluvia por hora de Open-Meteo en la cuadrícula de 0,5° del viento: `data/lluvia_horas.json`, 273 puntos × 48 h, ~53 KB. Unas 2200 consultas al día: el total de Open-Meteo sube a ~7800 de las 10 000 gratuitas. La capa pinta cada hora en un canvas (interpolación bilineal, colores en escalones), con barra de tiempo, «Animar» y «Total de 48 h». El estado nombra la ciudad más cercana a la hora más lluviosa sobre tierra.

**Huracanes históricos.** `exportar_huracanes.py` (a mano, una vez al año) baja IBTrACS v04r01 del Atlántico Norte y el Pacífico este (~105 MB) y guarda en `data/huracanes.json` (234 KB) los 201 ciclones que entraron al recuadro de Honduras y El Salvador desde 1852, cada 6 h, con viento y categoría de EE. UU. La capa colorea cada tramo por categoría y tiene un filtro por época, «solo huracanes en la región» y tormentas destacadas (Mitch, Fifi, Eta, Iota, Félix, Julia).

**Ranking de municipios.** En municipios.html, «Todos los municipios hoy»: lluvia de hoy y de 3 días, laderas (clase más alta, rejilla de 6×6), focos de 48 h dentro y población; filtro por país, departamento y nombre; orden por columna; CSV.

**Inglés.** `en.html` es la portada traducida, con `hreflang` en las dos portadas y enlace «English»/«Español». Las demás páginas siguen en español (la portada lo dice). Traducir la plataforma completa (~320 KB de texto en HTML y JS) queda para una ronda propia.

## 35. Plataforma en inglés (7 nov 2026)

`plataforma-en` se genera en el build a partir del mismo código, sin copias que mantener a mano:
- `i18n/textos.mjs` encuentra los textos con acorn (cadenas y plantillas JS) y en el HTML (texto y atributos que se leen), y los reemplaza **por su posición**, nunca con buscar y reemplazar, así que no toca nombres de variables ni claves de datos. Las plantillas se traducen como patrón (`Izquierda: {0}. Derecha: {1}`) y la traducción puede mover los `{n}`.
- `i18n/en.json` es el diccionario (1143 textos; los traducidos igual son nombres propios o código).
- `build.mjs` escribe `plataforma-en.html`, `herramientas.en.js` y `muestras.en.js`, cambia `lang`, canónica, `og:url` y el enlace de idioma, y avisa cuántos textos del código **no están en el diccionario**. Un texto nuevo sale en español hasta que se agregue a `en.json`.
- Cuidado: una cadena que el código compara (`k === "seca"`) no se puede traducir ahí; separar la etiqueta visible de la clave, como se hizo con «Época seca».

Las demás páginas (municipios, países, cielo, Eta e Iota) siguen en español; la portada en inglés lo dice.

## 36. Movimiento fluido, capas que fallaban y capas nuevas animadas (7 nov 2026)

**Auditoría.** Se encendió cada capa sola en el sitio publicado contando mosaicos cargados y fallidos: 46 de 47 sin errores. Corales fallaba porque el certificado de PacIOOS termina en la raíz emSign, que no todos los navegadores aceptan: ahora `actualizar_datos.py coral` copia cada 6 h las 3 franjas (PNG de <1 KB) y el dato de Roatán a `data/`. Las diarias «casi vacías» (clorofila, calor del suelo, humo, NO₂) tienen huecos de nubes y franjas sin pasada: ahora se apilan los últimos 3 días, el más reciente encima. Deslizamientos, calor de noche e inundación tardan 4–8 s por los servidores de GIBS.

**Movimiento.** Todas las capas de imagen entran con un fundido; los bucles de nubes, lluvia medida y polvo funden un cuadro en el otro y arrancan con 4 cuadros listos (los demás se suman al llegar); la lluvia de 48 h alterna dos imágenes con fundido. En vivo.js: `flujo()` (viento y corrientes comparten partículas), `pulsos()` (sismos y alertas GDACS laten por nivel), `humo()` (los volcanes del reporte echan humo con resplandor en el cráter) y `rayos()` (destellos repartidos según la climatología LIS, leída de la imagen con `MUESTRAS.paletaGIBS`). Huracanes: al elegir uno, la trayectoria se dibuja con una espiral que la recorre (fecha y fuerza); por época, aparecen en orden de año. Las filas de «Riesgos de hoy» entran una tras otra. Todo respeta «reducir movimiento».

**Capas nuevas.** «Corrientes del mar» (Open-Meteo Marine, en el mismo pedido que el oleaje: sin consultas extra) y «Polvo del Sahara» ahora en bucle de 3 h.

## 37. Nitidez (7 nov 2026)

- **Zoom entero** (`zoomSnap: 1`) en las cinco páginas con mapa: con zoom fraccionario los mosaicos, el mapa base y los nombres se escalaban (p. ej. al 71 % en 7,5) y se veían suaves. Las vistas del recorrido se redondearon.
- **Pantallas de alta densidad:** el mapa base pide un nivel más (`detectRetina`); la capa de nombres no, o las letras quedarían a la mitad. Texto claro sobre oscuro con suavizado en escala de grises.
- **Mapas de datos al acercar:** pasado su detalle máximo, sus píxeles se muestran nítidos (`image-rendering: pixelated`, clase `.pixeles`); las fotos (GeoColor, color real, luces) y el mapa base siguen suavizados.
- **Nubes y polvo** a su nivel nativo 7 (~1 km), salvo con ahorro de datos.
- **Lluvia de 48 h:** se pinta en un lienzo del tamaño de la pantalla (`LienzoLluvia`) en vez de estirar una imagen de 280 px: a 1× mientras anima o se arrastra la barra (30–50 ms por hora), y a la densidad del dispositivo un momento después de detenerse.

## Verificar antes de presentar

- Las capas de NASA GIBS (`VIIRS_Black_Marble`, `VIIRS_CityLights_2012`, `VIIRS_SNPP_DayNightBand_ENCC`) y los IDs de Earth Engine pueden cambiar. Si una imagen no aparece, revisa el nombre de la capa en https://nasa-gibs.github.io/gibs-api-docs/
- Las coordenadas de ciudades y sitios son aproximadas. Las áreas protegidas se dibujan como puntos aproximados hasta que cargues los datos; luego aparecen sus polígonos oficiales.

## Plataforma en vivo: qué funciona y qué no

Verificado el 2026-11-02 contra cada servicio:

| Capa | Estado | Nota |
|---|---|---|
| Incendios (FIRMS vía GIBS) | Funciona | En EPSG:3857 GIBS los publica como mosaicos vectoriales; la página los pide por WMS, que los devuelve como imagen. |
| Sismos (USGS) | Funciona | Consulta FDSN con recuadro de la región, M2,5+, 30 días. |
| Lluvia, calor, UV / calidad del aire / caudal (Open-Meteo) | Funciona | Gratis solo para uso no comercial (10 000 consultas/día). Para COPECO, confirmar con Open-Meteo. |
| Huracanes (NHC) | **No funciona desde el navegador** | `CurrentStorms.json` no envía cabecera CORS. La tarea de GitHub Actions lo copia cada hora a `data/nhc_current.json` (sección 4); sin esa copia, la página lo explica al activar la capa. |
| Humedad del suelo, temperatura del mar, NDVI, Black Marble (GIBS) | Funciona | Usan la fecha `default` (último día disponible). |
| Hospitales y escuelas (Overpass) | Funciona, pero Overpass se satura | Solo con zoom 10+. Si existen `data/osm_health.json` / `data/osm_schools.json`, se usan esos archivos y no se consulta Overpass. Genéralos con `python exportar_osm.py` (o `python exportar_osm.py schools` para una sola capa). |
| Estación Espacial (CelesTrak + satellite.js 5.0.0) | Funciona | Usa `data/iss_tle.txt` (lo renueva GitHub Actions cada 6 h); si no existe, consulta CelesTrak y lo guarda 2 h en el navegador. |

Puntos de ríos: se eligió la celda de 5 km de GloFAS con más caudal cerca de cada río (las coordenadas "a ojo" caían fuera del cauce). Revisado el 3 de noviembre de 2026: Goascorán está bien (media de 75 m³/s en septiembre y octubre). El río Choluteca se quitó de la capa: GloFAS no lo representa a esta resolución, ninguna celda de su cuenca pasa de 12 m³/s; volver a incluirlo solo con datos de estaciones de COPECO o del SANAA.

Aviso: la capa "Una noche" de las páginas por país usa `VIIRS_SNPP_DayNightBand_ENCC`, que GIBS dejó de actualizar en julio de 2023. Ya corregido: ahora usa `VIIRS_NOAA20_DayNightBand` primero y SNPP como respaldo para fechas anteriores.

Mapa base: CARTO empezó a exigir clave en 2026 (sin ella, los mosaicos traen la marca "API KEY REQUIRED"). Las tres páginas usan ahora Esri Dark Gray, que no pide clave. Confirma los términos de Esri antes de un uso institucional; la alternativa es pedir la clave gratuita de CARTO.

## Créditos

Imagen: NASA GIBS / VIIRS Black Marble. Nombres y carreteras: Esri Dark Gray Canvas (Esri, HERE, Garmin, © OpenStreetMap). Plataforma: USGS, Open-Meteo (CC BY 4.0), GloFAS y CAMS (Copernicus), NASA FIRMS, SMAP, GHRSST, MODIS, CelesTrak, satellite.js (MIT), OpenStreetMap (ODbL). Cifras: NOAA VIIRS DNB vía Google Earth Engine. Áreas protegidas: WDPA (UNEP-WCMC). Contornos: Natural Earth.

## 5. Capas agregadas el 3 de noviembre de 2026

| Capa | Fuente | Qué es y qué no es |
|---|---|---|
| Estrés térmico en corales | NOAA Coral Reef Watch 5 km (BAA, máximo de 7 días) vía ERDDAP de PacIOOS | Estrés de calor en el agua; no confirma blanqueamiento en un arrecife concreto. Se dibuja en 3 franjas de 2° (error de posición < 0,3 km). |
| Sequía: amenaza histórica | SEDAC Natural Disaster Hotspots (1980–2000) vía GIBS | Dónde la sequía fue frecuente. **No** es el estado actual. |
| Manglares (año 2000) | Global Mangrove Forest Distribution 2000 vía GIBS | Extensión histórica; Global Mangrove Watch 2020 sigue en la hoja de ruta. |
| Densidad de población (2020) | GPW v4 (SEDAC) vía GIBS | Estimación a partir de censos; no es WorldPop ni el INE. |
| Satélites brillantes ahora | Grupo «visual» de CelesTrak | Posición calculada; resalta los que están iluminados con la región de noche. |

También: leyenda sobre el mapa para cada capa activa, buscador de los lugares del proyecto, y una sola capa de números a la vez (lluvia/calor/UV o calidad del aire) con las etiquetas que se pisan ocultas.

Probado y descartado por ahora (3 nov 2026): el servicio de mapas de Copernicus GDO respondió 400 a GetMap y GetCapabilities, y la API de Global Mangrove Watch no respondió. Quedan en la hoja de ruta.
