import assert from 'node:assert/strict'
import { worldId, worldNeighbors } from '@myaiworld/protocol'
import { origin, rings, stream } from './terrain-run.js'
import { candidate } from './terrain.js'
import { sill } from './terrain-water.js'
import { compareTiming } from './terrain-timing.js'

// A directed edge follows the outlet recorded by the older of the two cells.
// The control has only ports, so recover this orientation from issuance order.
export function trace(rows, limit) {
  const next = new Map(),
    inlet = new Set()
  const terminal = new Map()
  const stats = {
    rivers: 0,
    links: 0,
    uphillGround: 0,
    rises: 0,
    broken: 0,
    cycles: 0,
    sea: 0,
    lake: 0,
    open: 0,
    sourcePools: 0,
    lip: 0,
    blocked: 0,
    enclosed: 0,
    spring: 0,
    overLimit: 0,
    sources: 0,
    toSea: 0,
    toLake: 0,
    toLip: 0,
    toOpen: 0,
    totalLength: 0,
    maxLength: 0,
    maxCut: 0,
    merges: 0,
  }
  const known = new Set()
  const checked = limit !== undefined
  function cut(depth) {
    stats.maxCut = Math.max(stats.maxCut, depth)
    if (depth > limit || depth < 1) stats.overLimit++
  }
  for (const [id, row] of rows) {
    known.add(id)
    const flow = row.flow
    const neighbors = worldNeighbors(id)
    if (checked && row.water) {
      assert.ok(flow)
      if (flow.kind === 'sea') assert.equal(flow.level, 0)
      else if (flow.kind !== 'lip') {
        assert.equal(flow.level - flow.bed, 1)
        cut(row.heightDm - flow.bed)
      }
      if (!flow.incoming.length && ['blocked', 'enclosed'].includes(flow.kind)) stats.sourcePools++
      if (flow.incoming.length > 1 && flow.kind !== 'lip') stats.merges++
      for (const p of flow.incoming) {
        const upstream = rows.get(neighbors[p.side])?.flow?.out
        if (
          !upstream ||
          upstream.side !== (p.side ^ 1) ||
          upstream.level !== p.level ||
          upstream.bed !== p.bed
        )
          stats.broken++
        if (flow.level !== null && flow.level > p.level) stats.rises++
      }
    }
    let count = 0
    for (let d = 0; d < 4; d++) {
      const j = neighbors[d],
        q = rows.get(j)
      if (!(row.ports & (1 << d))) continue
      if (q && !(q.ports & (1 << (d ^ 1)))) stats.broken++
      if (known.has(j)) continue
      assert.equal(row.water, 3)
      count++
      if (checked) {
        assert.equal(flow.out.side, d)
        assert.equal(flow.out.level - flow.out.bed, 1)
        assert.ok(flow.out.level >= 0)
        cut(sill(row.cornersDm, d) - flow.out.bed)
        if (flow.level - flow.out.level < 1) stats.rises++
        if (q && !q.flow?.incoming.some((p) => p.side === (d ^ 1) && p.level === flow.out.level))
          stats.broken++
      }
      if (!q) {
        stats.open++
        terminal.set(id, 'toOpen')
      } else if (q.water === 1) {
        stats.sea++
        terminal.set(id, 'toSea')
      } else if (q.water === 2) {
        stats.lake++
        terminal.set(id, q.flow?.kind === 'lip' ? 'toLip' : 'toLake')
        if (checked) stats[q.flow.kind]++
      } else {
        assert.equal(q.water, 3)
        stats.links++
        if (q.heightDm > row.heightDm) stats.uphillGround++
        next.set(id, j)
        inlet.add(j)
      }
    }
    if (row.water === 3) stats.rivers++
    assert.equal(count, Number(row.water === 3))
  }
  const lengths = new Map()
  for (const [id, p] of rows) {
    if (p.water !== 3 || lengths.has(id)) continue
    const seen = new Set(),
      path = []
    let k = id
    while (k !== undefined && !lengths.has(k)) {
      if (seen.has(k)) {
        stats.cycles++
        break
      }
      seen.add(k)
      path.push(k)
      k = next.get(k)
    }
    let length = lengths.get(k) ?? 0
    while (path.length) {
      const cell = path.pop()
      if (k !== undefined) terminal.set(cell, terminal.get(k))
      lengths.set(cell, ++length)
      k = cell
    }
  }
  for (const [id, length] of lengths) {
    if (inlet.has(id)) continue
    stats.sources++
    if (terminal.has(id)) stats[terminal.get(id)]++
    stats.totalLength += length
    stats.maxLength = Math.max(length, stats.maxLength)
  }
  assert.equal(stats.rivers, stats.links + stats.lake + stats.sea + stats.open)
  if (!stats.cycles)
    assert.equal(stats.sources, stats.toSea + stats.toLake + stats.toOpen + stats.toLip)
  if (!checked)
    for (const k of [
      'rises',
      'overLimit',
      'maxCut',
      'toLip',
      'lip',
      'blocked',
      'spring',
      'enclosed',
      'sourcePools',
      'merges',
    ])
      stats[k] = null
  return stats
}

export function drainage(index, seed, batchSize, limits = [undefined, 1, 5, 10, 20]) {
  const size = 64
  const site = { x: 0, z: [0, -100000, 81920, 100000][Math.floor(index / 4) % 4] }
  const draw = stream(seed + index)
  const { old, start } = origin(draw, site, [size * size * 16, size * size * 8])
  const balance = old.remaining()
  const models = limits.map((limit) => ({
    limit,
    world: candidate(start, [site], balance, 16384, true, limit),
    rows: new Map(start),
    stock: [...balance],
  }))
  let round = 0
  for (const group of rings(size, index % 4, batchSize)) {
    if (round++ === 0) continue
    const input = draw(
      group.map((i) => worldId((i % size) - 32, site.z + Math.floor(i / size) - 32)),
    )
    for (const m of models) {
      try {
        const { rows } = m.world.batch(input)
        for (const [id, p] of rows) {
          if (m !== models[0]) {
            const ref = models[0].rows.get(id)
            for (let i = 0; i < 4; i++) assert.equal(p.cornersDm[i], ref.cornersDm[i])
          }
          if (p.water) assert.equal(p.initial[0], 0)
          for (let j = 0; j < 2; j++) m.stock[j] -= p.initial[j]
          m.rows.set(id, p)
        }
      } catch (cause) {
        throw Error(JSON.stringify({ index, seed, batchSize, round, limit: m.limit }), { cause })
      }
    }
  }
  return models.map((m) => {
    assert.equal(m.rows.size, size * size)
    assert.deepEqual(m.world.remaining(), m.stock)
    assert.ok(m.stock.every((v) => v >= 0))
    return trace(m.rows, m.limit)
  })
}

export function evaluate(seed, batchSize, count = 64) {
  const limits = [undefined, 1, 5, 10, 20]
  const cases = Array.from({ length: count }, (_, i) => drainage(i, seed, batchSize, limits))
  const summary = limits.map((limit, j) => {
    const results = cases.map((r) => r[j])
    const totals = {}
    for (const key in results[0]) {
      if (results[0][key] === null) {
        totals[key] = null
        continue
      }
      const values = results.map((p) => p[key])
      totals[key] = key.startsWith('max') ? Math.max(...values) : values.reduce((a, b) => a + b)
    }
    const lengths = results.map((p) => p.totalLength / Math.max(1, p.sources))
    return {
      seed,
      batchSize,
      limit: limit ?? null,
      ...totals,
      meanLength: totals.totalLength / totals.sources,
      shortestWindow: lengths.indexOf(Math.min(...lengths)),
    }
  })
  return { summary, cases }
}
if (import.meta.main && process.argv.includes('--report')) {
  const water = [900000, 910000].flatMap((seed) => [20, 1].map((size) => evaluate(seed, size)))
  console.log(JSON.stringify({ timing: compareTiming(), water }))
} else if (import.meta.main) {
  const seed = process.argv.includes('--holdout') ? 910000 : 900000
  const batchSize = process.argv.includes('--single') ? 1 : 20
  console.log(JSON.stringify(evaluate(seed, batchSize)))
}
