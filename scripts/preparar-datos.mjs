// Copia y adapta los datos que usa el sitio desde un checkout de sig-vial-chaco.
//
//   node scripts/preparar-datos.mjs ../sig-vial-chaco
//
// Sólo toma datos públicos (río, manchas de agua, terreno, defensas). Nada de
// parcelario, relevamientos ni Supabase.
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { PNG } from 'pngjs'

const origen = resolve(process.argv[2] ?? '../sig-vial-chaco')
const pub = join(origen, 'admin/public')
const destino = resolve('public/datos')
mkdirSync(join(destino, 'inundaciones'), { recursive: true })

// ── Río Paraná en Barranqueras (INA), diario desde 1906 ──
const rio = JSON.parse(readFileSync(join(pub, 'rio/barranqueras_diario.json'), 'utf8'))
writeFileSync(join(destino, 'barranqueras.json'), JSON.stringify({
  fuente: rio.fuente, variable: rio.variable, generado: rio.generado,
  desde: rio.desde, hasta: rio.hasta, cm: rio.cm,
}))

// ── ONI (NOAA CPC): un valor por trimestre móvil, indexado por el mes central ──
// datos-fuente/oni-cpc.csv tiene la anomalía en centésimas de °C desde DJF 1950,
// copiada de https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt
const oni = readFileSync('datos-fuente/oni-cpc.csv', 'utf8').trim().split(',').map(Number)
writeFileSync(join(destino, 'oni.json'), JSON.stringify({
  fuente: 'NOAA Climate Prediction Center, Oceanic Niño Index (ONI), ERSST v5',
  url: 'https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt',
  nota: 'Anomalía de la temperatura del mar en la región Niño 3.4, trimestre móvil, en centésimas de °C. El primer valor es DJF 1950, asignado a enero.',
  desde: '1950-01', centesimas: oni,
}))

// ── Inundaciones del Gran Resistencia ──
const inu = join(pub, 'geo/inundaciones')
for (const f of readdirSync(inu)) {
  if (f.startsWith('terreno-apa')) continue
  copyFileSync(join(inu, f), join(destino, 'inundaciones', f))
}

// La grilla de cotas (Int16 en cm, gzip) va como PNG: rojo el byte alto, verde el bajo.
// Así la sirve cualquier hosting, también los que no aceptan .gz
const meta = JSON.parse(readFileSync(join(inu, 'terreno-apa.json'), 'utf8'))
const raw = gunzipSync(readFileSync(join(inu, meta.archivo)))
const cm = new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2)
const png = new PNG({ width: meta.cols, height: meta.filas })
cm.forEach((v, i) => { const u = v & 0xffff; png.data[i * 4] = u >> 8; png.data[i * 4 + 1] = u & 0xff; png.data[i * 4 + 2] = 0; png.data[i * 4 + 3] = 255 })
writeFileSync(join(destino, 'inundaciones/terreno-apa.png'), PNG.sync.write(png))
writeFileSync(join(destino, 'inundaciones/terreno-apa.json'), JSON.stringify({ ...meta, archivo: 'terreno-apa.png', formato: 'PNG: cota en cm como Int16, rojo = byte alto, verde = byte bajo; filas de norte a sur' }, null, 1))

console.log(`río: ${rio.desde} a ${rio.hasta} (${rio.cm.length} días); ONI: ${oni.length} trimestres; inundaciones: ${readdirSync(inu).length} archivos`)
