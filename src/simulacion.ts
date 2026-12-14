// Simulación de inundación por conectividad ("bañera conectada"): con el río a
// una altura dada en Barranqueras, el agua sale del cauce permanente y ocupa
// cada celda más baja que ese nivel a la que se llega por celdas también más
// bajas. La defensa del Gran Resistencia es un muro, salvo donde se abre una
// brecha. No modela tiempo, caudal ni lluvia: es la extensión de equilibrio.
import { BARRANQUERAS } from './datos'

export interface SimMeta {
  fuente: string; desvioSrtmM: number; pctApa: number
  oeste: number; norte: number; dLng: number; dLat: number; cols: number; filas: number
  celdaKm2: number; coronamientoIgn: number; archivo: string
  poblacion: { fuente: string; oeste: number; norte: number; paso: number; cols: number; filas: number; personasX10: number[]; total: number }
  escuelas: { fuente: string; puntos: [number, number, string][] }
}

export const ESCENARIOS = [
  { id: 'r2', nombre: '2 años', alturaM: 5.98, nota: 'Recurrencia de 2 años (APA, estudio de 1993)' },
  { id: 'r10', nombre: '10 años', alturaM: 7.51, nota: 'Recurrencia de 10 años (APA)' },
  { id: 'r50', nombre: '50 años', alturaM: 8.69, nota: 'Recurrencia de 50 años (APA)' },
  { id: 'r100', nombre: '100 años', alturaM: 9.15, nota: 'Recurrencia de 100 años (APA)' },
  { id: 'h1983', nombre: '1983', alturaM: 8.59, nota: 'Máximo del registro, 22/06/1983' },
  { id: 'h2026', nombre: 'Oct. 2026', alturaM: 7.27, nota: 'Último dato del río en este sitio, 22/10/2026' },
]

/** Clases de profundidad, en m, y su color */
export const PROFUNDIDAD = [
  { hasta: 0.5, nombre: 'Menos de 0,5 m', rgb: [140, 200, 255] },
  { hasta: 1, nombre: '0,5 a 1 m', rgb: [70, 150, 245] },
  { hasta: 2, nombre: '1 a 2 m', rgb: [30, 90, 220] },
  { hasta: Infinity, nombre: 'Más de 2 m', rgb: [20, 40, 150] },
]
export const RIESGO = [
  { nombre: 'Bajo', rgb: [255, 230, 120] },
  { nombre: 'Medio', rgb: [255, 160, 60] },
  { nombre: 'Alto', rgb: [235, 80, 50] },
  { nombre: 'Muy alto', rgb: [150, 20, 60] },
]

export interface Resultado {
  alturaM: number; cotaIgn: number; km2: number; km2Recinto: number
  personas: number; personasProfundo: number; escuelas: number[]
  defensaSuperada: boolean
}

export class Simulacion {
  readonly meta: SimMeta
  readonly z: Int16Array
  readonly flags: Uint8Array
  readonly agua: Uint8Array // 1 inundada, 2 cauce permanente, 3 laguna adentro del recinto
  readonly canvasProf: HTMLCanvasElement
  readonly canvasRiesgo: HTMLCanvasElement
  private cola: Int32Array
  private pobIdx: Int32Array
  private escuelaIdx: number[]
  brechas: [number, number][] = []

  constructor(meta: SimMeta, rgba: Uint8ClampedArray) {
    this.meta = meta
    const n = meta.cols * meta.filas
    this.z = new Int16Array(n); this.flags = new Uint8Array(n); this.agua = new Uint8Array(n)
    for (let i = 0; i < n; i++) { this.z[i] = (rgba[i * 4] << 8) | rgba[i * 4 + 1]; this.flags[i] = rgba[i * 4 + 2] }
    this.cola = new Int32Array(n)
    // A qué celda de población cae cada celda de la simulación
    const p = meta.poblacion
    this.pobIdx = new Int32Array(n).fill(-1)
    for (let f = 0; f < meta.filas; f++) for (let c = 0; c < meta.cols; c++) {
      const lng = meta.oeste + (c + 0.5) * meta.dLng, lat = meta.norte - (f + 0.5) * meta.dLat
      const pc = Math.floor((lng - p.oeste) / p.paso), pf = Math.floor((p.norte - lat) / p.paso)
      if (pc >= 0 && pc < p.cols && pf >= 0 && pf < p.filas) this.pobIdx[f * meta.cols + c] = pf * p.cols + pc
    }
    this.escuelaIdx = meta.escuelas.puntos.map(([lng, lat]) => this.celda(lng, lat))
    this.canvasProf = document.createElement('canvas'); this.canvasProf.width = meta.cols; this.canvasProf.height = meta.filas
    this.canvasRiesgo = document.createElement('canvas'); this.canvasRiesgo.width = p.cols; this.canvasRiesgo.height = p.filas
  }

  celda(lng: number, lat: number) {
    const c = Math.floor((lng - this.meta.oeste) / this.meta.dLng), f = Math.floor((this.meta.norte - lat) / this.meta.dLat)
    return c >= 0 && c < this.meta.cols && f >= 0 && f < this.meta.filas ? f * this.meta.cols + c : -1
  }

  get esquinas(): [[number, number], [number, number], [number, number], [number, number]] {
    const { oeste, norte, dLng, dLat, cols, filas } = this.meta
    const e = oeste + cols * dLng, s = norte - filas * dLat
    return [[oeste, norte], [e, norte], [e, s], [oeste, s]]
  }
  get esquinasPob(): [[number, number], [number, number], [number, number], [number, number]] {
    const { oeste, norte, paso, cols, filas } = this.meta.poblacion
    const e = oeste + cols * paso, s = norte - filas * paso
    return [[oeste, norte], [e, norte], [e, s], [oeste, s]]
  }

  /** ¿La celda es parte de la defensa, sin brecha? Una brecha abre 150 m a cada lado */
  private muro(): Uint8Array {
    const { cols, filas, dLng, dLat } = this.meta
    const m = new Uint8Array(cols * filas)
    for (let i = 0; i < m.length; i++) if (this.flags[i] & 4) m[i] = 1
    const rc = Math.ceil(150 / (dLng * 98_700)), rf = Math.ceil(150 / (dLat * 110_570))
    for (const [lng, lat] of this.brechas) {
      const i = this.celda(lng, lat); if (i < 0) continue
      const c0 = i % cols, f0 = Math.floor(i / cols)
      for (let f = Math.max(0, f0 - rf); f <= Math.min(filas - 1, f0 + rf); f++)
        for (let c = Math.max(0, c0 - rc); c <= Math.min(cols - 1, c0 + rc); c++) m[f * cols + c] = 0
    }
    return m
  }

  simular(alturaM: number): Resultado {
    const { cols, filas, celdaKm2, coronamientoIgn } = this.meta
    const cota = BARRANQUERAS.ceroIgn + alturaM, nivel = Math.round(cota * 100)
    const defensaSuperada = cota > coronamientoIgn
    const muro = defensaSuperada ? new Uint8Array(cols * filas) : this.muro()
    const agua = this.agua, z = this.z, fl = this.flags, cola = this.cola
    agua.fill(0)
    let ini = 0, fin = 0
    // El agua sale del cauce permanente de afuera. Las lagunas y el río Negro adentro del
    // recinto están regulados por compuertas y bombeo: no son una entrada del Paraná
    for (let i = 0; i < agua.length; i++) {
      if (!(fl[i] & 2)) continue
      if (fl[i] & 8 && !defensaSuperada) { agua[i] = 3; continue }
      if (!muro[i]) { agua[i] = 2; cola[fin++] = i }
    }
    while (ini < fin) {
      const i = cola[ini++], c = i % cols
      const vec = [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i >= cols ? i - cols : -1, i < (filas - 1) * cols ? i + cols : -1]
      for (const j of vec) {
        if (j < 0 || agua[j] || muro[j] || z[j] >= nivel) continue
        agua[j] = 1; cola[fin++] = j
      }
    }
    // Exposición
    const p = this.meta.poblacion
    const pobKm2 = p.paso * 98.7 * p.paso * 110.57
    const mojadas = new Float32Array(p.cols * p.filas), profundas = new Float32Array(p.cols * p.filas), profMax = new Float32Array(p.cols * p.filas)
    let km2 = 0, km2Recinto = 0
    for (let i = 0; i < agua.length; i++) {
      if (agua[i] !== 1) continue
      km2 += celdaKm2
      if (fl[i] & 8) km2Recinto += celdaKm2
      const k = this.pobIdx[i]; if (k < 0) continue
      const prof = (nivel - z[i]) / 100
      mojadas[k] += celdaKm2
      if (prof > 1) profundas[k] += celdaKm2
      if (prof > profMax[k]) profMax[k] = prof
    }
    let personas = 0, personasProfundo = 0
    for (let k = 0; k < mojadas.length; k++) {
      if (!mojadas[k]) continue
      const gente = p.personasX10[k] / 10
      personas += gente * Math.min(1, mojadas[k] / pobKm2)
      personasProfundo += gente * Math.min(1, profundas[k] / pobKm2)
    }
    this.pintarProfundidad(nivel)
    this.pintarRiesgo(mojadas, profMax, pobKm2)
    const escuelas = this.escuelaIdx.map((i, n) => (i >= 0 && agua[i] === 1 ? n : -1)).filter(n => n >= 0)
    return { alturaM, cotaIgn: cota, km2, km2Recinto, personas, personasProfundo, escuelas, defensaSuperada }
  }

  private pintarProfundidad(nivel: number) {
    const ctx = this.canvasProf.getContext('2d')!
    const img = ctx.createImageData(this.meta.cols, this.meta.filas), d = img.data
    for (let i = 0; i < this.agua.length; i++) {
      if (this.agua[i] !== 1) continue
      const prof = (nivel - this.z[i]) / 100
      const k = PROFUNDIDAD.findIndex(c => prof < c.hasta)
      const [r, g, b] = PROFUNDIDAD[k].rgb
      d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 200
    }
    ctx.putImageData(img, 0, 0)
  }

  /**
   * Riesgo por hectárea: amenaza (profundidad máxima en la celda) con exposición
   * (personas en la parte que se moja). Bajo: suma hasta 3; medio: 4; alto: 5;
   * muy alto: 6 o 7. Sólo donde vive al menos una persona. Es una clasificación simple y explícita, no la de la APA.
   */
  private pintarRiesgo(mojadas: Float32Array, profMax: Float32Array, pobKm2: number) {
    const p = this.meta.poblacion
    const ctx = this.canvasRiesgo.getContext('2d')!
    const img = ctx.createImageData(p.cols, p.filas), d = img.data
    for (let k = 0; k < mojadas.length; k++) {
      if (!mojadas[k]) continue
      const gente = (p.personasX10[k] / 10) * Math.min(1, mojadas[k] / pobKm2)
      // Matriz explícita: amenaza 1 a 4 (profundidad) más exposición 0 a 3 (personas en la parte mojada)
      const amenaza = profMax[k] < 0.5 ? 1 : profMax[k] < 1 ? 2 : profMax[k] < 2 ? 3 : 4
      const expo = gente < 1 ? 0 : gente < 10 ? 1 : gente < 50 ? 2 : 3
      if (expo === 0) continue // riesgo para las personas: sin gente no se pinta
      const suma = amenaza + expo
      const clase = suma <= 3 ? 0 : suma === 4 ? 1 : suma === 5 ? 2 : 3
      const [r, g, b] = RIESGO[clase].rgb
      d[k * 4] = r; d[k * 4 + 1] = g; d[k * 4 + 2] = b; d[k * 4 + 3] = 210
    }
    ctx.putImageData(img, 0, 0)
  }

  /** Coincidencia con una mancha observada, rasterizada sobre la misma grilla (sin contar el cauce permanente) */
  comparar(poligonos: number[][][][]): { iou: number; acierto: number; simKm2: number; obsKm2: number } {
    const { cols, filas, oeste, norte, dLng, dLat, celdaKm2 } = this.meta
    const c = document.createElement('canvas'); c.width = cols; c.height = filas
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.beginPath()
    for (const pol of poligonos) for (const anillo of pol) anillo.forEach(([x, y], i) => {
      const px = (x - oeste) / dLng, py = (norte - y) / dLat
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py)
    })
    ctx.fill('evenodd')
    const o = ctx.getImageData(0, 0, cols, filas).data
    let inter = 0, union = 0, sim = 0, obs = 0
    for (let i = 0; i < this.agua.length; i++) {
      if (this.flags[i] & 2) continue
      const s = this.agua[i] === 1, b = o[i * 4 + 3] > 127
      if (s) sim++; if (b) obs++
      if (s && b) inter++; if (s || b) union++
    }
    return { iou: union ? inter / union : 0, acierto: obs ? inter / obs : 0, simKm2: sim * celdaKm2, obsKm2: obs * celdaKm2 }
  }
}

export async function cargarSimulacion(base: string): Promise<Simulacion> {
  const meta: SimMeta = await (await fetch(base + 'simulacion/indice.json')).json()
  const blob = await (await fetch(base + 'simulacion/' + meta.archivo)).blob()
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0)
  if (bmp.width !== meta.cols || bmp.height !== meta.filas) throw new Error('la grilla de la simulación no coincide con su índice')
  return new Simulacion(meta, ctx.getImageData(0, 0, bmp.width, bmp.height).data)
}
