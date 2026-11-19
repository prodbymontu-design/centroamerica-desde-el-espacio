## Vista Ciudad

La Vista Ciudad (`ciudad.html`) muestra una ciudad colonia por colonia: límites de colonias y barrios, ríos y quebradas,
vías y puentes, servicios (salud, escuelas, bomberos, policía), pendiente del terreno, población estimada, focos de calor
cercanos y lluvia del municipio. Reemplaza al antiguo módulo Eta/Iota (`/valle-sula` redirige a `/ciudad`).

**Aviso que se muestra siempre:** «Herramienta de apoyo, no es una alerta oficial. Siga las indicaciones de COPECO.»

### Fuentes y licencias

| Capa | Fuente | Licencia / términos | Actualización |
|---|---|---|---|
| Colonias, ríos, vías, puentes, servicios | OpenStreetMap vía Overpass API | ODbL 1.0: atribución «© colaboradores de OpenStreetMap»; los archivos derivados `data/ciudad-*` quedan bajo ODbL | Semanal o a pedido |
| Pendiente (susceptibilidad **indicativa**) | Copernicus DEM GLO-30 (AWS Open Data) | Uso libre con atribución (© DLR e.V., © Airbus Defence and Space, UE y ESA) | A pedido (el relieve no cambia) |
| Población estimada | WorldPop, 100 m | CC BY 4.0 (WorldPop, Universidad de Southampton) | Anual o a pedido |
| Focos de calor | NASA FIRMS (flujo existente) | Datos abiertos de la NASA | Cada 3 h |
| Lluvia por municipio | Open-Meteo (flujo existente) | CC BY 4.0; API gratuita solo para uso no comercial (este sitio es sin fines de lucro) | Flujo existente |
| Agua vista por satélite (solo San Pedro Sula) | NASA OPERA DSWx-S1, 2024–2026 | Datos abiertos de la NASA; **no es zonificación oficial** | A pedido |

Cada capa muestra en la página su fuente y la fecha de su última actualización.

### Reglas de honestidad

- Nunca se inventan datos, zonas, números ni límites. Lo que falta se muestra como faltante.
- Las colonias que tienen nombre en OSM pero no límite se marcan «límite no dibujado en OpenStreetMap».
- Albergues: no hay lista oficial; se muestra «sin datos oficiales».
- Zonas inundables: solo datos oficiales o publicados; si no hay, «No hay datos oficiales de inundación para esta ciudad todavía».
- La pendiente se rotula «susceptibilidad indicativa», nunca «zona de riesgo oficial». Se calcula de un modelo de
  superficie (incluye edificios y árboles) promediado a unos 90 m para reducir pendientes falsas.
- La población es una estimación por modelo (no un conteo), redondeada a la centena.
- Cortes de agua (cuando existan reportes): solo agregados por colonia, nunca casas, direcciones ni personas.

### Cómo agregar una ciudad

1. Agrega una entrada a `ciudades.json` (copia una existente): `id`, `nombre`, `municipio` (como aparece en
   `data/municipios.geojson`), `pais`, `recuadro` `[sur, oeste, norte, este]`, `centro` `[lat, lon]` y `zoom`.
2. Corre, en este orden:
   ```
   python3 exportar_ciudades.py <id>      # OpenStreetMap (con --cache reutiliza lo ya bajado)
   python3 exportar_pendiente.py <id>     # Copernicus DEM   (requiere: pip install rasterio numpy pillow)
   python3 exportar_poblacion.py <id>     # WorldPop
   node build.mjs
   ```
3. Abre `ciudad.html#<id>` y revisa los conteos del resumen.

Overpass falla con frecuencia: `exportar_ciudades.py` reintenta hasta 6 veces alternando servidores y guarda cada
descarga en `.cache_ciudades/` (no se publica). Si se corta, repítelo con `--cache`.

### Archivos

`data/ciudades.json` (índice con fuentes y fechas) y, por ciudad, `data/ciudad-<id>-{colonias,sin-limite,rios,vias,servicios}.geojson`,
`-pendiente.{png,json}`, `-poblacion.{png,json}` y `-resumen.json`.
