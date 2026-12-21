import { drawRelief } from '../../../assets/system/maps/sandboxRelief.js'
import { N, explored, elevation, type, hash } from './world.js'
const canvas = document.querySelector('#model'),
  ctx = canvas.getContext('2d')
let angle = 0.56,
  tiles = []
const cache = new Map()
export function clear() {
  cache.clear()
}
export function build(i) {
  if (!cache.has(i)) {
    const area = []
    for (let z = -4; z <= 4; z++)
      for (let x = -4; x <= 4; x++) {
        const k = i + z * N + x
        if (x * x + z * z > 20 || !explored[k]) continue
        const h = elevation[k],
          t = type(h)
        area.push({ x, z, k, t, y: t < 2 ? 0 : 0.12 + Math.round((h - 0.39) * 14) * 0.24 })
      }
    if (cache.size >= 24) cache.delete(cache.keys().next().value)
    cache.set(i, area)
  }
  tiles = cache.get(i)
  draw()
  return tiles.length
}
// Orthographic projection of local solid columns, with back faces culled.
function draw() {
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const depth = (x, z) => x * s + z * c
  const span = Math.max(...tiles.map(({ x, z }) => Math.hypot(x, z)))
  const unit = 300 / (span + 1.15)
  const project = ([x, y, z]) => [
    (x * c - z * s) * unit + 360,
    (depth(x, z) * 0.51 - y * 0.86) * unit + 269,
  ]
  const polygon = (points, color) => {
    ctx.beginPath()
    points.forEach((p, i) => (i ? ctx.lineTo(...project(p)) : ctx.moveTo(...project(p))))
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()
  }
  ctx.clearRect(0, 0, 720, 510)
  drawRelief(ctx, tiles, { polygon, project, unit, depth, c, s, hash })
}
let last
canvas.onpointerdown = (e) => {
  last = e.clientX
  canvas.setPointerCapture(e.pointerId)
}
canvas.onpointermove = (e) => {
  if (canvas.hasPointerCapture(e.pointerId)) {
    angle += (e.clientX - last) * 0.014
    last = e.clientX
    draw()
  }
}
