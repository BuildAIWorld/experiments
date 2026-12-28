// Paired offline histories. Synthetic draw anchors are never passed off as verified pulses.
import { openSync, writeSync, closeSync } from 'node:fs'
import assert from 'node:assert/strict'
import { worldId, worldPoint } from '@myaiworld/protocol'
import { origin, stream, rings } from './terrain-run.js'
import { candidate } from './terrain.js'
import {
  compare,
  digest,
  eventHash,
  hex,
  metrics,
  roll,
  terrain,
  u32,
  u64,
  zero,
} from './activity-model.js'

export function windowPair(i, emit = () => {}, save = () => {}) {
  const seed = 330600 + i
  const site = { x: 0, z: [0, -100000, 81920, 100000][(i >> 2) % 4] }
  const stock = [65536, 32768]
  const { start, old } = origin(stream(seed), site, stock)
  const W = digest('EXP-0006/world', u32(seed))
  const histories = [new Map(start), new Map(start)]
  const sims = histories.map(() => candidate(start, [site], old.remaining(), 16384, true, 20))
  const draws = [new Map(), new Map()]
  let t = 0
  emit({
    i,
    seed,
    site,
    world: hex(W),
    origin: [...start],
    stock,
    rotation: i % 4,
    batch: 20,
    cut: 20,
  })
  for (const batch of rings(64, i % 4, 20)) {
    if (batch.length === 9 && t === 0) continue
    t++
    const ids = batch.map((j) => worldId((j % 64) - 32, site.z + Math.floor(j / 64) - 32))
    const H = t * 20 + 8
    const S = digest('EXP-0006/anchor', W, u32(t))
    // One hypothetical successful birth per treatment round. The resident and
    // message never repeat. Control and treatment share everything up to X.
    const birth = [
      0,
      hex(digest('resident', W)),
      1,
      hex(digest('message', W, u32(t))),
      [hex(digest('account', W, u32(t))), 1],
      t + 1,
      H - 5,
      H - 4,
      hex(digest(u64(worldId(0, site.z)))),
    ]
    const X = eventHash(zero, birth)
    const seeds = [terrain(W, t, H, 1, S, 0, zero), terrain(W, t, H, 1, S, 1, X)]
    emit({ i, t, H, ids, S: hex(S), birth, X: hex(X), L: seeds.map(hex) })
    for (const [j, seed] of seeds.entries()) {
      const input = new Map(ids.map((id) => [id, roll(1, seed, t, id)]))
      const { rows } = sims[j].batch(input)
      for (const [id, p] of rows) {
        histories[j].set(id, p)
        draws[j].set(id, [t, hex(input.get(id))])
      }
    }
  }
  const delta = compare(...histories)
  const results = histories.map((rows, j) => {
    assert.equal(rows.size, 4096)
    const m = metrics(rows)
    assert.deepEqual(sims[j].remaining(), [stock[0] - m.wood, stock[1] - m.ore])
    save(i, j, rows, draws[j])
    return { i, j, ...m, ...delta, targets: 4096 - 9 }
  })
  return results
}

if (import.meta.main) {
  const prefix = process.argv[2]
  assert(prefix && process.argv.length === 3)
  const fd = (name) => openSync(prefix + name, 'wx')
  const raw = fd('offline.jsonl'),
    csv = fd('windows.csv'),
    cells = fd('offline-cells.csv')
  const line = (f, row) => writeSync(f, row.join(',') + '\n')
  const emit = (row) => writeSync(raw, JSON.stringify(row) + '\n')
  line(cells, [
    'window',
    'activity',
    't',
    'id',
    'x',
    'z',
    'terrain',
    'h',
    'relief',
    'water',
    'ports',
    'level',
    'side',
    'out',
    'wood',
    'ore',
    'draw',
  ])
  let results = [],
    failed = 0
  for (let i = 0; i < 64; i++) {
    try {
      const pair = windowPair(i, emit, (i, j, map, draws) => {
        let data = ''
        for (const [id, p] of map) {
          const { x, z } = worldPoint(id)
          const [t, R] = draws.get(id) ?? [0, '']
          data +=
            [
              i,
              j,
              t,
              id,
              x,
              z,
              p.terrain,
              p.heightDm,
              p.reliefDm,
              p.water,
              p.ports,
              p.flow?.level,
              p.flow?.out?.side,
              p.flow?.out?.level,
              ...p.initial,
              R,
            ].join(',') + '\n'
        }
        writeSync(cells, data)
      })
      if (!results.length) line(csv, Object.keys(pair[0]))
      for (const r of pair) {
        line(csv, Object.values(r))
        results.push(r)
      }
    } catch (e) {
      failed++
      emit({ i, failure: e.stack })
      console.error(i, e.message)
    }
  }
  for (const f of [raw, csv, cells]) closeSync(f)
  console.log({ windows: results.length / 2, failed })
  assert.equal(failed, 0)
}
