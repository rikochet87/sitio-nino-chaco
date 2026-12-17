// Máximo anual del Paraná en Barranqueras, 1906 a hoy, coloreado por la fase de El Niño
import { BARRANQUERAS, FASES, fase, num, fechaLarga, type Anio } from './datos'

const NS = 'http://www.w3.org/2000/svg'
const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}

export function lineaDeTiempo(cont: HTMLElement, anios: Anio[], alElegir: (a: Anio) => void) {
  const W = 1200, H = 190, m = { l: 34, r: 8, t: 12, b: 22 }
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Altura máxima anual del río Paraná en Barranqueras' })
  const maxM = 9.5
  const x = (i: number) => m.l + (i * (W - m.l - m.r)) / anios.length
  const y = (v: number) => m.t + (1 - Math.max(0, v) / maxM) * (H - m.t - m.b)
  const bw = Math.max(1, (W - m.l - m.r) / anios.length - 1.5)

  for (const v of [0, 2, 4, 6, 8]) {
    svg.append(el('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: 'grilla' }))
    const t = el('text', { x: m.l - 6, y: y(v) + 4, class: 'eje', 'text-anchor': 'end' }); t.textContent = `${v} m`; svg.append(t)
  }
  for (const [v, nombre] of [[BARRANQUERAS.evacuacion, 'evacuación 6,5 m']] as const) {
    svg.append(el('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: 'umbral' }))
    const t = el('text', { x: W - m.r - 4, y: y(v) - 4, class: 'eje umbral-texto', 'text-anchor': 'end' }); t.textContent = nombre; svg.append(t)
  }

  const barras: SVGRectElement[] = []
  anios.forEach((a, i) => {
    const r = el('rect', {
      x: x(i), y: y(a.maxM), width: bw, height: Math.max(1, y(0) - y(a.maxM)),
      fill: FASES[fase(a.oni)].color, class: 'barra' + (a.completo ? '' : ' incompleto'), tabindex: 0,
    })
    const tt = el('title', {})
    tt.textContent = `${a.anio - 1}/${String(a.anio).slice(2)}: ${num(a.maxM)} m el ${fechaLarga(a.fecha)}` +
      (a.oni == null ? '' : ` · ONI ${num(a.oni, 1)}`) + (a.completo ? '' : ' · año incompleto')
    r.append(tt)
    const elegir = () => { barras.forEach(b => b.classList.remove('elegida')); r.classList.add('elegida'); alElegir(a) }
    r.addEventListener('click', elegir)
    r.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); elegir() } })
    svg.append(r)
    barras.push(r)
    if (a.anio % 10 === 0) {
      const t = el('text', { x: x(i) + bw / 2, y: H - 6, class: 'eje', 'text-anchor': 'middle' }); t.textContent = String(a.anio); svg.append(t)
    }
  })
  cont.replaceChildren(svg)

  return {
    elegir(anio: number) {
      const i = anios.findIndex(a => a.anio === anio)
      if (i >= 0) barras[i].dispatchEvent(new Event('click'))
    },
  }
}
