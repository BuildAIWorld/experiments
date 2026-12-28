// EXP-0008. Use the archive's protocol and game-core, never the old numeric keys.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { worldId, worldPoint, worldNeighbors } from '@myaiworld/protocol'
import { replayTerrain6 } from '@myaiworld/game-core'

const [fixture, trace, base] = process.argv.slice(2)
const { seed, batches, draws, spiral, baseline, candidate, maps } = JSON.parse(
  readFileSync(fixture),
)
const raw = readFileSync(trace)
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
assert.equal(digest(raw), 'fec7c66d5790dce26d65d0c7f8c55a396bf7b77f898815d757e4abbaf91bbf43')
const chain = JSON.parse(raw)
const N = 256 ** 2
assert.equal(seed, 800000)
assert.equal(draws.length, N)
const write = (file, str) => writeFileSync(base + file, str, { flag: 'wx' })
const keyAt = (i) => worldId((i % 256) - 128, (i >> 8) - 128)
const offset = ({ x, z }) => (z + 128) * 256 + x + 128
const category = (c) => (c.terrain <= 0 ? 0 : c.terrain <= 2 ? 1 : c.terrain - 1)

function audit(cells) {
  const fronts = {
    within: { edges: 0, sumDm: 0, over40: 0 },
    meeting: { edges: 0, sumDm: 0, over40: 0 },
  }
  const classes = Array(7).fill(0),
    sums = [0, 0],
    seen = new Set()
  let edges = 0,
    crossings = 0,
    links = 0,
    open = 0,
    isolated = 0,
    largest = 0,
    merges = 0,
    lip = 0
  for (const c of cells.values()) {
    classes[c.terrain + 2]++
    c.initial.forEach((v, i) => (sums[i] += v))
    if (c.water) assert.equal(c.family || c.initial[0], 0)
    const { levelDm, outlet } = c.flow
    if (outlet) assert(levelDm !== null && levelDm > outlet.levelDm && outlet.levelDm >= 0)
    let same = false,
      incoming = 0
    for (const [side, k] of worldNeighbors(c.key).entries()) {
      const other = cells.get(k)
      const out = outlet?.side === side
      if (!other) {
        if (out) open++
        continue
      }
      same ||= category(c) === category(other)
      if (side % 2) {
        edges++
        if (c.site && other.site) {
          const group = c.site === other.site ? fronts.within : fronts.meeting
          const delta = Math.abs(c.heightDm - other.heightDm)
          group.edges++
          group.sumDm += delta
          if (delta > 40) group.over40++
        }
        if (other.round !== c.round) crossings++
        const mask = side === 1 ? 1 : 2
        for (const f of ['cornersDm', 'drift'])
          for (let i = 0; i < 4; i++) if (i & mask) assert.equal(c[f][i], other[f][i ^ mask])
      }
      const inlet = other.flow.outlet?.side === (side ^ 1)
      assert.equal((c.ports >> side) & 1, +(inlet || out))
      if (inlet) incoming++
      if (out) {
        assert(!inlet && other.water && other.seq > c.seq)
        if (other.flow.levelDm === null) {
          assert.equal(other.flow.kind, 2)
          lip++
        } else assert(other.flow.levelDm <= outlet.levelDm)
        links++
      }
    }
    if (incoming > 1) merges++
    if (!same) isolated++
    if (category(c) !== 1 || seen.has(c.key)) continue
    const q = new Set([c.key])
    for (const id of q) {
      seen.add(id)
      for (const j of worldNeighbors(id)) if (cells.has(j) && category(cells.get(j)) === 1) q.add(j)
    }
    largest = Math.max(largest, q.size)
  }
  assert.equal(edges, 130560)
  return { classes, sums, edges, crossings, links, open, merges, lip, isolated, largest, fronts }
}

function run(multi) {
  const centers = multi ? chain.territory.centers : [worldId(0, 0)]
  const pool = [16, 8].map((m) => (multi ? chain.territory.active : N) * m)
  const state = replayTerrain6(centers, pool),
    cells = new Map()
  let round = 0,
    seq = 0
  function batch(keys, replay = null, site = 0) {
    const input = new Map()
    for (const k of keys) {
      const { x, z } = worldPoint(k)
      assert(x >= -128 && x < 128 && z >= -128 && z < 128 && !cells.has(k))
      const sample = replay ? replay.get(k).sample.slice(2) : draws[cells.size + input.size]
      input.set(k, Buffer.from(sample, 'hex'))
    }
    assert.equal(input.size, keys.length)
    const results = state.batch(input, round === 0)
    assert.equal(results.size, keys.length)
    for (const [key, p] of results) {
      const c = {
        key,
        ...worldPoint(key),
        round,
        sample: '0x' + input.get(key).toString('hex'),
        ...p,
      }
      if (replay) {
        const { winner, ...expected } = replay.get(key)
        assert.deepEqual(c, expected)
      }
      cells.set(key, { ...c, seq: ++seq, site, source: replay ? 'DEV' : 'JS' })
    }
    round++
  }
  if (!multi) for (const b of batches) batch(b.map(keyAt), null, 1)
  else {
    for (let r = 0; r <= 7; r++) {
      const records = new Map(chain.cells.filter((c) => c.round === r).map((c) => [c.key, c]))
      batch([...records.keys()], records)
    }
    assert.equal(cells.size, 388)
    const sites = centers.map(worldPoint),
      cursor = sites.map(() => 0)
    for (let turn = 0; cells.size < N; turn++) {
      const i = turn % sites.length,
        s = sites[i],
        keys = []
      while (keys.length < 20 && cells.size + keys.length < N) {
        const [a, b] = spiral[cursor[i]++],
          x = s.x + a,
          z = s.z + b
        if (x < -128 || x >= 128 || z < -128 || z >= 128) continue
        const k = worldId(x, z)
        if (!cells.has(k)) keys.push(k)
      }
      batch(keys, null, i + 1)
    }
    for (const c of chain.cells) {
      const { winner, ...expected } = c
      const { seq, site, source, ...actual } = cells.get(c.key)
      assert.deepEqual(actual, expected)
    }
  }
  assert.equal(cells.size, N)
  const stats = audit(cells)
  const remaining = state.remaining()
  assert.deepEqual(
    remaining,
    pool.map((v, i) => v - stats.sums[i]),
  )
  const grid = Array(N)
  for (const c of cells.values()) grid[offset(c)] = category(c)
  const result = {
    centers: centers.map(worldPoint),
    pool,
    remaining,
    batches: round - 1,
    dev: multi ? 388 : 0,
    js: N - (multi ? 388 : 0),
    ...stats,
  }
  if (!multi) result.changedVsEarly = grid.filter((v, i) => v !== maps[1][i]).length
  const name = multi ? 'twelve' : 'single'
  const rows = [...cells.values()].map((c) => JSON.stringify(c)).join('\n') + '\n'
  write('-' + name + '.jsonl', rows)
  return { ...result, sha256: digest(rows) }
}
const report = { seed, baseline, candidate, single: run(false), twelve: run(true) }
write('-stats.json', JSON.stringify(report, null, 2) + '\n')
console.log(report)
