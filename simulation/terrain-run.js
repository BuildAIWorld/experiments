import assert from 'node:assert/strict'
import { cpus } from 'node:os'
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { replayReveals } from '@myaiworld/game-core'
import { worldId, worldPoint } from '@myaiworld/protocol'
import { candidate } from './terrain.js'

// Deterministic test vectors only. This stream never enters either generator.
export function stream(seed) {
  let state = seed >>> 0
  return (ids) => {
    const out = new Map()
    for (const id of ids) {
      const r = new Uint8Array(32)
      for (let j = 0; j < 32; j += 4) {
        state = (state + 0x9e3779b9) >>> 0
        let v = state
        v = Math.imul(v ^ (v >>> 16), 0x21f0aaad)
        v = Math.imul(v ^ (v >>> 15), 0x735a2d97)
        v ^= v >>> 15
        for (let k = 0; k < 4; k++) r[j + k] = v >>> (8 * k)
      }
      out.set(id, r)
    }
    return out
  }
}

// A rotating spiral yields identical eligible batches for both algorithms.
export function* rings(size, rotation, batchSize = 20) {
  let x = 0,
    z = 0,
    n = 1
  const order = [(size / 2) * (size + 1)]
  const lo = -Math.floor(size / 2),
    hi = lo + size
  for (let d = rotation; order.length < size * size; d++) {
    for (let step = 0; step < n; step++) {
      x += [1, 0, -1, 0][d % 4]
      z += [0, 1, 0, -1][d % 4]
      if (x >= lo && x < hi && z >= lo && z < hi) order.push((z - lo) * size + x - lo)
    }
    if ((d - rotation) % 2) n++
  }
  yield order.slice(0, 9)
  for (let i = 9; i < order.length; i += batchSize) yield order.slice(i, i + batchSize)
}

export function origin(draw, site = { x: 0, z: 0 }, stock = [16000000, 8000000], normalize = true) {
  const ids = []
  for (let z = -1; z <= 1; z++)
    for (let x = -1; x <= 1; x++) ids.push(worldId(site.x + x, site.z + z))
  const old = replayReveals([worldId(site.x, site.z)], stock)
  const start = old.batch(draw(ids), true)
  const fresh = candidate(start, [site], old.remaining(), 16384, normalize)
  return { old, start, fresh }
}

const category = (p) => (p.terrain <= 0 ? 0 : p.terrain <= 2 ? 1 : p.terrain - 1)
function record(size, stock) {
  const n = size * size,
    types = new Uint8Array(n),
    ports = new Uint8Array(n),
    water = new Uint8Array(n)
  const heights = new Int16Array((size + 1) ** 2).fill(-32768)
  const sums = [0, 0]
  let freshwater = false,
    eligible = 0
  function add(i, p, genesis) {
    const x = i % size,
      z = Math.floor(i / size)
    types[i] = category(p)
    water[i] = p.water
    ports[i] = p.ports
    if (!genesis && Math.abs(x - size / 2) + Math.abs(z - size / 2) <= 64 && !freshwater) {
      eligible++
      freshwater = p.water >= 2
      if (eligible >= 64 && !freshwater) throw Error('FRESHWATER')
    }
    for (let c = 0; c < 4; c++) {
      const k = (z + (c >> 1)) * (size + 1) + x + (c & 1)
      if (heights[k] !== -32768 && heights[k] !== p.cornersDm[c]) throw Error('SEAM')
      heights[k] = p.cornersDm[c]
    }
    for (let j = 0; j < 2; j++) sums[j] += p.initial[j]
    if (p.water && (p.family || p.initial[0])) throw Error('WATER_FOREST')
  }
  function finish(remaining) {
    assert.deepEqual(
      remaining.map((x, j) => x + sums[j]),
      stock,
    )
    let lone = 0,
      coast = 0,
      plainMax = 0,
      ridgeEdges = 0,
      rivers = 0,
      riverEdges = 0,
      horiz = 0,
      vert = 0
    const counts = [0, 0, 0, 0],
      visited = new Uint8Array(n),
      queue = new Uint32Array(n)
    const steps = [-1, 1, -size, size]
    function valid(i, d) {
      return d === 0
        ? i % size > 0
        : d === 1
          ? i % size < size - 1
          : d === 2
            ? i >= size
            : i < n - size
    }
    for (let i = 0; i < n; i++) {
      counts[types[i]]++
      if (water[i] === 3) rivers++
      let same = 0
      for (let d = 0; d < 4; d++) {
        if (!valid(i, d)) continue
        const j = i + steps[d]
        if (((ports[i] >> d) & 1) !== ((ports[j] >> (d ^ 1)) & 1)) throw Error('PORT')
        if (types[i] === types[j]) same++
        if (!(d & 1)) continue
        if (!types[i] !== !types[j]) coast++
        if (types[i] !== types[j]) {
          if (d === 1) horiz++
          else vert++
        }
        if (types[i] >= 2 && types[j] >= 2) ridgeEdges++
        if (water[i] === 3 && water[j] === 3 && ports[i] & (1 << d)) riverEdges++
      }
      if (!same) lone++
      if (types[i] !== 1 || visited[i]) continue
      queue[0] = i
      visited[i] = 1
      let end = 1
      for (let a = 0; a < end; a++)
        for (let d = 0; d < 4; d++) {
          const j = queue[a] + steps[d]
          if (valid(queue[a], d) && !visited[j] && types[j] === 1) {
            queue[end++] = j
            visited[j] = 1
          }
        }
      plainMax = Math.max(plainMax, end)
    }
    return {
      lone: lone / n,
      coast: coast / (2 * size * (size - 1)),
      largest: plainMax / n,
      water: counts[0] / n,
      plain: counts[1] / n,
      slope: counts[2] / n,
      steep: counts[3] / n,
      ridge: ridgeEdges / Math.max(1, 2 * (counts[2] + counts[3])),
      river: riverEdges / Math.max(1, rivers),
      bias: Math.abs(horiz - vert) / (size * (size - 1)),
      fresh: +freshwater,
    }
  }
  return { add, finish, types }
}

export function run(index, size = 64, seed = 5000, show = false, batchSize = 20, normalize = true) {
  const site = { x: 0, z: [0, -100000, 81920, 100000][Math.floor(index / 4) % 4] }
  const stock = [size * size * 16, size * size * 8]
  const draw = stream(seed + index)
  const { old, start, fresh } = origin(draw, site, stock, normalize)
  const a = record(size, stock),
    b = record(size, stock)
  const position = (id) => {
    const { x, z } = worldPoint(id)
    return (z - site.z + size / 2) * size + x + size / 2
  }
  for (const [id, p] of start) {
    a.add(position(id), p, true)
    b.add(position(id), p, true)
  }
  let maxWork = 0,
    round = 0
  const checkpoints = new Map(start)
  for (const group of rings(size, index % 4, batchSize)) {
    if (round++ === 0) continue
    const ids = group.map((i) =>
      worldId((i % size) - size / 2, site.z + Math.floor(i / size) - size / 2),
    )
    const input = draw(ids)
    try {
      const base = old.batch(input)
      const { rows, work } = fresh.batch(input)
      maxWork = Math.max(maxWork, work)
      if (round % 128 === 2) checkpoints.set(ids[0], rows.get(ids[0]))
      for (const [id, p] of base) a.add(position(id), p, false)
      for (const [id, p] of rows) b.add(position(id), p, false)
    } catch (error) {
      throw Error(JSON.stringify({ index, seed, size, round, ids }), { cause: error })
    }
  }
  for (const [id, p] of checkpoints) assert.deepEqual(fresh.read(id), p)
  return {
    index,
    maxWork,
    baseline: a.finish(old.remaining()),
    candidate: b.finish(fresh.remaining()),
    ...(show ? { maps: [a.types, b.types] } : {}),
  }
}

async function sweep(total, size, seed, batchSize, normalize) {
  const results = []
  let next = 0
  await Promise.all(
    Array.from(
      { length: Math.min(4, cpus().length, total) },
      () =>
        new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url))
          function assign() {
            if (next < total) worker.postMessage([next++, size, seed, false, batchSize, normalize])
            else worker.terminate().then(resolve, reject)
          }
          worker.on('message', (row) => {
            results[row.index] = row
            assign()
          })
          worker.on('error', reject)
          assign()
        }),
    ),
  )
  return results
}

if (!isMainThread) parentPort.on('message', (args) => parentPort.postMessage(run(...args)))
else if (import.meta.main) {
  const full = process.argv.includes('--full')
  const normalize = !process.argv.includes('--initial')
  const batchSize = process.argv.includes('--single') ? 1 : 20
  const validation = process.argv.includes('--validate')
  if (validation && full) throw Error('Select --full or --validate')
  const size = full ? 256 : 64,
    seed = full ? (normalize ? 800000 : 700000) : validation ? 900000 : 5000
  const started = performance.now()
  const results = await sweep(full ? 512 : validation ? 64 : 16, size, seed, batchSize, normalize)
  const mean = {}
  for (const key of ['baseline', 'candidate']) {
    mean[key] = {}
    for (const metric in results[0][key]) {
      mean[key][metric] = results.reduce((s, v) => s + v[key][metric], 0) / results.length
    }
  }
  console.log(
    JSON.stringify({
      size,
      seed,
      batchSize,
      normalize,
      ms: performance.now() - started,
      mean,
      maxWork: Math.max(...results.map((v) => v.maxWork)),
      results,
    }),
  )
}
