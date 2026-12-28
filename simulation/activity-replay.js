// Consume only immutable exports. Rebuild every initial parcel, then replay whole rounds.
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { worldPoint, worldNeighbors } from '@myaiworld/protocol'
import { replayReveals } from '@myaiworld/game-core'
import { candidate } from './terrain.js'
import {
  bytes,
  compare,
  digest,
  eventHash,
  hex,
  metrics,
  momentum,
  roll,
  terrain,
  u64,
  zero,
} from './activity-model.js'
const total = [39765626880 * 16, 39765626880 * 8]
const kinds = ['dry', 'sea', 'lip', 'spring', 'blocked', 'enclosed', 'river']
const clean = (n) => n || 0
function expectCell(row, trend, id) {
  const flow = row.flow
  const lat = Math.max(-10, Math.min(80, Math.floor((81920 - worldPoint(id).z) / 2048)))
  const milli = Math.trunc(
    Math.abs(
      Math.max(-10e6, Math.min(80e6, Math.floor(((81920 - worldPoint(id).z) * 1e6) / 2048))),
    ) / 1000,
  )
  const mean =
    280 -
    Math.trunc((milli * 14) / 10000) -
    Math.trunc((milli * milli) / 12000000) -
    Math.trunc((Math.max(0, row.heightDm) * 6) / 1000)
  const band = mean <= -100 ? 0 : mean <= 0 ? 1 : mean <= 140 ? 2 : mean <= 220 ? 3 : 4
  return {
    surface: [
      row.cornersDm.map(clean),
      clean(row.heightDm),
      row.reliefDm,
      row.water,
      row.mixed,
      row.terrain,
      clean(row.forest),
      clean(row.vein),
    ],
    habitat: [row.ports, row.family, clean(row.moisture)],
    water: [
      trend,
      kinds.indexOf(flow?.kind ?? 'dry'),
      flow?.level ?? null,
      flow?.out ? [flow.out.side, flow.out.level] : null,
    ],
    band,
    mean,
    cold: (lat - 35) * 12 + Math.trunc(Math.max(0, row.heightDm) / 6),
  }
}
export function replay(data, audit) {
  const plan = data.find((x) => x.kind === 'plan')
  const snapshots = data.filter((x) => x.kind === 'snapshot')
  const rounds = data.filter((x) => x.kind === 'round')
  assert.equal(rounds.length, audit.rounds.length)
  assert.equal(plan.world, audit.world)
  const [surface, , height, seed] = plan.origin
  assert.equal(surface, 5)
  const seed0 = bytes(seed)
  const sites = Array.from({ length: 12 }, (_, i) => ((Math.floor(i / 4) * 2 + 1) * 256) / 6).map(
    (z, i) =>
      (Math.floor(z) - 6 + (seed0[2 * i + 1] % 13)) * 256 + (i % 4) * 64 + 26 + (seed0[2 * i] % 13),
  )
  assert.deepEqual(sites, plan.territory[5])
  const gen = new Map()
  for (const c of sites)
    for (const z of [-256, 0, 256])
      for (const x of [-1, 0, 1]) gen.set(c + x + z, digest(seed0, u64(c + x + z)))
  const initial = replayReveals(sites, total)
  const start = initial.batch(gen, true)
  const model = (map = start) =>
    candidate(map, sites.map(worldPoint), initial.remaining(), 16384, true, 20)
  const live = model()
  const shifted = model(
    new Map(
      [...start].map(([id, p]) => [
        id,
        { ...p, temperature: 390, weather: 7, wood: 0, ore: 0, cover: 0 },
      ]),
    ),
  )
  const advance = momentum(start)
  const rows = new Map(start),
    fixed = new Map(),
    history = [],
    differences = [],
    pairs = []
  for (const [id, p] of start)
    fixed.set(id, { ...expectCell(p, [0, 0, 0, 0], id), t: 0, winner: 0, R: hex(gen.get(id)) })
  for (const [index, r] of rounds.entries()) {
    const { t, summary, entries, closed } = r
    const rr = audit.rounds[index]
    assert.equal(t, index + 1)
    assert.deepEqual([rr.t, rr.H, rr.br], [t, closed[0], closed[1]])
    if (rr.expired) {
      assert(!closed[4])
      continue
    }
    const X = entries.reduce(eventHash, zero)
    const L = terrain(bytes(r.world), t, closed[0], closed[2], bytes(rr.S), entries.length, X)
    assert.deepEqual([hex(X), hex(L)], [summary[5], summary[8]])
    const draws = new Map(
      rr.awards.map(({ id, R }) => {
        const value = roll(1, L, t, id)
        assert.equal(hex(value), R)
        return [id, value]
      }),
    )
    const issued = live.batch(draws).rows
    assert.deepEqual(shifted.batch(new Map([...draws].reverse())).rows, issued)
    // Same complete prefix, including prior actual draws. Never fork from a
    // snapshot with missing momentum or reset the freshwater counter mid-run.
    const alternate = model()
    for (const past of history) alternate.batch(past)
    const other = alternate.batch(new Map(rr.awards.map((a) => [a.id, bytes(a.other)]))).rows
    const delta = compare(issued, other)
    differences.push({ t, ...delta })
    if (!entries.length) assert.deepEqual(issued, other)
    const trends = advance(draws)
    for (const { id, winner, R, other: alternateR } of rr.awards) {
      const p = issued.get(id)
      assert(!fixed.has(id))
      rows.set(id, p)
      fixed.set(id, { ...expectCell(p, trends.get(id), id), t, winner, R })
      pairs.push({
        t,
        id,
        ...worldPoint(id),
        actual: p.terrain,
        control: other.get(id).terrain,
        height: p.heightDm,
        controlHeight: other.get(id).heightDm,
        R,
        alternateR,
      })
    }
    history.push(draws)
  }
  let observations = 0,
    weatherChanges = 0,
    stockChanges = 0
  const first = new Map(),
    edges = [],
    observed = []
  for (const s of snapshots) {
    assert.equal(
      s.plots.length,
      [...fixed.values()].filter((f) => f.t === 0 || rounds[f.t - 1].closed[1] <= s.h).length,
    )
    const issued = [0, 0]
    const remaining = [0, 0]
    const page = new Map(s.plots.map((p, i) => [p[0], i]))
    for (const [id, winner, sale, terrain, until, t, initial] of s.plots) {
      const expected = fixed.get(id),
        p = rows.get(id)
      assert.deepEqual(
        [winner, sale, terrain, t, initial],
        [expected.winner, p.sale, p.terrain, expected.t, p.initial],
      )
      if (t) assert.equal(until, sale ? rounds[t - 1].closed[1] + 200 : 0)
      for (const k of [0, 1]) {
        issued[k] += initial[k]
        remaining[k] += s.stock[page.get(id)][2 + k]
      }
    }
    for (const k of [0, 1]) {
      assert.equal(s.pool[k] + issued[k], total[k])
      const [kind, n, pool, ground, ...other] = s.supply[k]
      assert.deepEqual([kind, n, pool, ground], [k, total[k], s.pool[k], remaining[k]])
      assert.equal(pool + ground + other.reduce((a, b) => a + b, 0), n)
    }
    for (const { id, surface, water, habitat, climate } of s.rows) {
      const f = fixed.get(id)
      const [owner, rev, wood, ore, prepared] = s.stock[page.get(id)]
      assert.deepEqual(
        { surface, water, habitat },
        { surface: f.surface, water: f.water, habitat: f.habitat },
        'original ' + id + ' at ' + s.h,
      )
      assert.deepEqual([climate[0], climate[2], climate[3]], [s.h, f.band, f.mean])
      if (!first.has(id)) first.set(id, { climate, wood, ore, h: s.h })
      const earlier = first.get(id)
      if (f.t) assert.equal(earlier.h, rounds[f.t - 1].closed[1])
      weatherChanges += +(JSON.stringify(climate[4]) !== JSON.stringify(earlier.climate[4]))
      stockChanges += +(wood !== earlier.wood || ore !== earlier.ore)
      observations++
      observed.push({
        run: s.run,
        hash: s.hash,
        h: s.h,
        id,
        stage: s.label,
        slot: climate[1],
        band: f.band,
        mean: f.mean,
        cold: f.cold,
        temp: climate[4][0],
        weather: climate[4][1],
        wood,
        ore,
        owner,
        rev,
        prepared,
      })
    }
  }
  const cells = []
  for (const [id, p] of rows) {
    const f = fixed.get(id)
    const [trend, kind, level, out] = f.water
    cells.push({
      id,
      ...worldPoint(id),
      t: f.t,
      winner: f.winner,
      terrain: p.terrain,
      sale: p.sale,
      height: p.heightDm,
      relief: p.reliefDm,
      nw: p.cornersDm[0],
      ne: p.cornersDm[1],
      sw: p.cornersDm[2],
      se: p.cornersDm[3],
      mnw: trend[0],
      mne: trend[1],
      msw: trend[2],
      mse: trend[3],
      ports: p.ports,
      kind,
      level,
      side: out?.[0],
      out: out?.[1],
      moisture: p.moisture,
      family: p.family,
      forest: p.forest,
      vein: p.vein,
      wood: p.initial[0],
      ore: p.initial[1],
      cold: f.cold,
      band: f.band,
      mean: f.mean,
      R: f.R,
    })
    for (const [d, j] of worldNeighbors(id).entries()) {
      const next = rows.get(j)
      if (!next && out?.[0] !== d) continue
      if (next && d % 2 === 0) continue
      const [a, b] = [
        [0, 2],
        [1, 3],
        [0, 1],
        [2, 3],
      ][d]
      const reverse = next?.flow?.out?.side === (d ^ 1)
      const source = reverse ? j : out?.[0] === d ? id : null
      edges.push({
        id,
        j,
        d,
        h0: p.cornersDm[a],
        h1: p.cornersDm[b],
        m0: trend[a],
        m1: trend[b],
        source,
        water: source === null ? null : rows.get(source).flow.out.level,
        known: !!next,
      })
    }
  }
  const stats = metrics(rows)
  assert.equal(first.size, rows.size)
  return {
    height,
    observations,
    weatherChanges,
    stockChanges,
    differences,
    stats,
    cells,
    edges,
    observed,
    pairs,
  }
}

export function csv(path, rows) {
  assert(rows.length > 0)
  const cols = Object.keys(rows[0])
  writeFileSync(
    path,
    [cols.join(','), ...rows.map((r) => cols.map((c) => r[c] ?? '').join(','))].join('\n') + '\n',
    { flag: 'wx' },
  )
}
export function load(files) {
  return files.flatMap((f) => readFileSync(f, 'utf8').trim().split('\n').map(JSON.parse))
}
if (import.meta.main) {
  const [prefix, verified, ...files] = process.argv.slice(2)
  const data = load(files),
    audit = JSON.parse(readFileSync(verified))
  const { cells, edges, observed, pairs, ...result } = replay(data, audit)
  for (const [key, values] of Object.entries({ cells, edges, observed, pairs }))
    csv(prefix + key + '.csv', values)
  writeFileSync(prefix + 'replay.json', JSON.stringify(result, null, 2) + '\n', { flag: 'wx' })
  console.log(result)
}
