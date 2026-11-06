"""
Centroamérica desde el espacio: nombres de municipios bien escritos
===================================================================

geoBoundaries 6.0 trae los nombres sin tildes y con algunas erratas («Roatan», «Ahuachpan»,
«San Francsico Chinameca»). Cada corrección se cotejó con los anexos de municipios de Honduras y
de municipios y distritos de El Salvador de Wikipedia en español (2026-11-06). Van por país porque
el mismo nombre puede ser otro municipio al otro lado de la frontera («San Francisco»).

Lo usan los scripts que exportan nombres. Para corregir los datos ya exportados:
  python nombres_municipios.py
"""

import json
import pathlib

CORRECCIONES = {
    "HN": {
        "Alubaren": "Alubarén",
        "Belen": "Belén",
        "Belen Gualcho": "Belén Gualcho",
        "Cabana": "Cabañas",
        "Cabanas": "Cabañas",
        "Concepcion": "Concepción",
        "Concepcion de Maria": "Concepción de María",
        "Concepcion del Norte": "Concepción del Norte",
        "Concepcion del Sur": "Concepción del Sur",
        "Copan Ruinas": "Copán Ruinas",
        "Corquin": "Corquín",
        "Curaren": "Curarén",
        "Danli": "Danlí",
        "Dolores Merendon": "Dolores Merendón",
        "Dulce Nombre de Culmi": "Dulce Nombre de Culmí",
        "El Nispero": "El Níspero",
        "El Paraiso": "El Paraíso",
        "Esquias": "Esquías",
        "Goascoran": "Goascorán",
        "Guinope": "Güinope",
        "Intibuca": "Intibucá",
        "Jesus de Otoro": "Jesús de Otoro",
        "Jocon": "Jocón",
        "Jose Santos Guardiola": "José Santos Guardiola",
        "Juan Francisco  Bulnes": "Juan Francisco Bulnes",
        "La Encarnacion": "La Encarnación",
        "La Union": "La Unión",
        "Lamani": "Lamaní",
        "Lejamani": "Lejamaní",
        "Limon": "Limón",
        "Meambar": "Meámbar",
        "Morazan": "Morazán",
        "Moroceli": "Morocelí",
        "Namasigue": "Namasigüe",
        "Oropoli": "Oropolí",
        "Proteccion": "Protección",
        "Puerto Cortes": "Puerto Cortés",
        "Quimistan": "Quimistán",
        "Roatan": "Roatán",
        "Saba": "Sabá",
        "Salama": "Salamá",
        "San Agustin": "San Agustín",
        "San Andres": "San Andrés",
        "San Antonio de Cortes": "San Antonio de Cortés",
        "San Francisco de La Paz": "San Francisco de la Paz",
        "San Jeronimo": "San Jerónimo",
        "San Jose": "San José",
        "San Jose de Colinas": "San José de Colinas",
        "San Jose de Comayagua": "San José de Comayagua",
        "San Jose del Potrero": "San José del Potrero",
        "San Marcos de Caiquin": "San Marcos de Caiquín",
        "San Marcos de Colon": "San Marcos de Colón",
        "San Marcos de Sierra": "San Marcos de la Sierra",
        "San Matias": "San Matías",
        "San Nicolas": "San Nicolás",
        "San Sebastian": "San Sebastián",
        "Santa Barbara": "Santa Bárbara",
        "Santa Lucia": "Santa Lucía",
        "Santa Maria": "Santa María",
        "Santa Maria del Real": "Santa María del Real",
        "Santa Rosa de Aguan": "Santa Rosa de Aguán",
        "Santa Rosa de Copan": "Santa Rosa de Copán",
        "Taulabe": "Taulabé",
        "Tomala": "Tomalá",
        "Trinidad de Copan": "Trinidad de Copán",
        "Valle de Angeles": "Valle de Ángeles",
        "Yocon": "Yocón",
        "Yuscaran": "Yuscarán",
    },
    "SV": {
        "Ahuachpan": "Ahuachapán",
        "Anamoros": "Anamorós",
        "Antiguo Cuscatlan": "Antiguo Cuscatlán",
        "Berlin": "Berlín",
        "Bolivar": "Bolívar",
        "Chalatenago": "Chalatenango",
        "Citala": "Citalá",
        "Ciudad Ilobasco": "Ilobasco",
        "Concepcion Quezaltepeque": "Concepción Quezaltepeque",
        "Concepcion de Ataco": "Concepción de Ataco",
        "Concepcion de Oriente": "Concepción de Oriente",
        "Delicias de Concepcion": "Delicias de Concepción",
        "Dulce Nombre de Maria": "Dulce Nombre de María",
        "El Paraiso": "El Paraíso",
        "El Transito": "El Tránsito",
        "Guacoteci": "Guacotecti",
        "Huizucar": "Huizúcar",
        "Intipuca": "Intipucá",
        "Jerusalen": "Jerusalén",
        "Juayua": "Juayúa",
        "La Union": "La Unión",
        "Metapan": "Metapán",
        "Nombre de Jesus": "Nombre de Jesús",
        "Nueva Concepcion": "Nueva Concepción",
        "Nuevo Eden de San Juan": "Nuevo Edén de San Juan",
        "Opico": "San Juan Opico",
        "Oratorio de Concepcion": "Oratorio de Concepción",
        "Ozatlan": "Ozatlán",
        "Perquin": "Perquín",
        "Poloros": "Polorós",
        "Salcoatitan": "Salcoatitán",
        "San Agustin": "San Agustín",
        "San Antonia Los Ranchos": "San Antonio Los Ranchos",
        "San Bartolome Perulapia": "San Bartolomé Perulapía",
        "San Cristobal": "San Cristóbal",
        "San Emigdo": "San Emigdio",
        "San Francisco": "San Francisco Gotera",
        "San Francisco Menendez": "San Francisco Menéndez",
        "San Francisco Morazan": "San Francisco Morazán",
        "San Francsico Chinameca": "San Francisco Chinameca",
        "San Ingnacio": "San Ignacio",
        "San Jose": "San José",
        "San Jose Cancasque": "San José Cancasque",
        "San Jose Guayabal": "San José Guayabal",
        "San Jose Las Flores": "San José Las Flores",
        "San Jose Villanueva": "San José Villanueva",
        "San Julian": "San Julián",
        "San Martin": "San Martín",
        "San Matias": "San Matías",
        "San Pedro Perulapan": "San Pedro Perulapán",
        "San Ramon": "San Ramón",
        "San Sebastian": "San Sebastián",
        "San Sebastian Salitrillo": "San Sebastián Salitrillo",
        "San Simon": "San Simón",
        "Santa Isabel Ishuatan": "Santa Isabel Ishuatán",
        "Santa Rosa Guachipilin": "Santa Rosa Guachipilín",
        "Santiago de Maria": "Santiago de María",
        "Santo Tomas": "Santo Tomás",
        "Tepetitan": "Tepetitán",
        "Teujutepeque": "Tejutepeque",
        "Turin": "Turín",
        "Usulutan": "Usulután",
        "Yoloaiquin": "Yoloaiquín",
        "Yucuaiquin": "Yucuaiquín",
    },
}


def nombre(n, pais):
    return CORRECCIONES.get(pais, {}).get(n, n)


def corregir_datos():
    """Aplica las correcciones a los JSON que ya están en data/ (sin volver a pedirlos a Earth Engine)."""
    data = pathlib.Path(__file__).parent / "data"
    cambios = 0

    def fijar(d, clave, pais):
        nonlocal cambios
        nuevo = nombre(d[clave], pais)
        cambios += nuevo != d[clave]
        d[clave] = nuevo

    def reescribir(archivo, arreglar):
        ruta = data / archivo
        d = json.loads(ruta.read_text(encoding="utf-8"))
        arreglar(d)
        ruta.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    reescribir("municipios.geojson", lambda d: [fijar(f["properties"], "n", f["properties"]["p"]) for f in d["features"]])
    reescribir("cielo.json", lambda d: [fijar(m, 0, m[1]) for m in d["municipios"]])
    reescribir("reporte_apagon.json", lambda d: [fijar(m, "n", m["p"]) for m in d["municipios"].values()])
    reescribir("corredor_seco.json", lambda d: [fijar(m, "n", m["p"]) for m in d["municipios"].values()])
    reescribir("casas_inundables.json", lambda d: [fijar(m, "n", "HN") for m in d["municipios"]])  # solo el valle de Sula
    print(f"{cambios} nombres corregidos")


if __name__ == "__main__":
    corregir_datos()
