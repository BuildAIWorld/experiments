// EXP-0009. Standalone Node 24 study. No signing or network access.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { replayTerrain7 } from '@myaiworld/game-core'
import { worldId } from '@myaiworld/protocol'

const B = (...args) => args.reduce((h, a) => h.update(a), createHash('blake2s256')).digest()
const le = (n, w = 4) => {
  const b = Buffer.alloc(w)
  if (w === 8) b.writeBigUInt64LE(BigInt(n))
  else b.writeUInt32LE(n)
  return b
}
const hex = (b) => b.toString('hex')
const zero = Buffer.alloc(32),
  stock = [6400000000, 3200000000]
const shape = (p) => (p.water ? 0 : p.terrain <= 2 ? 1 : p.terrain - 1)
const index = (x, z) => (x < -32 || z < -32 || x > 31 || z > 31 ? -1 : 64 * (z + 32) + x + 32)
const source = readFileSync(
  new URL('./terrain7.js', import.meta.resolve('@myaiworld/game-core')),
  'utf8',
)
assert.equal(
  createHash('sha256').update(source).digest('hex'),
  'aec40ee435edbd1f897f77113b50cf893f2982f63da3804446ee5a4b5a3c3094',
)
const variants = new Map()
async function variant(w) {
  if (![19, 20, 21, 24, 25].includes(w)) return replayTerrain7
  if (variants.has(w)) return variants.get(w)
  let s = source
  const change = (from, to) => {
    assert.equal(s.split(from).length, 2, from)
    s = s.replace(from, to)
  }
  change("'@myaiworld/protocol'", JSON.stringify(import.meta.resolve('@myaiworld/protocol')))
  change('const row =', 'let enabled=false; const row =')
  change(
    'function batch(draws, origin = false) {',
    'let round=-1; function batch(draws, origin = false) {enabled=++round>=25;',
  )
  // Only change the listed expressions of the pinned offline model, in memory.
  if ([19, 25].includes(w))
    change('trunc((prior * 8) / 10)', '(enabled ? 0 : trunc((prior * 8) / 10))')
  if ([20, 25].includes(w)) {
    change('if (peer) {', 'if (!enabled && peer) {')
    change('if (n === 2 && !pass)', 'if (!enabled && n === 2 && !pass)')
  }
  if (w === 21) {
    change('shock: r[4 + i] - 128', 'shock: enabled?0:r[4 + i] - 128')
    change('detail: r[8 + i] - 128', 'detail: enabled?0:r[8 + i] - 128')
  }
  if (w === 24)
    change(
      'if (p.flow.outlet?.side === (side ^ 1))',
      'if (!enabled && p.flow.outlet?.side === (side ^ 1))',
    )
  const fn = (await import('data:text/javascript;base64,' + Buffer.from(s).toString('base64')))
    .replayTerrain7
  variants.set(w, fn)
  return fn
}
function setup(g) {
  const n = g < 0 ? 0 : g,
    lat = [0, -100000, 81920, 100000][(n >> 2) % 4]
  const cells = [],
    rings = [],
    batches = []
  for (let z = -32; z < 32; z++)
    for (let x = -32; x < 32; x++) {
      const d = Math.max(0, Math.abs(x) - 1) + Math.max(0, Math.abs(z) - 1)
      const p = {
        x,
        z,
        i: index(x, z),
        id: worldId(x, z + lat),
        adj: [index(x - 1, z), index(x + 1, z), index(x, z - 1), index(x, z + 1)],
        angle: (Math.atan2(z, x) + (((n % 4) + 4) * Math.PI) / 2) % (2 * Math.PI),
      }
      cells.push(p)
      ;(rings[d] ??= []).push(p)
    }
  for (const ring of rings) {
    ring.sort((a, b) => a.angle - b.angle || a.i - b.i)
    for (let i = 0; i < ring.length; i += 20) {
      const batch = ring.slice(i, i + 20)
      for (const p of batch) p.t = batches.length
      batches.push(batch)
    }
  }
  assert.equal(batches.length, 231)
  assert.deepEqual(
    [24, 25, 32, 64, 128, 230].map((t) => cells.filter((p) => p.t <= t).length),
    [401, 417, 541, 1121, 2315, 4096],
  )
  const bytes = (...x) => B('PW42/' + [g, ...x].join('/'))
  const salt = bytes('world'),
    land = bytes('land')
  const lottery = (t, future = 0) =>
    B(
      'MAW/map/37',
      t ? salt : zero,
      le(t),
      zero,
      bytes(t, future, 'G0'),
      bytes(t, future, 'G2'),
      bytes(t, future, 'B'),
      bytes(t, future, 'tail').subarray(0, 16),
    )
  // Synthetic accepted harvest notifications. Confirmation height is checked, never hashed.
  function events(w, t) {
    if (!w || (t !== 25 && !(w === 26 && t > 25 && t <= 225 && (t - 25) % 8 === 0))) return []
    const base = w <= 18 ? w : 8
    const P = [1, 4, 16][Math.floor((base - 1) / 6)],
      K = (base - 1) % 6 >= 3 ? 32 : 16,
      T = (base - 1) % 3
    return Array.from({ length: K }, (_, j) => {
      const c =
        w === 23
          ? 1
          : T === 0
            ? 1 + Math.floor((2 * j) / K)
            : T === 1
              ? 1 + Math.floor((7 * j) / K)
              : 6 + Math.floor((2 * j) / K)
      const who = bytes('account', w === 27 ? 1 : 0, j % P)
      const id = B(who, le(t), le(j))
      return { id, source: land, type: 3, b: 1, c, result: bytes('harvest', t, j) }
    })
  }
  function fold(rows) {
    let X = zero
    const sent = new Set()
    for (const e of rows) {
      const key = hex(e.id)
      if (
        !e.source.equals(land) ||
        e.type !== 3 ||
        e.b < 0 ||
        e.b > e.c ||
        e.c >= 8 ||
        sent.has(key) ||
        sent.size >= 64
      )
        continue
      X = B('MAW/activity/2', X, land, Buffer.of(3), e.id, e.result)
      sent.add(key)
    }
    return X
  }
  function seed(w, t, future = 0, override) {
    const S = lottery(t, future),
      X = fold(override ?? events(w, t))
    return { S, L: B('MAW/terrain/37', S, X), X }
  }
  // Slots follow the deployment order. Translate the whole constellation, not individual cells.
  const offsets = [-85, 0, 85]
  const centers = offsets.flatMap((z) => offsets.map((x) => worldId(x, z + lat)))
  const genesis = seed(0, 0).L
  const origins = new Map()
  for (const [slot, k] of centers.entries()) {
    origins.set(k, B(Buffer.of(3), genesis, le(slot, 8)))
    for (const dz of [-1048576, 0, 1048576])
      for (const dx of [-1, 0, 1]) {
        const id = k + dx + dz
        if (id !== k) origins.set(id, B(Buffer.of(1), genesis, le(id, 8)))
      }
  }
  assert.equal(origins.size, 81)
  const gen = batches[0].map((p) => origins.get(p.id))
  const vector = (t, L) => (t ? batches[t].map((p) => B(Buffer.of(1), L, le(p.id, 8))) : gen)
  const main = batches.map((_, t) => vector(t, seed(0, t).L))
  return { g, lat, origins, centers, cells, batches, seed, events, vector, main }
}
function observe(z, rows) {
  const points = new Map()
  for (const p of z.cells)
    if (p.t <= 24) {
      const r = rows[p.i]
      r.cornersDm.forEach((h, k) =>
        points.set(p.x + (k % 2) + ',' + (p.z + (k >> 1)), [h, r.drift[k]]),
      )
    }
  return z.batches[25].map((p) => {
    const votes = [0, 0, 0, 0],
      incoming = []
    p.adj.forEach((i, s) => {
      const r = rows[i]
      if (!r) return
      votes[shape(r)]++
      if (r.flow.outlet?.side === (s ^ 1)) incoming.push(r.flow.outlet.levelDm)
    })
    const anchors = [0, 1, 2, 3]
      .map((k) => points.get(p.x + (k % 2) + ',' + (p.z + (k >> 1))))
      .filter(Boolean)
    const h = anchors.map((x) => x[0]),
      v = anchors.map((x) => x[1])
    const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length
    return {
      i: p.i,
      free: 4 - h.length,
      votes,
      features: [
        ...votes,
        p.x,
        z.lat + p.z,
        h.length,
        avg(h),
        Math.min(...h),
        Math.max(...h),
        avg(v),
        Math.min(...v),
        Math.max(...v),
        incoming.length,
        incoming.length ? Math.min(...incoming) : 0,
      ],
    }
  })
}
function score(z, rows, w) {
  const types = rows.map(shape),
    counts = [0, 0, 0, 0],
    fine = Array(7).fill(0),
    seen = new Set()
  const stats = {
    sameBatch: 0,
    across: 0,
    seams: 0,
    driftErrors: 0,
    portErrors: 0,
    uphill: 0,
    wet: 0,
    open: 0,
    broken: 0,
    sea: 0,
    river: 0,
    pools: 0,
    ends: 0,
  }
  let lone = 0,
    largest = 0
  const offsets = [1, 2, 4, 8, 16]
  const unlike = offsets.map(() => [0, 0])
  for (const p of z.cells) {
    const r = rows[p.i],
      i = p.i
    counts[types[i]]++
    fine[r.terrain + 2]++
    if (!p.adj.some((j) => types[j] === types[i])) lone++
    if (types[i] === 1 && !seen.has(i)) {
      const todo = new Set([i])
      for (const j of todo) {
        seen.add(j)
        for (const k of z.cells[j].adj) if (types[k] === 1) todo.add(k)
      }
      largest = Math.max(largest, todo.size)
    }
    for (const [u, d] of offsets.entries()) {
      if (p.x + d <= 31 && types[i] !== types[i + d]) unlike[u][0]++
      if (p.z + d <= 31 && types[i] !== types[i + d * 64]) unlike[u][1]++
    }
    for (const side of [1, 3]) {
      const j = p.adj[side]
      if (j < 0) continue
      const b = rows[j],
        mask = side === 1 ? 1 : 2
      const corners = side === 1 ? [1, 3] : [2, 3]
      stats[p.t === z.cells[j].t && w !== 29 ? 'sameBatch' : 'across']++
      if (corners.some((k) => r.cornersDm[k] !== b.cornersDm[k ^ mask])) stats.seams++
      if (corners.some((k) => r.drift[k] !== b.drift[k ^ mask])) stats.driftErrors++
      if (((r.ports >> side) & 1) !== ((b.ports >> (side ^ 1)) & 1)) stats.portErrors++
    }
    const out = r.flow?.outlet
    if (!out) continue
    stats.wet++
    const j = p.adj[out.side]
    if (j < 0) {
      stats.open++
      continue
    }
    const dest = rows[j],
      entry = dest.flow
    if (!(dest.ports & (1 << (out.side ^ 1)))) stats.broken++
    else if (entry.kind === 1) stats.sea++
    else if (entry.kind === 6) stats.river++
    else if (entry.kind === 2) stats.pools++
    else stats.ends++
    if (
      r.flow.levelDm <= out.levelDm ||
      out.levelDm < 0 ||
      (entry.levelDm !== null && entry.levelDm > out.levelDm)
    )
      stats.uphill++
  }
  assert.equal(stats.sameBatch + stats.across, 8064)
  assert.equal(stats.seams + stats.driftErrors, 0)
  if (w !== 24) assert.equal(stats.portErrors + stats.broken + stats.uphill, 0)
  const perm = 1 - counts.reduce((s, x) => s + x * (x - 1), 0) / (4096 * 4095)
  const Q = unlike.map(([a, b], j) => (perm ? (a + b) / (128 * (64 - offsets[j])) / perm : null))
  return {
    counts,
    fine,
    lone,
    largest,
    unlike,
    perm,
    Q,
    ...stats,
    meanRelief: rows.reduce((s, p) => s + p.reliefDm, 0) / 40960,
  }
}
function compare(z, rows, base) {
  const diff = rows.map((r, i) => +(shape(r) !== shape(base[i])))
  const fine = rows.map((r, i) => +(r.terrain !== base[i].terrain))
  const total = (a) => a.reduce((s, x) => s + x, 0)
  const points = new Map(),
    seeds = z.batches[25],
    fixed = new Set()
  for (const p of z.cells)
    if (p.t <= 24) for (let k = 0; k < 4; k++) fixed.add(p.x + (k % 2) + ',' + (p.z + (k >> 1)))
  const byBatch = Array(231).fill(0),
    bins = {}
  for (const p of z.cells)
    if (p.t > 24) {
      const i = p.i
      byBatch[p.t] += diff[i]
      if (!p.dist)
        p.dist = 1 + Math.min(...seeds.map((q) => Math.abs(p.x - q.x) + Math.abs(p.z - q.z)))
      const b = (bins[p.dist - 1] ??= [0, 0])
      b[0] += diff[i]
      b[1]++
      rows[i].cornersDm.forEach((h, k) => {
        const x = p.x + (k % 2),
          z0 = p.z + (k >> 1)
        if (!fixed.has(x + ',' + z0)) points.set(x + ',' + z0, Math.abs(h - base[i].cornersDm[k]))
      })
    }
  return {
    first: byBatch[25],
    post: total(byBatch),
    fine: total(fine),
    all: total(diff),
    byBatch,
    bins,
    vertices: points.size,
    hMaE: total([...points.values()]) / (10 * points.size),
  }
}
function checkpoint(r) {
  return hex(B(JSON.stringify(r)))
}
function play(
  z,
  w,
  make,
  { future = 0, limit = 230, override, reverse = false, mutate = false } = {},
) {
  const state = make(z.centers, stock)
  const rows = Array(4096),
    history = [],
    pool = [...stock]
  let obs,
    launch,
    changed = 0
  for (let t = 0; t <= limit; t++) {
    let vec = z.main[t]
    if (t === 25 || (w === 26 && t > 25 && t <= 225 && (t - 25) % 8 === 0)) {
      const { S, L, X } = z.seed(w, t, future || (w === 28 ? 1 : 0), override)
      vec = z.vector(t, L)
      changed += vec.filter((b, j) => !b.equals(z.main[t][j])).length
      if (t === 25) launch = [S, X, L, ...vec].map(hex)
    }
    const entries = !t ? [...z.origins] : z.batches[t].map((p, j) => [p.id, vec[j]])
    if (reverse) entries.reverse()
    const got =
      w === 29 && t
        ? new Map(entries.map((e) => [e[0], state.batch(new Map([e])).get(e[0])]))
        : state.batch(new Map(entries), !t)
    const written = []
    for (const p of z.batches[t]) {
      const r = got.get(p.id)
      assert(r && !rows[p.i])
      rows[p.i] = r
      written.push([p.i, r])
    }
    for (const r of got.values()) for (let j = 0; j < 2; j++) pool[j] -= r.initial[j]
    assert.deepEqual(pool, state.remaining())
    if (mutate && t === 24) {
      // Mutating snapshots should never affect subsequent terrain. Deplete all returned stocks.
      for (const r of rows)
        if (r) {
          r.initial = [0, 0]
          r.temperature = 45
          r.weather = 'storm'
        }
    }
    if (limit === 230) history.push(checkpoint([t, written, pool]))
    if (t === 24 && w === 8 && !future && limit === 230) obs = observe(z, rows)
  }
  return { rows, history, pool, obs, launch, changed }
}
function compact(p) {
  return [
    p.terrain,
    p.heightDm,
    p.reliefDm,
    ...p.cornersDm,
    ...(p.drift ?? []),
    p.ports,
    p.flow?.kind,
    p.flow?.levelDm,
    p.flow?.outlet?.side,
    p.flow?.outlet?.levelDm,
    p.moisture,
    p.forest,
    p.vein,
    ...p.initial,
  ]
}
async function run(g, prefix, pilot = false) {
  const z = setup(g),
    primary = play(z, 8, replayTerrain7),
    control = play(z, 0, replayTerrain7)
  const sample = {
    g,
    lat: z.lat,
    centers: z.centers,
    order: z.cells.map((c) => c.t),
    observations: primary.obs,
    worlds: [],
    surfaces: {},
    future: [],
    version: hex(B(source)),
  }
  const worlds = pilot
    ? [0, 2, 7, 8, 9, 11, 14, 19, 20, 21, 24, 25]
    : Array.from({ length: 30 }, (_, i) => i).filter((w) => w !== 22)
  for (const w of worlds) {
    const p = w === 0 ? control : w === 8 ? primary : play(z, w, await variant(w))
    if (w !== 29) assert.deepEqual(p.history.slice(0, 25), primary.history.slice(0, 25))
    if (w !== 28) assert.equal(p.launch[0], control.launch[0])
    if ([7, 9, 23].includes(w)) assert.deepEqual(p, { ...primary, obs: undefined })
    if (w === 29 || (w >= 19 && w <= 25)) assert.deepEqual(p.launch, primary.launch)
    const result = {
      w,
      ...score(z, p.rows, w),
      vs0: compare(z, p.rows, control.rows),
      vs8: compare(z, p.rows, primary.rows),
      pool: p.pool,
      launch: p.launch,
      changed: p.changed,
      history: p.history,
    }
    sample.worlds.push(result)
    if ([0, 8, 19, 20, 21, 24, 25, 26, 29].includes(w)) sample.surfaces[w] = p.rows.map(compact)
  }
  for (let w = 1; w <= 16 && !pilot; w += 3) {
    const first = sample.worlds[w]
    for (let j = w + 1; j <= w + 2; j++) assert.deepEqual(sample.worlds[j].history, first.history)
  }
  const same = play(z, 8, replayTerrain7, { reverse: true })
  assert.deepEqual(same.rows, primary.rows)
  assert.deepEqual(same.history, primary.history)
  const events = z.events(8, 25)
  const original = play(z, 8, replayTerrain7, { limit: 25 })
  const extra = { ...events[0], id: B('outside'), c: 8 }
  for (const alternative of [
    [...events, ...events],
    [...events, extra],
    [...events, { ...extra, c: 3, type: 99 }],
  ]) {
    const check = play(z, 8, replayTerrain7, { limit: 25, override: alternative })
    assert.deepEqual(check.rows, original.rows)
  }
  // Negative control: ambient weather and harvested balances are outside the replay interface.
  const external = play(z, 8, replayTerrain7, { limit: 25, mutate: true })
  for (const p of z.batches[25]) assert.deepEqual(external.rows[p.i], original.rows[p.i])
  assert.deepEqual(external.pool, original.pool)
  const future = (w, f) => z.batches[25].map((c) => shape(f.rows[c.i]))
  for (let f = 1; f <= (pilot ? 2 : 32); f++) {
    const a = play(z, 0, replayTerrain7, { limit: 25, future: f }),
      b = play(z, 8, replayTerrain7, { limit: 25, future: f })
    assert.equal(a.launch[0], b.launch[0])
    if (f === 1 && !pilot) assert.deepEqual(b.launch, sample.worlds.find((r) => r.w === 28).launch)
    sample.future.push([future(0, a), future(8, b)])
  }
  writeFileSync(prefix + g + '.json.gz', gzipSync(JSON.stringify(sample), { level: 4 }), {
    flag: 'wx',
  })
  console.log(
    g,
    primary.rows.length,
    sample.worlds.length,
    sample.worlds.find((x) => x.w === 8).vs0.post,
  )
}
// Secondary crossed replay. Fix each context's frontier, transplant only the
// terrain seed, then derive the draws afresh using that context's coordinates.
function cross() {
  const head = 'context,source,mean_height_m,water_share'
  const rows = [head]
  const setups = Array.from({ length: 64 }, (_, g) => setup(g))
  for (const [g, z] of setups.entries()) {
    for (const [a, other] of setups.entries()) {
      const input = { ...z, seed: () => other.seed(8, 25) }
      const result = play(input, 8, replayTerrain7, { limit: 25 })
      const batch = z.batches[25].map((p) => result.rows[p.i])
      rows.push(
        [
          g,
          a,
          batch.reduce((s, c) => s + c.heightDm, 0) / 160,
          batch.filter((c) => c.water).length / 16,
        ].join(','),
      )
    }
  }
  writeFileSync('cross.csv', rows.join('\n') + '\n', { flag: 'wx' })
}
// Retain compact geographic records so that agreement on class can be
// distinguished from agreement on the whole record for the same futures.
function outcomes() {
  const out = []
  for (let g = 0; g < 64; g++) {
    const z = setup(g)
    for (let f = 1; f <= 32; f++) {
      const { rows } = play(z, 8, replayTerrain7, { limit: 25, future: f })
      for (const { i } of z.batches[25]) {
        const p = rows[i]
        out.push([g, i, f, shape(p), p.heightDm, checkpoint(p)])
      }
    }
  }
  writeFileSync('records.json.gz', gzipSync(JSON.stringify(out)), { flag: 'wx' })
}
const [prefix, start, end] = process.argv.slice(2)
if (prefix === '--harvest') {
  const z = setup(Number(start))
  const a = play(z, 0, replayTerrain7)
  const b = play(z, 0, replayTerrain7, { override: z.events(8, 25).slice(0, 1) })
  assert.deepEqual(a.history.slice(0, 25), b.history.slice(0, 25))
  assert.equal(a.launch[0], b.launch[0])
  assert.equal(b.changed, 16)
  writeFileSync(
    'harvest.json',
    JSON.stringify({
      g: z.g,
      baseline: a.history,
      branch: b.history,
      classes: b.rows.map(shape),
      differences: compare(z, b.rows, a.rows).byBatch,
    }),
    { flag: 'wx' },
  )
} else if (prefix === '--cross') cross()
else if (prefix === '--outcomes') outcomes()
else {
  assert(prefix && Number.isInteger(+start) && Number.isInteger(+end) && +start <= +end)
  for (let g = +start; g <= +end; g++) await run(g, prefix, g === -1)
}
