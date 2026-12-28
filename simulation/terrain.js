// EXP-0005. All randomness is supplied by a sealed batch. No coordinate sampler.
import { worldPoint, worldNeighbors } from '@myaiworld/protocol'
import { channel } from './terrain-water.js'

// Pad the vertex domain so an east step can never wrap onto the next row.
const stride = 1048579
const offsets = [0, 1, stride, stride + 1]
const sides = [-1, 1, -stride, stride]
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const div = (v, n) => Math.trunc(v / n)
const vertex = ({ x, z }) => z * stride + x

// Only vertices touching the approved cells can be created. Solve the closest
// layer first, then smooth the new layer twice along its shared boundary.
function extend(known, points, draws, limit, normalize) {
  const pending = new Map()
  for (const [id, p] of points) {
    const r = draws.get(id)
    for (let i = 0; i < 4; i++) {
      const k = vertex(p) + offsets[i]
      if (!known.has(k) && !pending.has(k)) {
        pending.set(k, { shock: r[4 + i] - 128, detail: r[8 + i] - 128 })
      }
    }
  }
  const next = new Map()
  const get = (k) => next.get(k) ?? known.get(k)
  let work = 0
  while (pending.size) {
    const layer = []
    for (const [k, noise] of pending) {
      if (++work > limit) throw Error('BUDGET')
      let n = 0,
        sum = 0,
        drift = 0
      for (const d of sides) {
        const a = get(k + d)
        if (!a) continue
        n++
        sum += a.h
        drift += a.drift
      }
      if (n) layer.push({ k, base: div(sum, n), prior: div(drift, n), ...noise })
    }
    if (!layer.length) throw Error('NO_ANCHOR')
    for (const p of layer) {
      pending.delete(p.k)
      const impulse = p.shock >= 126 || p.shock < -126 ? p.shock : div(p.shock, 17)
      const drift = clamp(div(p.prior * 8, 10) + impulse, -115, 115)
      next.set(p.k, { h: p.base + drift, drift })
    }
    for (let pass = 0; pass < 2; pass++) {
      const updates = []
      for (const p of layer) {
        const current = next.get(p.k)
        let h = current.h * 2,
          drift = current.drift * 2,
          n = 2
        for (const d of sides) {
          const q = next.get(p.k + d)
          if (q) {
            h += q.h
            drift += q.drift
            n++
          }
        }
        // When a step exposes just one vertex, there are no simultaneous
        // peers to average its innovation with. Limit the unshared impulse.
        if (normalize && n === 2 && !pass) {
          h = p.base * 2 + Math.round(((h - p.base * 2) * 62) / 100)
          drift = p.prior * 2 + Math.round(((drift - p.prior * 2) * 62) / 100)
        }
        const trend = Math.round(drift / n)
        // A weak pull toward lowlands keeps long open fronts from drifting away.
        const target = Math.round(h / n)
        const correction = pass ? div(41 - target, 19) + div(p.detail, 48) : 0
        updates.push({ h: clamp(target + correction, -600, 4200), drift: trend })
      }
      for (let i = 0; i < layer.length; i++) next.set(layer[i].k, updates[i])
    }
  }
  return { next, work }
}

function habitat(cornersDm, near, r, z, due, cutLimit) {
  const heightDm = cornersDm.reduce((a, b) => a + b, 0) >> 2
  const reliefDm = Math.max(...cornersDm) - Math.min(...cornersDm)
  let ports = 0,
    n = 0,
    humid = 0,
    mineral = 0
  const exits = []
  for (let d = 0; d < 4; d++) {
    const q = near[d]
    if (q === null) continue
    if (!q) {
      exits.push(d)
      continue
    }
    ports |= ((q.ports >> (d ^ 1)) & 1) << d
    humid += q.moisture
    mineral += q.vein
    n++
  }
  // A river exits through an uncommitted edge, or ends in a lake or sea.
  let water = due ? 2 : heightDm <= 0 ? 1 : 0
  let flow
  if (cutLimit !== undefined) {
    const result = channel(cornersDm, heightDm, near, ports, exits, r, due, cutLimit)
    water = result.water
    ports = result.ports
    flow = result.flow
  } else if (!water && (ports || r[12] < 2)) {
    if (!exits.length || r[13] < 25) water = 2
    else {
      const straight = exits.find((d) => ports & (1 << (d ^ 1)))
      const out = straight !== undefined && r[14] < 170 ? straight : exits[r[15] % exits.length]
      ports |= 1 << out
      water = 3
    }
  }
  const mixed = cornersDm.some((v) => (water ? v > 0 : v <= 0))
  const terrain = water
    ? 1 - water
    : reliefDm > 40
      ? 4
      : mixed || reliefDm > 12
        ? 3
        : heightDm >= 1000
          ? 2
          : 1
  const moisture = clamp(
    div(3 * humid, 4 * Math.max(n, 1)) + 2 * (r[16] - 128) + (water ? 350 : 0),
    -1024,
    1023,
  )
  const vein = clamp(
    div(3 * mineral, 4 * Math.max(n, 1)) + 3 * (r[17] - 128) + (reliefDm > 28 ? 180 : 0),
    -1024,
    1023,
  )
  const lat = clamp(Math.floor((81920 - z) / 2048), -10, 80)
  const cold = (lat - 35) * 12 + div(Math.max(0, heightDm), 6)
  const family = water || cold > 620 ? 0 : r[18] < div(cold + 260, 3) ? 1 : 2
  const forest = family
    ? clamp(180 + moisture + (r[19] - 128) * 3 - div(Math.max(0, cold), 2), -1024, 1023)
    : -1024
  const wood = water
    ? 0
    : div(clamp(forest + 850 - reliefDm * 6, 0, 1600) * (10 + (r[2] % 24)), 1600)
  const ore =
    water && vein < 600
      ? 0
      : div(clamp(vein + 720 + reliefDm * 4, 0, 1600) * (1 + (r[3] % 20)), 1600)
  return {
    cornersDm,
    heightDm,
    reliefDm,
    water,
    mixed,
    terrain,
    forest,
    vein,
    ports,
    ...(flow ? { flow } : {}),
    family,
    moisture,
    initial: [wood, ore],
    sale: terrain > 0 && r[1] >= 36,
  }
}

// The initial snapshot may include v4 cells. Carry the original remaining
// balances and freshwater progress along with it. New momentum starts at zero.
export function candidate(snapshot, sites, stock, limit = 16384, normalize = true, cutLimit) {
  if (cutLimit !== undefined && (!Number.isSafeInteger(cutLimit) || cutLimit < 1))
    throw Error('CUT_LIMIT')
  sites = structuredClone(sites)
  const cells = new Map(),
    vertices = new Map()
  let dry = sites.map((s) => s.dry ?? 0),
    balance = [...stock]
  for (const [id, row] of snapshot) {
    const p = worldPoint(id)
    for (let i = 0; i < 4; i++) {
      const k = vertex(p) + offsets[i],
        h = row.cornersDm[i]
      if (vertices.has(k) && vertices.get(k).h !== h) throw Error('BROKEN_VERTEX')
      vertices.set(k, { h, drift: 0 })
    }
    cells.set(id, structuredClone(row))
  }
  function batch(draws) {
    if (!draws.size || draws.size > 64) throw Error('CAPACITY')
    const points = new Map()
    for (const id of [...draws.keys()].sort((a, b) => a - b)) {
      if (cells.has(id) || !(draws.get(id) instanceof Uint8Array) || draws.get(id).length !== 32)
        throw Error('DRAW')
      points.set(id, { ...worldPoint(id), neighbors: worldNeighbors(id) })
    }
    const reached = new Set()
    for (const [id, p] of points) if (p.neighbors.some((n) => cells.has(n))) reached.add(id)
    for (const id of reached)
      for (const j of points.get(id).neighbors) if (points.has(j)) reached.add(j)
    if (reached.size !== draws.size) throw Error('DISCONNECTED')
    const { next, work } = extend(vertices, points, draws, limit, normalize)
    const pending = new Map(),
      funds = [...balance],
      progress = [...dry]
    for (const [id, p] of points) {
      const corners = offsets.map((d) => (vertices.get(vertex(p) + d) ?? next.get(vertex(p) + d)).h)
      const near = p.neighbors.map((j) => (j === -1 ? null : (cells.get(j) ?? pending.get(j))))
      const eligible = []
      for (let i = 0; i < sites.length; i++) {
        const s = sites[i]
        if (progress[i] < 64 && Math.abs(s.x - p.x) + Math.abs(s.z - p.z) <= 64) eligible.push(i)
      }
      const row = habitat(
        corners,
        near,
        draws.get(id),
        p.z,
        eligible.some((i) => progress[i] === 63),
        cutLimit,
      )
      for (const i of eligible) progress[i] = row.water >= 2 ? 64 : progress[i] + 1
      for (let i = 0; i < 2; i++) {
        row.initial[i] = Math.min(funds[i], row.initial[i])
        funds[i] -= row.initial[i]
      }
      pending.set(id, row)
    }
    for (const [k, v] of next) vertices.set(k, v)
    for (const [id, row] of pending) cells.set(id, row)
    balance = funds
    dry = progress
    return { rows: structuredClone(pending), work }
  }
  return { batch, read: (id) => structuredClone(cells.get(id)), remaining: () => [...balance] }
}
