"""Lluvia acumulada medida por satélite: últimas 24 horas y últimos 7 días, Honduras y El Salvador.

Fuente: NOAA CPC CMORPH2 en tiempo casi real (microondas de más de 10 satélites de órbita baja
e infrarrojo de 5 geoestacionarios), rejilla de 0,25° (~27 km), un archivo cada 30 minutos,
publicado ~1 h después. Dominio público del Gobierno de EE. UU.; no pide cuenta ni clave.
  https://ftp.cpc.ncep.noaa.gov/precip/CMORPH2/CMORPH2NRT/

Escribe data/lluvia_acumulada.json. Guarda cada media hora ya recortada en .cache_cmorph2/
(GitHub Actions la conserva con actions/cache): una corrida normal solo baja las últimas
13 horas, porque NOAA rehace cada archivo hasta 12 h después con más pasadas de satélite.
"""
import datetime as dt
import io
import json
import pathlib
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import h5py
import numpy as np

BASE = "https://ftp.cpc.ncep.noaa.gov/precip/CMORPH2/CMORPH2NRT/DATA"
OESTE, SUR, ESTE, NORTE = -90.2, 12.9, -83.1, 17.5          # la misma caja que el resto del sitio
CACHE = pathlib.Path(".cache_cmorph2")
SALIDA = pathlib.Path("data/lluvia_acumulada.json")
MUNICIPIOS = pathlib.Path("data/municipios.geojson")
DEPARTAMENTOS = pathlib.Path("data/departamentos.geojson")
REHECHO_H = 13            # NOAA actualiza un archivo hasta 12 h después: lo más nuevo se vuelve a bajar
PASO = dt.timedelta(minutes=30)
VENTANAS = {"h24": 48, "d7": 336}   # medias horas


def url(t):
    return f"{BASE}/{t:%Y}/{t:%Y%m}/{t:%Y%m%d}/CMORPH2_0.25deg-30min_{t:%Y%m%d%H%M}.RT.nc"


def bajar(u, intentos=3):
    for i in range(intentos):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "centroamerica-desde-el-espacio"}), timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None          # todavía no publicado (o NOAA lo saltó)
            time.sleep(5 * (i + 1))
        except Exception:
            time.sleep(5 * (i + 1))
    return None


_rejilla = {}


def recortar(raw):
    """mm caídos en esa media hora, solo dentro de la caja; NaN donde el satélite no midió."""
    with h5py.File(io.BytesIO(raw), "r") as f:
        la = f["lat"][:]
        lo = f["lon"][:]
        lo = np.where(lo > 180, lo - 360, lo)
        i = np.where((la >= SUR) & (la <= NORTE))[0]
        j = np.where((lo >= OESTE) & (lo <= ESTE))[0]
        v = f["cmorph"][0, i[0]:i[-1] + 1, j[0]:j[-1] + 1].astype(np.float32)
        _rejilla.setdefault("lat", la[i].round(3).tolist())
        _rejilla.setdefault("lon", lo[j].round(3).tolist())
    falta = v < 0                       # missing_value = -999
    v = v * 0.01 * 0.5                  # escala 0,01 → mm/h; por 0,5 h → mm
    v[falta] = np.nan
    return v


def media_hora(t, ahora):
    """Devuelve (t, matriz o None)."""
    arch = CACHE / f"{t:%Y%m%d%H%M}.npy"
    reciente = ahora - t < dt.timedelta(hours=REHECHO_H)
    if arch.exists() and not reciente:
        return t, np.load(arch)
    raw = bajar(url(t))
    if raw is None:
        return t, (np.load(arch) if arch.exists() else None)
    try:
        v = recortar(raw)
    except Exception as e:
        print(f"  {t:%Y-%m-%d %H:%M}: archivo ilegible ({e})", file=sys.stderr)
        return t, (np.load(arch) if arch.exists() else None)
    np.save(arch, v)
    return t, v


def dentro(x, y, anillo):
    """Punto en polígono (rayo), vectorizado sobre x, y."""
    a = np.asarray(anillo)
    xs, ys = a[:, 0], a[:, 1]
    res = np.zeros(x.shape, bool)
    for k in range(len(a) - 1):
        x1, y1, x2, y2 = xs[k], ys[k], xs[k + 1], ys[k + 1]
        cruza = ((y1 > y) != (y2 > y)) & (x < (x2 - x1) * (y - y1) / ((y2 - y1) or 1e-12) + x1)
        res ^= cruza
    return res


def por_municipio(sumas, lat, lon):
    """Promedio de las celdas cuyo centro cae dentro del municipio; si ninguna (municipio más chico
    que una celda de ~27 km), la celda que contiene el centro de su recuadro. Lo dice en el JSON."""
    if not MUNICIPIOS.exists():
        return {}
    geo = json.loads(MUNICIPIOS.read_text())
    LO, LA = np.meshgrid(np.array(lon), np.array(lat))
    out = {}
    for f in geo.get("features", []):
        p = f.get("properties", {})
        if not p.get("n") or p.get("n") == "Null":
            continue
        g = f["geometry"]
        polis = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        xs = [c[0] for pol in polis for c in pol[0]]
        ys = [c[1] for pol in polis for c in pol[0]]
        sel = np.zeros(LO.shape, bool)
        caja = (LO >= min(xs)) & (LO <= max(xs)) & (LA >= min(ys)) & (LA <= max(ys))
        if caja.any():
            for pol in polis:
                sel[caja] |= dentro(LO[caja], LA[caja], pol[0])
        if not sel.any():
            cy, cx = (min(ys) + max(ys)) / 2, (min(xs) + max(xs)) / 2
            sel[int(np.abs(np.array(lat) - cy).argmin()), int(np.abs(np.array(lon) - cx).argmin())] = True
        fila = []
        for clave in VENTANAS:
            v = sumas[clave][sel]
            v = v[np.isfinite(v)]
            fila.append(round(float(v.mean()), 1) if v.size else None)
        out[str(f.get("id"))] = [p["n"], p.get("p"), *fila, int(sel.sum()),
                                 round((min(ys) + max(ys)) / 2, 3), round((min(xs) + max(xs)) / 2, 3)]
    return out


CELDAS_TIERRA = pathlib.Path("data/cultivos_celdas.json")


def por_departamento(sumas, lat, lon):
    """Lluvia de cada departamento SOLO sobre tierra. Los límites de departamento incluyen mar (Islas de la Bahía mide
    ~12.000 km² con su mar y ~240 en tierra), así que promediar las celdas de ~27 km cuyo centro cae dentro mezclaba
    lluvia sobre el océano. Se usa la rejilla de 1/12° de data/cultivos_celdas.json (asignada a cada departamento y con
    la fracción de tierra de ESA WorldCover): cada celdita toma la lluvia de la celda de CMORPH2 que la contiene y pesa
    por su área de tierra. Si falta ese archivo, se usa el método anterior por polígono.
    Campos: nombre, país, media 24 h, media 7 días, máximo 7 días (celda de ~27 km con tierra), celdas de ~27 km usadas."""
    if not CELDAS_TIERRA.exists():
        return _por_departamento_poligonos(sumas, lat, lon)
    lat, lon = np.asarray(lat, float), np.asarray(lon, float)
    paso = 1 / 12

    def indice(eje, v):
        k = np.clip(np.searchsorted(eje, v), 1, len(eje) - 1)
        return np.where(np.abs(eje[k - 1] - v) <= np.abs(eje[k] - v), k - 1, k)

    orden_lat = np.argsort(lat)
    out = {}
    for cod, d in json.loads(CELDAS_TIERRA.read_text())["departamentos"].items():
        c = np.array(d["celdas"], float)
        if not len(c):
            continue
        cl = 90 - (c[:, 0] + 0.5) * paso
        cx = -180 + (c[:, 1] + 0.5) * paso
        tierra = c[:, 4]
        ii = orden_lat[indice(lat[orden_lat], cl)]
        jj = indice(lon, cx)
        w = np.cos(np.radians(cl)) * tierra
        fila = [d["nombre"], d["pais"]]
        for clave in VENTANAS:
            v = sumas[clave][ii, jj]
            ok = np.isfinite(v) & (w > 0)
            fila.append(round(float((v[ok] * w[ok]).sum() / w[ok].sum()), 1) if ok.any() else None)
        v7 = sumas["d7"][ii, jj][(tierra >= 0.1)]
        fila.append(round(float(np.nanmax(v7)), 1) if v7.size and np.isfinite(v7).any() else None)
        fila.append(int(len({(a, b) for a, b, t in zip(ii.tolist(), jj.tolist(), tierra.tolist()) if t > 0})))
        out[cod] = fila
    return out


def _por_departamento_poligonos(sumas, lat, lon):
    """Lluvia de cada departamento con la rejilla misma (no promediando municipios, que pesaría igual un
    municipio chico que uno grande): media de las celdas cuyo centro cae dentro, ponderada por el área de la celda
    (coseno de la latitud), y la celda más lluviosa. Campos: nombre, país, media 24 h, media 7 días, máximo 7 días, celdas."""
    if not DEPARTAMENTOS.exists():
        return {}
    geo = json.loads(DEPARTAMENTOS.read_text())
    LO, LA = np.meshgrid(np.array(lon), np.array(lat))
    peso = np.cos(np.radians(LA))
    out = {}
    for f in geo.get("features", []):
        p = f.get("properties", {})
        g = f["geometry"]
        polis = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        xs = [c[0] for pol in polis for c in pol[0]]
        ys = [c[1] for pol in polis for c in pol[0]]
        sel = np.zeros(LO.shape, bool)
        caja = (LO >= min(xs)) & (LO <= max(xs)) & (LA >= min(ys)) & (LA <= max(ys))
        if caja.any():
            for pol in polis:
                dentro_pol = dentro(LO[caja], LA[caja], pol[0])
                for hueco in pol[1:]:
                    dentro_pol &= ~dentro(LO[caja], LA[caja], hueco)
                sel[caja] |= dentro_pol
        if not sel.any():
            cy, cx = (min(ys) + max(ys)) / 2, (min(xs) + max(xs)) / 2
            sel[int(np.abs(np.array(lat) - cy).argmin()), int(np.abs(np.array(lon) - cx).argmin())] = True
        fila = [p.get("nombre"), p.get("pais")]
        for clave in VENTANAS:
            v, w = sumas[clave][sel], peso[sel]
            ok = np.isfinite(v)
            fila.append(round(float((v[ok] * w[ok]).sum() / w[ok].sum()), 1) if ok.any() else None)
        v7 = sumas["d7"][sel]
        fila.append(round(float(np.nanmax(v7)), 1) if np.isfinite(v7).any() else None)
        fila.append(int(sel.sum()))
        out[p.get("codigo")] = fila
    return out


def main():
    CACHE.mkdir(exist_ok=True)
    ahora = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
    fin = ahora.replace(minute=(ahora.minute // 30) * 30, second=0, microsecond=0) - PASO
    lista = [fin - k * PASO for k in range(VENTANAS["d7"] + 4)]    # +2 h de margen si lo último no salió
    with ThreadPoolExecutor(4) as ex:
        res = dict(ex.map(lambda t: media_hora(t, ahora), lista))
    hay = sorted(t for t, v in res.items() if v is not None)
    if not hay:
        sys.exit("NOAA CMORPH2: no se pudo bajar ningún archivo; se deja el JSON anterior.")
    ultimo = hay[-1]
    if not _rejilla:     # todo vino de la memoria: la rejilla sale de un archivo cualquiera
        raw = bajar(url(ultimo))
        if raw is None:
            sys.exit("No se pudo leer la rejilla de CMORPH2.")
        recortar(raw)
    salida = {
        "fuente": "NOAA CPC CMORPH2 (tiempo casi real)",
        "enlace": "https://ftp.cpc.ncep.noaa.gov/precip/CMORPH2/CMORPH2NRT/",
        "licencia": "Dominio público (Gobierno de EE. UU.)",
        "detalle": "Lluvia estimada con microondas de más de 10 satélites de órbita baja e infrarrojo de 5 geoestacionarios; celdas de 0,25° (~27 km). No reemplaza los pluviómetros.",
        "generado_utc": ahora.strftime("%Y-%m-%dT%H:%MZ"),
        "ultimo_dato_utc": (ultimo + PASO).strftime("%Y-%m-%dT%H:%MZ"),
        "rejilla": _rejilla,
    }
    sumas = {}
    for clave, n in VENTANAS.items():
        slots = [ultimo - k * PASO for k in range(n)]
        mats = [res.get(t) for t in slots]
        validas = [m for m in mats if m is not None]
        faltan = n - len(validas)
        pila = np.stack(validas)
        cuenta = np.isfinite(pila).sum(0)
        s = np.nansum(pila, 0)
        s[cuenta < 0.9 * n] = np.nan          # una celda con más del 10 % de huecos no se da por medida
        sumas[clave] = s
        salida[clave] = {
            "desde_utc": slots[-1].strftime("%Y-%m-%dT%H:%MZ"),
            "hasta_utc": (ultimo + PASO).strftime("%Y-%m-%dT%H:%MZ"),
            "faltan_medias_horas": faltan,
            "completo": faltan <= 0.1 * n,
            "max_mm": round(float(np.nanmax(s)), 1) if np.isfinite(s).any() else None,
            "mm": [[None if not np.isfinite(x) else round(float(x), 1) for x in fila] for fila in s],
        }
        print(f"{clave}: {len(validas)}/{n} medias horas, máximo {salida[clave]['max_mm']} mm")
    salida["municipios"] = por_municipio(sumas, _rejilla["lat"], _rejilla["lon"])
    salida["departamentos"] = por_departamento(sumas, _rejilla["lat"], _rejilla["lon"])
    salida["departamentos_nota"] = "Por departamento: media solo sobre tierra (celdas de 1/12° con su fracción de tierra, ESA WorldCover), cada una con la lluvia de su celda de ~27 km; y la celda de ~27 km con tierra más lluviosa. Campos: nombre, país, mm 24 h, mm 7 días, máximo 7 días, celdas."
    salida["municipios_nota"] = "Por municipio: promedio de las celdas cuyo centro cae dentro; si el municipio es más chico que una celda, la celda que contiene su centro. Campos: nombre, país, mm 24 h, mm 7 días, celdas, latitud y longitud del centro del recuadro."
    # borrar de la memoria lo que ya no entra en 7 días
    limite = (lista[-1] - PASO).strftime("%Y%m%d%H%M")
    for a in CACHE.glob("*.npy"):
        if a.stem < limite:
            a.unlink()
    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")))
    print(f"Escrito {SALIDA} ({SALIDA.stat().st_size // 1024} KB), último dato {salida['ultimo_dato_utc']}")


if __name__ == "__main__":
    main()
