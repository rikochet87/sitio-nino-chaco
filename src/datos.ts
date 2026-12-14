// Carga y cálculos sobre los datos de public/datos (ver scripts/preparar-datos.mjs)

const BASE = import.meta.env.BASE_URL + 'datos/'

export interface Rio { fuente: string; variable: string; desde: string; hasta: string; cm: (number | null)[] }
export interface Oni { fuente: string; url: string; desde: string; centesimas: number[] }

export interface Capa {
  id: string; grupo: 'base' | 'rio' | 'observada' | 'defensa' | 'combinada' | 'lluvia'
  titulo: string; fecha?: string; alturaM?: number; sensor: string; criterio: string
  nota: string | null; km2?: number; urbanoKm2?: number; vistoPct?: number
}
export interface Indice {
  generado: string
  capas: Capa[]
  defensas: { id: string; nombre: string; coronamientoMop: number; lineas: number[][][] }[]
  recintos: { id: string; nombre: string; areaKm2: number; anillo: number[][] }[]
  terraplenes: { id: string; nombre: string; nota: string; lineas: number[][][] }[]
  valle: { nombre: string; poligonos: number[][][][] }
  referencias: { id: string; nombre: string; lineas: number[][][] }[]
}
export interface TerrenoMeta {
  titulo: string; fuente: string; archivo: string; sinDato: number
  oeste: number; norte: number; dLng: number; dLat: number; cols: number; filas: number
  celdaM: number; cotaMin: number; cotaMax: number
}

const json = async <T>(f: string): Promise<T> => {
  const r = await fetch(BASE + f)
  if (!r.ok) throw new Error(`no se pudo leer ${f}: ${r.status}`)
  return r.json()
}

export const cargarRio = () => json<Rio>('barranqueras.json')
export const cargarOni = () => json<Oni>('oni.json')
export const cargarIndice = () => json<Indice>('inundaciones/indice.json')
export const cargarCapa = (id: string) => json<{ id: string; coordinates: number[][][][] }>(`inundaciones/${id}.json`)

/** La grilla de cotas viene como PNG: cada celda es un Int16 en cm, rojo el byte alto y verde el bajo */
export async function cargarTerreno(): Promise<{ meta: TerrenoMeta; cm: Int16Array }> {
  const meta = await json<TerrenoMeta>('inundaciones/terreno-apa.json')
  const blob = await (await fetch(BASE + 'inundaciones/' + meta.archivo)).blob()
  // Sin conversión de color ni alfa premultiplicado: los bytes tienen que llegar intactos
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const c = document.createElement('canvas')
  c.width = bmp.width; c.height = bmp.height
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0)
  const px = ctx.getImageData(0, 0, c.width, c.height).data
  if (c.width !== meta.cols || c.height !== meta.filas) throw new Error('la grilla del terreno no coincide con su índice')
  const cm = new Int16Array(meta.cols * meta.filas)
  for (let i = 0; i < cm.length; i++) cm[i] = (px[i * 4] << 8) | px[i * 4 + 1]
  return { meta, cm }
}

// ── Escala de Barranqueras (INA). Cero en cota IGN 41,25 (ver sig-vial-chaco, src/lib/ina.ts) ──
export const BARRANQUERAS = { ceroIgn: 41.25, alerta: 6, evacuacion: 6.5 }

const DIA = 864e5
const t = (f: string) => Date.parse(f + 'T00:00:00Z')
export const fechaDeIndice = (desde: string, i: number) => new Date(t(desde) + i * DIA).toISOString().slice(0, 10)

/** Año hidrológico: de septiembre a agosto, nombrado por el año en que termina */
export interface Anio { anio: number; maxM: number; fecha: string; completo: boolean; oni: number | null }

export function maximosAnuales(rio: Rio, oni: Oni): Anio[] {
  const m = new Map<number, { max: number; i: number; n: number }>()
  const t0 = t(rio.desde)
  rio.cm.forEach((v, i) => {
    if (v == null) return
    const d = new Date(t0 + i * DIA)
    const h = d.getUTCMonth() >= 8 ? d.getUTCFullYear() + 1 : d.getUTCFullYear()
    const a = m.get(h) ?? { max: -1e9, i: 0, n: 0 }
    if (v > a.max) { a.max = v; a.i = i }
    a.n++
    m.set(h, a)
  })
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([anio, a]) => {
    const fecha = fechaDeIndice(rio.desde, a.i)
    return { anio, maxM: a.max / 100, fecha, completo: a.n >= 330, oni: oniPrevio(oni, fecha) }
  })
}

/** ONI de un mes (aaaa-mm), en °C */
export function oniDelMes(oni: Oni, mes: string): number | null {
  const [y0, m0] = oni.desde.split('-').map(Number)
  const [y, m] = mes.split('-').map(Number)
  const i = (y - y0) * 12 + (m - m0)
  const v = oni.centesimas[i]
  return v == null ? null : v / 100
}

/**
 * El ONI más extremo de los nueve meses previos al pico: la crecida llega con
 * retardo. Mismo criterio que sig-vial-chaco (scripts/inundaciones/crecidas-clima.mjs).
 */
export function oniPrevio(oni: Oni, fecha: string): number | null {
  let y = +fecha.slice(0, 4), m = +fecha.slice(5, 7)
  let max = -9, min = 9
  for (let k = 0; k < 9; k++) {
    const v = oniDelMes(oni, `${y}-${String(m).padStart(2, '0')}`)
    if (v != null) { max = Math.max(max, v); min = Math.min(min, v) }
    if (--m === 0) { m = 12; y-- }
  }
  if (max === -9) return null
  return Math.abs(max) >= Math.abs(min) ? max : min
}

export type Fase = 'nino-fuerte' | 'nino' | 'neutro' | 'nina' | 'sin-dato'
export const fase = (v: number | null): Fase =>
  v == null ? 'sin-dato' : v >= 1.5 ? 'nino-fuerte' : v >= 0.5 ? 'nino' : v <= -0.5 ? 'nina' : 'neutro'
export const FASES: Record<Fase, { nombre: string; color: string }> = {
  'nino-fuerte': { nombre: 'Niño fuerte (ONI ≥ 1,5)', color: '#e4572e' },
  nino: { nombre: 'Niño (0,5 a 1,5)', color: '#f3a712' },
  neutro: { nombre: 'Neutro', color: '#9aa5b1' },
  nina: { nombre: 'Niña (≤ −0,5)', color: '#4c9be8' },
  'sin-dato': { nombre: 'Antes de 1950 (sin ONI)', color: '#4a5563' },
}

export const num = (v: number, d = 2) => v.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d })
export const fechaLarga = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`
