// EXP-0007. Read two native test logs. Run in an isolated candidate installation.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { replayTerrain6 } from '@myaiworld/game-core'
import { worldId } from '@myaiworld/protocol'

const repeated = (n, length = 32) => Buffer.alloc(length, n)
function le(n, bytes) {
  const b = Buffer.alloc(bytes)
  if (bytes === 8) b.writeBigUInt64LE(BigInt(n))
  else b.writeUInt32LE(n)
  return b
}
const hash = (...parts) => parts.reduce((h, p) => h.update(p), createHash('blake2s256')).digest()
const cap = 39765626880
const fields =
  'seed round key x z h0 d0 h1 d1 h2 d2 h3 d3 height relief forest vein class water shore ports family moisture flow level outlet dropTo wood ore sale'.split(
    ' ',
  )
const csv = ['abi,' + fields.join(',') + ',sample']
function evaluate(file, abi) {
  const raw = readFileSync(file)
  const lines = raw.toString().split('\n')
  const samples = lines.filter((l) => l.startsWith('sample ')).map((l) => JSON.parse(l.slice(7)))
  const seeds = lines.filter((l) => l.startsWith('seeds '))
  assert.equal(samples.length, 16 * 620)
  assert.equal(seeds.length, abi === 37 ? 128 : 0)
  const classes = Array(7).fill(0)
  const stats = {
    abi,
    sha256: createHash('sha256').update(raw).digest('hex'),
    classes,
    sharedEdges: 0,
    waterConnections: 0,
    unresolvedOutlets: 0,
    wood: 0,
    ore: 0,
    replayed: 0,
  }
  const bySite = new Map()
  for (let seed = 0; seed < 16; seed++) {
    const initial = repeated(seed)
    const sites = Array.from({ length: 12 }, (_, i) => [
      (i % 4) * 64 + 26 + (seed % 13) - 128,
      Math.floor(((2 * Math.floor(i / 4) + 1) * 256) / 6) - 6 + (seed % 13) - 128,
    ])
    const pool = [cap * 16, cap * 8]
    const state =
      abi === 37
        ? replayTerrain6(
            sites.map(([x, z]) => worldId(x, z)),
            pool,
          )
        : null
    const map = new Map()
    for (let t = 0; t <= 8; t++) {
      const rows = samples.filter((r) => r[0] === seed && r[1] === t).sort((a, b) => a[2] - b[2])
      assert.equal(rows.length, t === 0 ? 108 : 64)
      const draws = new Map()
      let terrain = repeated(seed + 1)
      if (state && t) {
        const s = hash(
          'MAW/map/37',
          repeated(5),
          le(t, 4),
          repeated(0),
          repeated(seed + 17),
          repeated(seed + 1),
          repeated(9, 48),
        )
        terrain = hash('MAW/terrain/37', s, repeated(0))
        assert.equal(
          seeds[seed * 8 + t - 1],
          ['seeds', seed, t, s.toString('hex'), terrain.toString('hex')].join(' '),
        )
      }
      for (const r of rows) {
        const [, , key, x, z] = r
        assert.equal(r.length, fields.length)
        assert.equal(
          key,
          state
            ? worldId(x, z)
            : Math.abs(x + 0.5) < 128 && Math.abs(z + 0.5) < 128
              ? (z + 128) * 256 + x + 128
              : 65536 + worldId(x, z),
        )
        if (t) {
          const a = x - sites[3][0] - 2 - (t - 1) * 8,
            b = z - sites[3][1]
          assert(a >= 0 && a < 8 && b >= 0 && b < 8)
          classes[r[17] + 2]++
          stats.wood += r[27]
          stats.ore += r[28]
        }
        assert(!map.has(x + ',' + z))
        map.set(x + ',' + z, r)
        bySite.set([seed, t, x, z].join(','), r)
        const k = le(key, 8)
        const draw = t
          ? hash(Buffer.of(1), terrain, state ? Buffer.alloc(0) : le(t, 4), k)
          : hash(initial, k)
        draws.set(key, draw)
        csv.push([abi, ...r, draw.toString('hex')].join(','))
      }
      if (!state) continue
      const batch = state.batch(draws, t === 0)
      for (const r of rows) {
        const p = batch.get(r[2])
        const { kind, levelDm, outlet } = p.flow
        assert.deepEqual(
          [
            ...p.cornersDm.flatMap((h, i) => [h, p.drift[i]]),
            p.heightDm,
            p.reliefDm,
            p.forest,
            p.vein,
            p.terrain,
            p.water,
            +p.mixed,
            p.ports,
            p.family,
            p.moisture,
            kind,
            levelDm ?? -32768,
            outlet?.side ?? -1,
            outlet?.levelDm ?? 0,
            ...p.initial,
            +p.sale,
          ],
          r.slice(5),
          'Mismatch at ' + r.slice(0, 5),
        )
        stats.replayed++
      }
    }
    const totals = [0, 0]
    for (const r of map.values()) {
      totals[0] += r[27]
      totals[1] += r[28]
      const x = r[3],
        z = r[4]
      for (const [side, a, b] of [
        [0, x - 1, z],
        [1, x + 1, z],
        [2, x, z - 1],
        [3, x, z + 1],
      ]) {
        const q = map.get(a + ',' + b)
        if (!q) {
          if (r[25] === side) stats.unresolvedOutlets++
          continue
        }
        if (side % 2) {
          stats.sharedEdges++
          const mask = side === 1 ? 1 : 2
          for (let i = 0; i < 4; i++)
            if (i & mask) for (const j of [5, 6]) assert.equal(r[j + i * 2], q[j + (i ^ mask) * 2])
          assert.equal((r[20] >> side) & 1, (q[20] >> (side ^ 1)) & 1)
        }
        if (r[25] === side) {
          assert(r[24] > r[26] && r[26] >= 0 && (q[24] === -32768 || q[24] <= r[26]))
          stats.waterConnections++
        }
      }
    }
    if (state)
      assert.deepEqual(
        state.remaining(),
        pool.map((v, i) => v - totals[i]),
      )
  }
  return { stats, bySite }
}

const before = evaluate(process.argv[2], 36)
const after = evaluate(process.argv[3], 37)
let changed = 0
for (const [id, row] of after.bySite) {
  const prev = before.bySite.get(id)
  assert(prev)
  if (row[1] && row[17] !== prev[17]) changed++
}
const report = {
  experiment: 'EXP-0007',
  mode: 'offline',
  worlds: 16,
  originsPerWorld: 108,
  batchesPerWorld: 8,
  batchSize: 64,
  changed,
  versions: [before.stats, after.stats],
}

function chart() {
  const parts = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 860 510" width="860" height="510">',
    '<rect width="860" height="510" fill="#fff"/>',
    '<g font-family="system-ui,sans-serif" fill="#17303c">',
    '<text x="36" y="44" font-size="23" font-weight="650">Land class by terrain version</text>',
    '<text x="36" y="72" font-size="15">EXP-0007   /   16 worlds × 512 new cells per version   /   offline counts</text>',
  ]
  const colors = ['#64768a', '#087962']
  for (let j = 0; j < 2; j++) {
    const x = 565 + 124 * j
    parts.push(
      '<rect x="' + x + '" y="31" width="20" height="12" fill="' + colors[j] + '"/>',
      '<text x="' + (x + 28) + '" y="43">ABI ' + (36 + j) + '</text>',
    )
  }
  const names = [
    '−2   River',
    '−1   Inland water',
    '  0   Sea',
    '  1   Low plain',
    '  2   High plain',
    '  3   Rough / shore',
    '  4   Steep',
  ]
  for (const [i, name] of names.entries()) {
    const y = 104 + i * 51
    parts.push('<text x="36" y="' + (y + 22) + '" font-size="15">' + name + '</text>')
    for (const [j, version] of report.versions.entries()) {
      const n = version.classes[i],
        width = n * 0.115,
        top = y + j * 18
      parts.push(
        '<rect x="200" y="' +
          top +
          '" width="' +
          width +
          '" height="14" fill="' +
          colors[j] +
          '"/>',
        '<text x="' + (208 + width) + '" y="' + (top + 12) + '" font-size="14">' + n + '</text>',
      )
    }
  }
  parts.push(
    '<text x="36" y="485" font-size="14">Same sites and expansion order. Seed construction and terrain rules vary together.</text></g></svg>',
  )
  return parts.join('\n')
}
console.log(
  process.argv.includes('--svg')
    ? chart()
    : process.argv.includes('--csv')
      ? csv.join('\n')
      : JSON.stringify(report, null, 2),
)
