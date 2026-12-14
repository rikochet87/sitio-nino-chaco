// Deja el sitio sin depender de servidores de mapas de terceros, salvo la
// imagen de Esri, que es optativa: baja los mosaicos de relieve de la zona y
// georreferencia la vista Sentinel-2 de sig-vial-chaco como imagen de fondo.
//
//   node scripts/preparar-autonomo.mjs ../sig-vial-chaco
//
// La conversión de la imagen a JPEG se hace aparte (ver README).
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import proj4 from 'proj4'

// ── Relieve: Mapzen Terrain Tiles (terrarium) en AWS, sin clave ──
export const REGION = { oeste: -59.35, este: -58.55, sur: -27.8, norte: -27.1 }
const ZOOMS = [8, 9, 10, 11, 12] // z13 son 342 mosaicos más; el SRTM no tiene más detalle que z12
const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z)
const lat2y = (lat, z) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z) }
let n = 0
for (const z of ZOOMS) {
  for (let x = lon2x(REGION.oeste, z); x <= lon2x(REGION.este, z); x++) {
    for (let y = lat2y(REGION.norte, z); y <= lat2y(REGION.sur, z); y++) {
      const f = `public/relieve/${z}/${x}/${y}.png`
      if (existsSync(f)) continue
      const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`)
      if (!r.ok) throw new Error(`${z}/${x}/${y}: ${r.status}`)
      mkdirSync(`public/relieve/${z}/${x}`, { recursive: true })
      writeFileSync(f, Buffer.from(await r.arrayBuffer()))
      n++
    }
  }
}
console.log(`relieve: ${n} mosaicos nuevos`)

// ── Imagen Sentinel-2: grilla UTM 21S de 30 m (admin/scripts/inundaciones/grilla.mjs) ──
const AOI = { oeste: -59.12, este: -58.78, sur: -27.6, norte: -27.3 }
const UTM = '+proj=utm +zone=21 +datum=WGS84 +units=m +no_defs'
const PASO = 30
const esq = [[AOI.oeste, AOI.sur], [AOI.oeste, AOI.norte], [AOI.este, AOI.sur], [AOI.este, AOI.norte]].map(c => proj4('WGS84', UTM, c))
const X0 = Math.floor(Math.min(...esq.map(e => e[0])) / PASO) * PASO
const X1 = Math.ceil(Math.max(...esq.map(e => e[0])) / PASO) * PASO
const Y0 = Math.floor(Math.min(...esq.map(e => e[1])) / PASO) * PASO
const Y1 = Math.ceil(Math.max(...esq.map(e => e[1])) / PASO) * PASO
const geo = (x, y) => proj4(UTM, 'WGS84', [x, y]).map(v => Math.round(v * 1e6) / 1e6)
const origen = resolve(process.argv[2] ?? '../sig-vial-chaco')
writeFileSync('public/datos/imagen.json', JSON.stringify({
  titulo: 'Sentinel-2, 12/11/2023, falso color (SWIR, infrarrojo cercano, rojo)',
  nota: 'El agua se ve azul oscura o negra; la vegetación, verde. Con el río en 6,94 m, dos días después del pico de 7,05 m.',
  fuente: 'ESA Copernicus Sentinel-2 L2A vía Microsoft Planetary Computer, procesada en sig-vial-chaco',
  archivo: 'imagen-2023-11-12.jpg',
  ancho: (X1 - X0) / PASO, alto: (Y1 - Y0) / PASO,
  esquinas: [geo(X0, Y1), geo(X1, Y1), geo(X1, Y0), geo(X0, Y0)],
}, null, 1))
console.log('imagen: esquinas en public/datos/imagen.json; convertir', join(origen, 'docs/geo/inundaciones/sentinel2/color/s2_color_2023-11-12.png'))
