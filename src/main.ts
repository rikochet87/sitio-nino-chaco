import maplibregl, { type CanvasSource, type GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import './estilo.css'
import {
  BARRANQUERAS, FASES, cargarCapa, cargarIndice, cargarOni, cargarRio, cargarTerreno, fase, fechaLarga,
  maximosAnuales, num, oniDelMes, type Anio, type Capa, type Indice,
} from './datos'
import { crearAgua, type Agua } from './agua'
import { lineaDeTiempo } from './linea-tiempo'

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T

// ── Mapa ──────────────────────────────────────────────────────────────
// El relieve y la imagen Sentinel-2 vienen con el sitio (scripts/preparar-autonomo.mjs):
// así anda también donde no se puede pedir nada a otros servidores. La imagen de
// Esri queda abajo, para cuando sí se puede.
const BASE = import.meta.env.BASE_URL
const REGION: [[number, number], [number, number]] = [[-59.35, -27.8], [-58.55, -27.1]]
const ESQUINAS_IMAGEN: [[number, number], [number, number], [number, number], [number, number]] =
  [[-59.119978, -27.295177], [-58.775165, -27.299981], [-58.780054, -27.6048], [-59.125815, -27.599933]]
const relieve = {
  type: 'raster-dem' as const, tileSize: 256, minzoom: 8, maxzoom: 12, encoding: 'terrarium' as const,
  bounds: [REGION[0][0], REGION[0][1], REGION[1][0], REGION[1][1]] as [number, number, number, number],
  tiles: [new URL(BASE + 'relieve/{z}/{x}/{y}.png', location.href).href.replace(/%7B/g, '{').replace(/%7D/g, '}')],
}
const map = new maplibregl.Map({
  container: 'mapa',
  center: [-58.95, -27.47],
  zoom: 11.4,
  pitch: 60,
  bearing: -25,
  maxPitch: 80,
  maxBounds: [[-59.6, -28.0], [-58.3, -26.9]],
  minZoom: 9,
  attributionControl: { compact: true },
  style: {
    version: 8,
    sources: {
      satelite: {
        type: 'raster', tileSize: 256, maxzoom: 18,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        attribution: 'Imagen © Esri, Maxar, Earthstar Geographics',
      },
      relieve: { ...relieve, attribution: 'Relieve: Mapzen Terrain Tiles (SRTM)' },
      // El sombreado lee los mismos mosaicos desde otra fuente: compartirla con el terreno 3D lo dibuja peor
      sombra: relieve,
      imagen: { type: 'image', url: BASE + 'datos/imagen-2023-11-12.jpg', coordinates: ESQUINAS_IMAGEN },
    },
    layers: [
      { id: 'fondo', type: 'background', paint: { 'background-color': '#1b2530' } },
      { id: 'satelite', type: 'raster', source: 'satelite', paint: { 'raster-saturation': -0.35, 'raster-brightness-max': 0.85 } },
      { id: 'imagen', type: 'raster', source: 'imagen', paint: { 'raster-opacity': 0.9, 'raster-saturation': -0.45, 'raster-fade-duration': 0 } },
      { id: 'sombreado', type: 'hillshade', source: 'sombra', paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#0b1016' } },
    ],
    terrain: { source: 'relieve', exaggeration: 10 },
    sky: { 'sky-color': '#0f1a26', 'horizon-color': '#3a5068', 'fog-color': '#1b2530', 'sky-horizon-blend': 0.6 },
  },
})
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')
map.addControl(new maplibregl.TerrainControl({ source: 'relieve', exaggeration: 10 }), 'top-right')
map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right')

// Se espera sólo al estilo, no a los mosaicos: si un servidor de imágenes falla, el sitio igual arranca
const listo = new Promise<void>(r => (map.isStyleLoaded() ? r() : map.once('style.load', () => r())))
const vacio: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

// ── Datos ─────────────────────────────────────────────────────────────
const [rio, oni, indice] = await Promise.all([cargarRio(), cargarOni(), cargarIndice()])
const anios = maximosAnuales(rio, oni)
const capas = new Map(indice.capas.map(c => [c.id, c]))
await listo

// Capas fijas: agua por cotas, manchas, defensa, ciudad
map.addSource('mancha', { type: 'geojson', data: vacio })
map.addSource('moja', { type: 'geojson', data: vacio })
map.addSource('urbano-1984', { type: 'geojson', data: vacio })
map.addSource('urbano-hoy', { type: 'geojson', data: vacio })
map.addSource('defensa', { type: 'geojson', data: lineas(indice) })

let agua: Agua | null = null
cargarTerreno().then(({ meta, cm }) => {
  agua = crearAgua(meta, cm, indice.recintos[0]?.anillo ?? null)
  agua.dibujar(alturaActual())
  map.addSource('cotas', { type: 'canvas', canvas: agua.canvas, coordinates: agua.esquinas, animate: false })
  map.addLayer({ id: 'cotas', type: 'raster', source: 'cotas', paint: { 'raster-opacity': 0.85, 'raster-resampling': 'nearest' } }, 'moja')
  actualizarAltura()
  capasDePestana()
}).catch(e => { $('#altura-info').textContent = 'No se pudo cargar el terreno: ' + e.message })

map.addLayer({ id: 'urbano-1984', type: 'line', source: 'urbano-1984', paint: { 'line-color': '#f5d76e', 'line-width': 1.2 } })
map.addLayer({ id: 'urbano-hoy', type: 'fill', source: 'urbano-hoy', paint: { 'fill-color': '#f0f0f0', 'fill-opacity': 0.28 } })
map.addLayer({ id: 'moja', type: 'fill', source: 'moja', paint: { 'fill-color': '#38d6c4', 'fill-opacity': 0.45 } })
map.addLayer({ id: 'mancha', type: 'fill', source: 'mancha', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.55 } })
map.addLayer({ id: 'mancha-borde', type: 'line', source: 'mancha', paint: { 'line-color': '#ffffff', 'line-width': 0.6 } })
map.addLayer({ id: 'defensa', type: 'line', source: 'defensa', paint: { 'line-color': '#e4572e', 'line-width': ['match', ['get', 'tipo'], 'defensa', 3, 1.6] } })

function lineas(ix: Indice): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: [
      ...ix.defensas.map(d => ({ type: 'Feature' as const, properties: { tipo: 'defensa', nombre: d.nombre }, geometry: { type: 'MultiLineString' as const, coordinates: d.lineas } })),
      ...ix.terraplenes.map(d => ({ type: 'Feature' as const, properties: { tipo: 'terraplen', nombre: d.nombre }, geometry: { type: 'MultiLineString' as const, coordinates: d.lineas } })),
    ],
  }
}

/** Agua vista por satélite: un color propio para no confundirla con la cuenta de cotas */
const MANCHA = '#22e4ff'
const cache = new Map<string, GeoJSON.Feature>()
async function feature(id: string, color = '#3aa0ff'): Promise<GeoJSON.Feature> {
  let f = cache.get(id)
  if (!f) {
    const c = await cargarCapa(id)
    f = { type: 'Feature', properties: { id }, geometry: { type: 'MultiPolygon', coordinates: c.coordinates } }
    cache.set(id, f)
  }
  return { ...f, properties: { id, color } }
}
const fuente = (id: string) => map.getSource(id) as GeoJSONSource

// ── Mancha observada (una a la vez) ───────────────────────────────────
async function mostrarMancha(ids: string[]) {
  const colores = [MANCHA, '#ffd23f']
  const fs = await Promise.all(ids.map((id, i) => feature(id, colores[i % colores.length])))
  fuente('mancha').setData({ type: 'FeatureCollection', features: fs })
}
const describir = (c: Capa, color?: string) => `
  <div class="ficha">
    <h3>${color ? `<i style="background:${color}"></i>` : ''}${c.titulo}</h3>
    <p>${c.alturaM != null ? `Río en <strong>${num(c.alturaM)} m</strong>. ` : ''}${c.km2 != null ? `Agua en ${num(c.km2, 0)} km² del recuadro. ` : ''}${c.vistoPct != null ? `El satélite vio el ${c.vistoPct} %. ` : ''}</p>
    ${c.nota ? `<p>${c.nota}</p>` : ''}
    <p class="tenue">${c.sensor} · ${c.criterio}</p>
  </div>`

// ── Pestañas ──────────────────────────────────────────────────────────
const pestanas = [...document.querySelectorAll<HTMLButtonElement>('#pestanas button')]
const visible = (id: string, si: boolean) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', si ? 'visible' : 'none')
/** Cada pestaña muestra lo suyo: la cuenta de cotas en «La ciudad», las manchas observadas en las demás */
function capasDePestana() {
  const p = pestanas.find(b => b.getAttribute('aria-selected') === 'true')?.dataset.p
  const ciudad = p === 'ciudad'
  const marcado = (id: string) => ($('#' + id) as HTMLInputElement).checked
  visible('cotas', ciudad && marcado('c-cotas'))
  visible('moja', ciudad)
  visible('mancha', !ciudad)
  visible('mancha-borde', !ciudad)
}
function abrir(p: string) {
  pestanas.forEach(b => b.setAttribute('aria-selected', String(b.dataset.p === p)))
  document.querySelectorAll<HTMLElement>('.pagina').forEach(s => (s.hidden = s.id !== 'p-' + p))
  capasDePestana()
  if (p === 'lluvia') ($('#p-lluvia [data-mancha]') as HTMLButtonElement).click()
}
pestanas.forEach(b => b.addEventListener('click', () => abrir(b.dataset.p!)))

// ── El Niño ───────────────────────────────────────────────────────────
const conOni = anios.filter(a => a.completo && a.oni != null)
const fuertes = conOni.filter(a => fase(a.oni) === 'nino-fuerte')
const ninas = conOni.filter(a => fase(a.oni) === 'nina')
const crecida = (a: Anio) => a.maxM >= BARRANQUERAS.evacuacion
$('#resumen-nino').innerHTML = `
  <p>Desde 1950, en <strong>${fuertes.filter(crecida).length} de ${fuertes.length}</strong> años con Niño fuerte el río pasó los 6,50 m, la cota de evacuación. Con Niña pasó <strong>${ninas.filter(crecida).length} de ${ninas.length}</strong> veces.</p>
  <p class="tenue">El Niño fuerte casi garantiza crecida, pero no es la única causa: 1989/90 y 1996/97 llegaron sin él.</p>`
$('#leyenda-fases').innerHTML = Object.values(FASES).map(f => `<li><i style="background:${f.color}"></i>${f.nombre}</li>`).join('')

const linea = lineaDeTiempo($('#grafico'), anios, async a => {
  const f = FASES[fase(a.oni)]
  const delAnio = indice.capas.filter(c => c.fecha && anioHidro(c.fecha) === a.anio && c.grupo !== 'rio')
  $('#anio-elegido').innerHTML = `
    <h2>${a.anio - 1}/${String(a.anio).slice(2)}</h2>
    <p>Pico de <strong>${num(a.maxM)} m</strong> el ${fechaLarga(a.fecha)}.${a.completo ? '' : ' <span class="tenue">(año con datos incompletos)</span>'}</p>
    <p><i class="punto" style="background:${f.color}"></i>${a.oni == null ? 'Sin dato de El Niño (el ONI empieza en 1950).' : `ONI de ${num(a.oni, 1)} en los nueve meses previos: ${f.nombre.split(' (')[0].toLowerCase()}.`}</p>
    ${delAnio.length ? `<p>Imágenes satelitales de ese año:</p><div class="botones">${delAnio.map(c => `<button data-ver="${c.id}">${c.titulo}</button>`).join('')}</div>` : '<p class="tenue">No hay imagen satelital procesada de este año.</p>'}
    <div id="ficha-anio"></div>`
  ;($('#altura') as HTMLInputElement).value = String(Math.min(10, Math.max(2, a.maxM)))
  actualizarAltura()
  document.querySelectorAll<HTMLButtonElement>('[data-ver]').forEach(b => b.addEventListener('click', async () => {
    const c = capas.get(b.dataset.ver!)!
    await mostrarMancha([c.id])
    $('#ficha-anio').innerHTML = describir(c, MANCHA)
    if (c.alturaM) { ($('#altura') as HTMLInputElement).value = String(c.alturaM); actualizarAltura() }
  }))
  const primera = document.querySelector<HTMLButtonElement>('[data-ver]')
  if (primera) primera.click(); else fuente('mancha').setData(vacio)
})
const anioHidro = (f: string) => (+f.slice(5, 7) >= 9 ? +f.slice(0, 4) + 1 : +f.slice(0, 4))

// ── La ciudad en 3D ──────────────────────────────────────────────────
// La fuente canvas no se vuelve a subir sola con animate: false; se la anima un cuadro
function refrescarCotas() {
  const src = map.getSource('cotas') as CanvasSource | undefined
  if (!src) return
  src.play()
  requestAnimationFrame(() => requestAnimationFrame(() => src.pause()))
}
const alturaActual = () => +($('#altura') as HTMLInputElement).value
function actualizarAltura() {
  const h = alturaActual()
  $('#altura-txt').textContent = `${num(h)} m`
  const cota = BARRANQUERAS.ceroIgn + h
  let txt = `Cota ${num(cota)} m (IGN).`
  if (agua) {
    const r = agua.dibujar(h)
    refrescarCotas()
    txt += ` En lo relevado por la APA quedan ${num(r.bajoKm2, 1)} km² debajo de ese nivel fuera de la defensa y ${num(r.protegidoKm2, 1)} km² adentro, protegidos.`
  }
  if (h >= BARRANQUERAS.evacuacion) txt += ' Está sobre la cota de evacuación (6,50 m).'
  else if (h >= BARRANQUERAS.alerta) txt += ' Está sobre la cota de alerta (6 m).'
  $('#altura-info').textContent = txt
  actualizarMoja()
}
async function actualizarMoja() {
  const on = ($('#c-moja') as HTMLInputElement).checked
  const h = Math.floor(alturaActual())
  const id = `rio-${Math.min(7, h)}`
  fuente('moja').setData(on && h >= 4 ? { type: 'FeatureCollection', features: [await feature(id)] } : vacio)
}
$('#altura').addEventListener('input', actualizarAltura)
$('#c-moja').addEventListener('change', actualizarMoja)
$('#c-cotas').addEventListener('change', capasDePestana)
$('#c-defensa').addEventListener('change', e => map.setLayoutProperty('defensa', 'visibility', (e.target as HTMLInputElement).checked ? 'visible' : 'none'))
for (const id of ['urbano-1984', 'urbano-hoy']) {
  $('#c-' + id).addEventListener('change', async e => {
    fuente(id).setData((e.target as HTMLInputElement).checked ? { type: 'FeatureCollection', features: [await feature(id)] } : vacio)
  })
}
const exag = $('#exag') as HTMLInputElement
const actualizarExag = () => { $('#exag-txt').textContent = `${exag.value}×`; map.setTerrain({ source: 'relieve', exaggeration: +exag.value }) }
exag.addEventListener('input', actualizarExag)
actualizarExag()

// ── Río o lluvia ─────────────────────────────────────────────────────
document.querySelectorAll<HTMLButtonElement>('[data-mancha]').forEach(b => b.addEventListener('click', async () => {
  document.querySelectorAll('[data-mancha]').forEach(x => x.classList.toggle('activo', x === b))
  const c = capas.get(b.dataset.mancha!)!
  await mostrarMancha([c.id])
  $('#mancha-info').innerHTML = describir(c, MANCHA) + (c.grupo === 'lluvia'
    ? '<p>La de lluvia se junta al oeste y al sudoeste, en los bajos entre la ciudad y el río Negro, con el Paraná bajo.</p>'
    : '<p>La del río ocupa el valle del Paraná y el bajo río Negro, al norte, este y sur de la ciudad.</p>')
}))

// ── Hoy ──────────────────────────────────────────────────────────────
{
  const n = oni.centesimas.length - 1
  const [y0] = oni.desde.split('-').map(Number)
  const mes = `${y0 + Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`
  const ultimo = oniDelMes(oni, mes)!
  const record = Math.max(...oni.centesimas.slice(0, -1)) / 100
  let iu = rio.cm.length - 1
  while (rio.cm[iu] == null) iu--
  const hRio = rio.cm[iu]! / 100
  $('#hoy').innerHTML = `
    <div class="destacado">
      <p>El último ONI publicado (trimestre centrado en ${['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'][+mes.slice(5) - 1]} de ${mes.slice(0, 4)}) es <strong>${num(ultimo, 2)} °C</strong>${ultimo > record ? `, el más alto desde 1950 (el anterior era ${num(record, 2)})` : ''}.</p>
      <p>La Organización Meteorológica Mundial informó el 03/12/2026 que este Niño es muy fuerte y que seguirá al menos hasta marzo de 2027.</p>
    </div>
    <p>Último dato del río en este sitio: <strong>${num(hRio)} m</strong> en Barranqueras el ${fechaLarga(rio.hasta)}.</p>
    <p class="tenue">Para la altura de hoy y el pronóstico oficial, consultá el <a href="https://alerta.ina.gob.ar/" target="_blank" rel="noopener">Alerta Hidrológico del INA</a> y el <a href="https://www.smn.gob.ar/" target="_blank" rel="noopener">SMN</a>.</p>
    <button id="ver-2026">Ver la crecida de octubre de 2026</button>`
  $('#ver-2026').addEventListener('click', () => { abrir('nino'); linea.elegir(2027) })
}

// Arranque: el año del récord
linea.elegir(1983)
