// Copia y adapta los datos que usa el sitio desde un checkout de sig-vial-chaco.
//
//   node scripts/preparar-datos.mjs ../sig-vial-chaco
//
// Sólo toma datos públicos (río, manchas de agua, terreno, defensas). Nada de
// parcelario, relevamientos ni Supabase.
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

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
for (const f of readdirSync(inu)) copyFileSync(join(inu, f), join(destino, 'inundaciones', f))

console.log(`río: ${rio.desde} a ${rio.hasta} (${rio.cm.length} días); ONI: ${oni.length} trimestres; inundaciones: ${readdirSync(inu).length} archivos`)
