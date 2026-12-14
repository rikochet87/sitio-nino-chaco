// Dibuja, sobre la grilla de cotas de la APA, el terreno que queda debajo del
// nivel del río para una altura dada en Barranqueras. Es un cálculo de
// "bañera": no sigue el camino del agua ni el tiempo que tarda en llegar.
// Adentro del recinto defendido se pinta aparte: la defensa lo protege mientras
// el río no pase su coronamiento.
import { BARRANQUERAS, type TerrenoMeta } from './datos'

export interface Agua {
  canvas: HTMLCanvasElement
  esquinas: [[number, number], [number, number], [number, number], [number, number]]
  dibujar: (alturaM: number) => { bajoKm2: number; protegidoKm2: number }
}

export function crearAgua(meta: TerrenoMeta, cm: Int16Array, recinto: number[][] | null): Agua {
  const { cols, filas, oeste, norte, dLng, dLat, sinDato, celdaM } = meta
  const canvas = document.createElement('canvas')
  canvas.width = cols
  canvas.height = filas
  const ctx = canvas.getContext('2d')!

  // Máscara del recinto: se rellena el anillo en coordenadas de la grilla
  const dentro = new Uint8Array(cols * filas)
  if (recinto) {
    const m = document.createElement('canvas')
    m.width = cols; m.height = filas
    const mc = m.getContext('2d')!
    mc.beginPath()
    recinto.forEach(([lng, lat], i) => {
      const x = (lng - oeste) / dLng, y = (norte - lat) / dLat
      if (i === 0) mc.moveTo(x, y); else mc.lineTo(x, y)
    })
    mc.closePath()
    mc.fill()
    const px = mc.getImageData(0, 0, cols, filas).data
    for (let i = 0; i < dentro.length; i++) dentro[i] = px[i * 4 + 3] > 127 ? 1 : 0
  }

  const img = ctx.createImageData(cols, filas)
  const celdaKm2 = (celdaM * celdaM) / 1e6
  const coronamientoIgn = 53.5 - 0.55 // MOP 53,50 en Vilelas; MOP = IGN + 0,55 en Barranqueras

  function dibujar(alturaM: number) {
    const nivel = (BARRANQUERAS.ceroIgn + alturaM) * 100
    const defensaSuperada = BARRANQUERAS.ceroIgn + alturaM > coronamientoIgn
    const d = img.data
    let bajo = 0, protegido = 0
    for (let i = 0; i < cm.length; i++) {
      const z = cm[i], o = i * 4
      if (z === sinDato || z >= nivel) { d[o + 3] = 0; continue }
      const prof = Math.min(1, (nivel - z) / 300) // a 3 m de agua, color pleno
      if (dentro[i] && !defensaSuperada) {
        protegido++
        d[o] = 255; d[o + 1] = 170; d[o + 2] = 60; d[o + 3] = 110
      } else {
        bajo++
        d[o] = 40 - 30 * prof; d[o + 1] = 140 - 70 * prof; d[o + 2] = 235; d[o + 3] = 120 + 110 * prof
      }
    }
    ctx.putImageData(img, 0, 0)
    return { bajoKm2: bajo * celdaKm2, protegidoKm2: protegido * celdaKm2 }
  }

  const este = oeste + cols * dLng, sur = norte - filas * dLat
  return { canvas, esquinas: [[oeste, norte], [este, norte], [este, sur], [oeste, sur]], dibujar }
}
