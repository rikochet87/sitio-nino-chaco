"""Prepara los datos de la simulación de inundación del Gran Resistencia.

    python3 scripts/preparar_simulacion.py ../sig-vial-chaco

Arma una grilla de terreno de ~30 m sobre el recuadro de las manchas observadas:
las cotas de la APA donde las hay y, donde no, el relieve SRTM de los mosaicos
de public/relieve corrido por el desvío medio contra la APA. Marca en la misma
grilla el agua permanente (de donde sale el río) y la defensa del Gran
Resistencia. Recorta la población del GHSL y las escuelas del IGN.

Necesita numpy y Pillow.
"""
import gzip, json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw

ORIGEN = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else '../sig-vial-chaco')
PUB = os.path.join(ORIGEN, 'admin/public')
DEST = 'public/datos/simulacion'
os.makedirs(DEST, exist_ok=True)

AOI = dict(oeste=-59.12, este=-58.78, sur=-27.60, norte=-27.30)
D_LNG, D_LAT = 0.0003, 0.00027  # ~30 m
COLS = round((AOI['este'] - AOI['oeste']) / D_LNG)
FILAS = round((AOI['norte'] - AOI['sur']) / D_LAT)
lng = AOI['oeste'] + (np.arange(COLS) + 0.5) * D_LNG
lat = AOI['norte'] - (np.arange(FILAS) + 0.5) * D_LAT
LNG, LAT = np.meshgrid(lng, lat)

# ── Relieve SRTM desde los mosaicos terrarium z12 ──
Z = 12
def tile_xy(lo, la):
    n = 2 ** Z
    x = (lo + 180) / 360 * n
    r = np.radians(la)
    y = (1 - np.log(np.tan(r) + 1 / np.cos(r)) / math.pi) / 2 * n
    return x, y
tx, ty = tile_xy(LNG, LAT)
srtm = np.full(LNG.shape, np.nan)
cache = {}
for (ix, iy) in set(zip(np.floor(tx).astype(int).ravel(), np.floor(ty).astype(int).ravel())):
    f = f'public/relieve/{Z}/{ix}/{iy}.png'
    a = np.asarray(Image.open(f).convert('RGB')).astype(np.float64)
    cache[(ix, iy)] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
for (ix, iy), h in cache.items():
    m = (np.floor(tx) == ix) & (np.floor(ty) == iy)
    px = np.clip(((tx[m] - ix) * 256).astype(int), 0, 255)
    py = np.clip(((ty[m] - iy) * 256).astype(int), 0, 255)
    srtm[m] = h[py, px]

# ── Cotas APA (cero IGN), muestreadas por vecino más cercano ──
inu = os.path.join(PUB, 'geo/inundaciones')
meta = json.load(open(os.path.join(inu, 'terreno-apa.json')))
apa = np.frombuffer(gzip.open(os.path.join(inu, meta['archivo'])).read(), dtype='<i2').reshape(meta['filas'], meta['cols'])
c = np.floor((LNG - meta['oeste']) / meta['dLng']).astype(int)
f = np.floor((meta['norte'] - LAT) / meta['dLat']).astype(int)
dentro = (c >= 0) & (c < meta['cols']) & (f >= 0) & (f < meta['filas'])
z_apa = np.full(LNG.shape, np.nan)
v = apa[f[dentro], c[dentro]].astype(float)
v[v == meta['sinDato']] = np.nan
z_apa[dentro] = v / 100
hay_apa = ~np.isnan(z_apa)

# El SRTM mide la superficie (árboles y techos incluidos) y viene en metros enteros.
# En la ciudad queda 3,3 m sobre la APA (mediana), pero en el valle ese corrimiento
# lo hunde de más. El desvío se calibró contra seis manchas observadas (2023-11-12,
# 2016-01-14, 1983-06-20 y «se moja hasta 5, 6 y 7 m»): de -3,3 a 0 m en pasos de
# 0,5, el mejor promedio de intersección sobre unión fue -1,5 m (0,44).
desvio_ciudad = float(np.median(z_apa[hay_apa] - srtm[hay_apa]))
desvio = -1.5
z = np.where(hay_apa, z_apa, srtm + desvio)

# ── Marcas: agua permanente (semilla del río) y defensa (muro) ──
def a_px(coords):
    return [((x - AOI['oeste']) / D_LNG, (AOI['norte'] - y) / D_LAT) for x, y in coords]
def mascara(dibujar):
    im = Image.new('L', (COLS, FILAS), 0)
    dibujar(ImageDraw.Draw(im))
    return np.asarray(im) > 0
perm = json.load(open(os.path.join(inu, 'permanente.json')))['coordinates']
def poligonos(d):
    for pol in perm:
        d.polygon(a_px(pol[0]), fill=255)
        for agujero in pol[1:]:
            d.polygon(a_px(agujero), fill=0)
semilla = mascara(poligonos)
ix = json.load(open(os.path.join(inu, 'indice.json')))
recinto = ix['recintos'][0]
muro = mascara(lambda d: d.line(a_px(recinto['anillo']), fill=255, width=3))
adentro = mascara(lambda d: d.polygon(a_px(recinto['anillo']), fill=255)) & ~muro
CORONA_IGN = ix['defensas'][0]['coronamientoMop'] - 0.55

# Terreno en cm como Int16: rojo byte alto, verde byte bajo. Azul: 1 = cota APA,
# 2 = agua permanente, 4 = muro de la defensa, 8 = adentro del recinto
cm = np.round(z * 100).astype(np.int16).view(np.uint16)
azul = hay_apa * 1 + semilla * 2 + muro * 4 + adentro * 8
rgba = np.dstack([cm >> 8, cm & 0xff, azul, np.full_like(cm, 255)]).astype(np.uint8)
Image.fromarray(rgba, 'RGBA').save(os.path.join(DEST, 'terreno.png'))

# ── Población GHSL 2025 (personas × 10 por celda de 0,001°) ──
ev = os.path.join(PUB, 'geo/evaluacion')
g = json.load(open(os.path.join(ev, 'indice.json')))['grilla']
pob = np.frombuffer(gzip.open(os.path.join(ev, 'poblacion.u16.gz')).read(), dtype='<u2').reshape(g['alto'], g['ancho'])
c0 = math.floor((AOI['oeste'] - g['oeste']) / g['paso']); c1 = math.ceil((AOI['este'] - g['oeste']) / g['paso'])
f0 = math.floor((g['norte'] - AOI['norte']) / g['paso']); f1 = math.ceil((g['norte'] - AOI['sur']) / g['paso'])
recorte = pob[f0:f1, c0:c1]

# ── Escuelas (IGN) en el recuadro ──
edu = json.load(open(os.path.join(PUB, 'geo/geo_edu.json')))
escuelas = [[round(x, 5), round(y, 5), p.get('fna') or p.get('gna') or 'Escuela']
            for ft in edu['features'] for (x, y) in [ft['geometry']['coordinates'][:2]]
            for p in [ft['properties']]
            if AOI['oeste'] <= x <= AOI['este'] and AOI['sur'] <= y <= AOI['norte']]

json.dump({
    'titulo': 'Terreno para la simulación de inundación',
    'fuente': 'Cotas de la APA (cero IGN) donde existen; fuera de ellas, SRTM (Mapzen Terrain Tiles) corrido por el desvío medio contra la APA',
    'desvioSrtmM': desvio, 'desvioSrtmCiudadM': round(desvio_ciudad, 2), 'pctApa': round(float(hay_apa.mean()) * 100, 1),
    'oeste': AOI['oeste'], 'norte': AOI['norte'], 'dLng': D_LNG, 'dLat': D_LAT, 'cols': COLS, 'filas': FILAS,
    'celdaKm2': round(D_LNG * 111.32 * math.cos(math.radians(-27.45)) * D_LAT * 110.57, 6),
    'coronamientoIgn': round(CORONA_IGN, 2), 'archivo': 'terreno.png',
    'poblacion': {'fuente': 'GHSL P2023A GHS_POP 2025, JRC (en sig-vial-chaco)', 'oeste': g['oeste'] + c0 * g['paso'],
                  'norte': g['norte'] - f0 * g['paso'], 'paso': g['paso'], 'cols': c1 - c0, 'filas': f1 - f0,
                  'personasX10': recorte.ravel().tolist(), 'total': int(recorte.sum()) // 10},
    'escuelas': {'fuente': 'IGN, establecimientos educativos', 'puntos': escuelas},
}, open(os.path.join(DEST, 'indice.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print(f'grilla {COLS}x{FILAS}; APA {hay_apa.mean()*100:.1f} %; desvío SRTM {desvio:+.2f} m; semilla {semilla.sum()} celdas; '
      f'muro {muro.sum()}; población {int(recorte.sum())//10}; escuelas {len(escuelas)}')
