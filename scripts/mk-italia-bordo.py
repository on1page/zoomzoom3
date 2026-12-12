#!/usr/bin/env python3
"""Genera public/italia-bordo.geojson: il profilo NAZIONALE dell'Italia come
poligoni disgiunti (continente + isole maggiori), unione delle regioni ISTAT
del file regioni-italia.geojson. Serve alla MASCHERA della mappa: un buco
SINGOLO per il continente invece di 20 buchi che si toccano lungo i confini
regionali (i buchi adiacenti mandano in crisi earcut e lasciano chiazze
scure dentro l'Italia). L'asset è locale e statico: nessuna dipendenza
runtime, nessun calcolo nel browser.

Uso: python3 scripts/mk-italia-bordo.py  (da /home/z/my-project)
"""
import json
from pathlib import Path

from shapely.geometry import shape, MultiPolygon, Polygon
from shapely.ops import unary_union

SRC = Path("public/regioni-italia.geojson")
OUT = Path("public/italia-bordo.geojson")

gj = json.loads(SRC.read_text())
geoms = [shape(f["geometry"]) for f in gj["features"]]
print(f"regioni: {len(geoms)}")

# unione delle regioni: i confini condivisi spariscono, restano i poligoni
# nazionali disgiunti (continente, Sicilia, Sardegna, isole minori)
italia = unary_union([g.buffer(0) for g in geoms])
print(f"unione: {italia.geom_type}, parti: {len(getattr(italia, 'geoms', [italia]))}")

polys = list(italia.geoms) if isinstance(italia, MultiPolygon) else [italia]
polys = [p for p in polys if p.area > 0.004]  # isole grandi, niente scogli (noise earcut)

features = []
tot_pts = 0
for i, p in enumerate(sorted(polys, key=lambda x: -x.area)):
    ext = [[round(c, 5) for c in cpair] for cpair in p.exterior.coords]
    tot_pts += len(ext)
    features.append({
        "type": "Feature",
        "properties": {"parte": i},
        "geometry": {"type": "Polygon", "coordinates": [ext]},
    })

out = {
    "type": "FeatureCollection",
    "name": "italia-bordo",
    "license": "Dati ISTAT, confini comunali e regionali (riuso libero con citazione della fonte)",
    "features": features,
}
OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
size = OUT.stat().st_size
print(f"parti: {len(features)}, punti totali: {tot_pts}, file: {size/1024:.0f} KB → {OUT}")
