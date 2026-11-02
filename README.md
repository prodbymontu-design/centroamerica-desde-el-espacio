# Centroamérica de noche

Mapas de contaminación lumínica de Honduras y El Salvador con imagen nocturna real de la NASA y cifras del sensor VIIRS.

## Contenido

- `index.html`: portada con enlaces a los dos mapas.
- `honduras.html` y `el_salvador.html`: los mapas.
- `plataforma.html`: riesgos, mar, ambiente, infraestructura y cielo con datos en vivo (sin claves). Incluye tabla de fuentes con estado, licencia y límites, y la hoja de ruta.
- `data/`: aquí van los JSON con datos reales. Los mapas los cargan solos.
- `exportar_viirs.py`: genera esos JSON con Google Earth Engine.
- `actualizar_datos.py` y `exportar_osm.py`: copian a `data/` los ciclones del NHC, la órbita de la Estación Espacial y los hospitales y escuelas de OSM.
- `.github/workflows/actualizar-datos.yml`: tarea de GitHub Actions que ejecuta esos dos scripts sola (ver sección 4).

## 1. Publicar en GitHub Pages (gratis)

1. Crea un repositorio público en GitHub, por ejemplo `centroamerica-de-noche`.
2. Sube todos los archivos de esta carpeta, respetando la carpeta `data/`.
3. En el repositorio: Settings → Pages → Source: “Deploy from a branch”, rama `main`, carpeta `/ (root)`.
4. En uno o dos minutos tendrás tu sitio en `https://TU-USUARIO.github.io/centroamerica-de-noche/`.

Si abres los archivos con doble clic desde tu computadora, el mapa funciona, pero no carga la carpeta `data/` automáticamente (el navegador lo bloquea). En ese caso usa el botón “Cargar datos reales (JSON)”.

## 2. Generar las cifras reales

```bash
pip install earthengine-api
earthengine authenticate
python exportar_viirs.py --project TU-PROYECTO-GEE --pais honduras
python exportar_viirs.py --project TU-PROYECTO-GEE --pais el_salvador
```

Los archivos quedan en `data/honduras_viirs.json` y `data/el_salvador_viirs.json`. Súbelos a GitHub y los mapas mostrarán las cifras, las tendencias por año y los polígonos oficiales de las áreas protegidas (WDPA).

## 3. Conectar tu mapa de estrellas

- En `index.html`, pega tu enlace en `const ASTRO_URL = "";`.
- En `honduras.html` y `el_salvador.html`, busca `"Ver mapa de estrellas","url":""` y pega el enlace entre las comillas vacías.

## 4. Copia automática de datos (GitHub Actions)

Al subir la carpeta `.github/` al repositorio, GitHub ejecuta sola la tarea "Actualizar datos". No usa claves.

| Qué | Cada cuánto | Archivo |
|---|---|---|
| Ciclones activos del NHC | Cada hora | `data/nhc_current.json` |
| Órbita de la Estación Espacial (CelesTrak) | Cada 6 horas | `data/iss_tle.txt` |
| Hospitales y escuelas (OpenStreetMap) | Los lunes | `data/osm_health.json`, `data/osm_schools.json` |

- Primera vez: pestaña **Actions** → "Actualizar datos" → **Run workflow** (opción `todo`). Así no esperas al primer horario.
- Si una fuente falla, la tarea conserva la copia anterior y marca el paso con un aviso. Nunca escribe datos con forma inesperada.
- Solo guarda cambios cuando algo cambió. La copia del NHC se renueva al menos cada 6 h aunque no haya ciclones; si la página encuentra una copia de más de 12 h, avisa que puede estar desactualizada en lugar de decir "sin ciclones".
- Después de guardar, la tarea pide a GitHub reconstruir Pages.

Si algo no funciona:

- Error 403 al guardar: Settings → Actions → General → Workflow permissions → "Read and write permissions".
- GitHub pausa las tareas programadas de un repositorio público tras 60 días sin actividad. Si la ves pausada, actívala de nuevo en la pestaña Actions.
- Los horarios de GitHub pueden retrasarse varios minutos en horas de mucha carga.

Para correrlo en tu Mac: `python3 actualizar_datos.py` (o `nhc` / `tle` para uno solo).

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

Puntos de ríos: se eligió la celda de 5 km de GloFAS con más caudal cerca de cada río (las coordenadas "a ojo" caían fuera del cauce). Choluteca y Goascorán dieron caudales bajos: verifícalos con COPECO antes de presentarlos.

Aviso: la capa "Una noche" de las páginas por país usa `VIIRS_SNPP_DayNightBand_ENCC`, que GIBS dejó de actualizar en julio de 2023. Ya corregido: ahora usa `VIIRS_NOAA20_DayNightBand` primero y SNPP como respaldo para fechas anteriores.

Mapa base: CARTO empezó a exigir clave en 2026 (sin ella, los mosaicos traen la marca "API KEY REQUIRED"). Las tres páginas usan ahora Esri Dark Gray, que no pide clave. Confirma los términos de Esri antes de un uso institucional; la alternativa es pedir la clave gratuita de CARTO.

## Créditos

Imagen: NASA GIBS / VIIRS Black Marble. Nombres y carreteras: Esri Dark Gray Canvas (Esri, HERE, Garmin, © OpenStreetMap). Plataforma: USGS, Open-Meteo (CC BY 4.0), GloFAS y CAMS (Copernicus), NASA FIRMS, SMAP, GHRSST, MODIS, CelesTrak, satellite.js (MIT), OpenStreetMap (ODbL). Cifras: NOAA VIIRS DNB vía Google Earth Engine. Áreas protegidas: WDPA (UNEP-WCMC). Contornos: Natural Earth.
