// Redraw from plain CSV, without RPC or contract dependencies.
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

export function parseValue(v) {
  if (v === 'true' || v === 'false') return v === 'true'
  return v === '' ? null : isNaN(+v) || v.startsWith('0x') ? v : +v
}
function read(file) {
  const [header, ...rows] = readFileSync(file, 'utf8').trim().split('\n')
  const keys = header.split(',')
  return rows.map((line) =>
    Object.fromEntries(line.split(',').map((v, i) => [keys[i], parseValue(v)])),
  )
}
const ink = '#162e3c',
  muted = '#516573',
  blue = '#235d85',
  orange = '#af5129',
  teal = '#09766b'
const palette = ['#1398ae', '#7dcbd0', '#285678', '#b3ca94', '#d7c081', '#c99360', '#875648']
const classes = ['River', 'Lake', 'Sea', 'Plain', 'Plateau', 'Slope', 'Steep']
const text = (x, y, s, size = 16, color = ink, bold = 400, align = 'start') =>
  '<text x="' +
  x +
  '" y="' +
  y +
  '" font-size="' +
  size +
  '" font-weight="' +
  bold +
  '" fill="' +
  color +
  '" text-anchor="' +
  align +
  '">' +
  s +
  '</text>'
const rect = (x, y, w, h, c) =>
  '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + c + '"/>'
const line = (x, y, u, v, c, w = 1) =>
  '<path d="M' + x + ' ' + y + 'L' + u + ' ' + v + '" stroke="' + c + '" stroke-width="' + w + '"/>'
function save(path, title, h, body) {
  writeFileSync(
    path,
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="' +
      h +
      '" viewBox="0 0 1200 ' +
      h +
      '"><title>' +
      title +
      '</title>' +
      rect(0, 0, 1200, h, 'white') +
      '<g font-family="Helvetica Neue, Arial, sans-serif">' +
      body +
      '</g></svg>\n',
    { flag: 'wx' },
  )
}
const header = (tag, title, note) =>
  text(46, 43, tag, 15, teal, 700) +
  text(45, 88, title, 34, ink, 700) +
  text(46, 121, note, 18, muted)
const legend = (y) =>
  classes
    .map(
      (name, i) => rect(48 + i * 153, y - 15, 16, 16, palette[i]) + text(73 + i * 153, y, name, 17),
    )
    .join('')
function grid(data, x0, y0, size, fill, flows = false) {
  const minX = Math.min(...data.map((d) => d.x)),
    minZ = Math.min(...data.map((d) => d.z))
  let s = '',
    paths = ''
  for (const d of data) {
    const x = x0 + (d.x - minX) * size,
      y = y0 + (d.z - minZ) * size
    s += rect(x, y, size, size, fill(d))
    if (flows && d.ports) {
      const cx = x + size / 2,
        cy = y + size / 2
      for (let k = 0; k < 4; k++)
        if (d.ports & (1 << k))
          paths += line(
            cx,
            cy,
            cx + ([-1, 1, 0, 0][k] * size) / 2,
            cy + ([0, 0, -1, 1][k] * size) / 2,
            '#fff',
            2,
          )
    }
  }
  return '<g shape-rendering="crispEdges">' + s + '</g>' + paths
}
const fill = (d) => palette[d.terrain + 2]
const pct = (n) => (n * 100).toFixed(1) + '%'
const sum = (a, key) => a.reduce((s, p) => s + p[key], 0)
export function offline(prefix) {
  const rows = read(prefix + 'windows.csv')
  const all = rows.filter((d) => d.j === 0),
    active = rows.filter((d) => d.j === 1)
  assert.equal(all.length, 64)
  const first = readFileSync(prefix + 'offline-cells.csv', 'utf8')
    .split('\n', 8193)
    .slice(1)
    .map((line) => {
      const [i, j, t, id, x, z, terrain] = line.split(',').map(Number)
      assert.equal(i, 0)
      return { j, t, id, x, z, terrain }
    })
  const left = first.filter((p) => p.j === 0),
    right = first.filter((p) => p.j === 1)
  const base = new Map(left.map((p) => [p.id, p.terrain]))
  const changed = right.filter((p) => base.get(p.id) !== p.terrain)
  assert.equal(changed.length, all[0].changed)
  const title = 'How activity changes a growing landscape'
  let s = header(
    'EXP-0006    /    OFFLINE SIMULATION                                      WINDOW 00    ·    SEED 330600',
    title,
    '64 × 64 cells per map. Both histories start from the same nine cells and expand in the same order.',
  )
  for (const [j, label] of [
    'A    Empty activity',
    'B    One birth per round',
    'C    Landform changed',
  ].entries())
    s += text(46 + j * 362, 168, label, 20, ink, 600)
  s +=
    grid(left, 46, 187, 5.4, fill) +
    grid(right, 408, 187, 5.4, fill) +
    grid(right, 770, 187, 5.4, (d) => (base.get(d.id) === d.terrain ? '#e9edef' : orange))
  s += legend(574) + line(46, 605, 1153, 605, '#d4dce0')
  s += text(46, 642, 'Cumulative difference across 64 paired windows', 21, ink, 650)
  const sorted = all.slice().sort((a, b) => a.changed - b.changed)
  const ratio = sum(all, 'changed') / sum(all, 'targets')
  for (const p of [0, 0.4, 0.8]) {
    const y = 810 - p * 166
    s +=
      line(109, y, 841, y, '#d5dfe4') +
      text(95, y + 5, Math.round(p * 100) + '%', 14, muted, 400, 'end')
  }
  sorted.forEach((p, i) => {
    const h = (166 * p.changed) / p.targets
    s += rect(111 + i * 11.4, 810 - h, 9, h, p.i === 0 ? orange : blue)
  })
  s += text(
    110,
    836,
    'Window pairs ordered by changed fraction. Orange marks window 00.',
    15,
    muted,
  )
  s +=
    text(886, 717, pct(ratio), 42, orange, 700) +
    text(886, 747, 'of new cells changed class', 17, ink, 600) +
    text(
      886,
      775,
      sum(all, 'changed').toLocaleString('en-US') +
        ' of ' +
        sum(all, 'targets').toLocaleString('en-US'),
      17,
      muted,
    )
  s += text(
    46,
    884,
    'Each simulated birth changes the round input. Subsequent rounds inherit earlier differences. No live beacon was used.',
    16,
    muted,
  )
  save(prefix + 'offline.svg', title, 912, s)
  const fields = [
    'seaCells',
    'river',
    'lakeCells',
    'plain',
    'plateau',
    'slope',
    'steep',
    'lone',
    'largest',
    'coast',
    'maxLength',
    'wood',
    'ore',
    'links',
    'open',
    'rises',
    'broken',
    'cycles',
    'overLimit',
    'changed',
    'heights',
    'stock',
    'ports',
  ]
  const stats = {}
  for (const [j, set] of [all, active].entries()) {
    stats[j] = {}
    for (const f of fields) {
      const seq = set.slice().sort((a, b) => a[f] - b[f])
      stats[j][f] = {
        total: sum(set, f),
        mean: sum(set, f) / set.length,
        min: seq[0][f],
        minWindow: seq[0].i,
        max: seq.at(-1)[f],
        maxWindow: seq.at(-1).i,
      }
    }
  }
  writeFileSync(prefix + 'distribution.json', JSON.stringify(stats, null, 2) + '\n', { flag: 'wx' })
}
// Trace the measured connected reach in this sample. A longer or branched
// sample needs a different layout, never silently drop a downstream cell.
function waterProfile(prefix, cells) {
  const all = cells.filter((p) => p.ports)
  const incoming = new Set(
    all
      .filter((p) => p.side !== null)
      .map((p) => p.x + [-1, 1, 0, 0][p.side] + ',' + (p.z + [0, 0, -1, 1][p.side])),
  )
  const path = [all.find((p) => !incoming.has(p.x + ',' + p.z))]
  while (path.at(-1).side !== null) {
    const p = path.at(-1)
    const next = all.find(
      (q) => q.x === p.x + [-1, 1, 0, 0][p.side] && q.z === p.z + [0, 0, -1, 1][p.side],
    )
    assert(next && !path.includes(next) && p.out >= next.level)
    path.push(next)
  }
  assert(path.length === 4 && path.length === all.length && path.at(-1).kind === 4)
  const title = 'Water level along the revealed channel'
  let s = header(
    'EXP-0006    /    VARA DEV                                      ROUND ' + path[0].t,
    title,
    'Measurements in decimetres. Each marked boundary connects an upstream outlet to the next cell.',
  )
  const y = (v) => 560 - (v - 18) * 17
  const x = (i) => 225 + i * 255
  s +=
    rect(45, 152, 18, 15, blue) +
    text(73, 166, 'Water level', 17) +
    rect(244, 152, 18, 15, orange) +
    text(272, 166, 'Mean terrain height', 17)
  for (const v of [20, 25, 30, 35, 40])
    s += line(98, y(v), 1118, y(v), '#dbe2e5') + text(83, y(v) + 5, v, 16, muted, 400, 'end')
  for (const [i, p] of path.entries()) {
    const pos = x(i)
    if (i) {
      const prior = path[i - 1],
        edge = pos - 127.5
      s +=
        line(edge, 198, edge, 559, '#d7dfe5') +
        line(pos - 255, y(prior.height), pos, y(p.height), orange, 3)
      s +=
        line(pos - 255, y(prior.level), edge, y(prior.out), blue, 4) +
        line(edge, y(prior.out), pos, y(p.level), blue, 4)
      s +=
        rect(edge - 5, y(prior.out) - 5, 10, 10, blue) +
        text(edge, y(prior.out) + 28, prior.out, 15, blue, 600, 'middle')
    }
  }
  for (const [i, p] of path.entries()) {
    const pos = x(i)
    for (const [value, color, shift] of [
      [p.height, orange, -16],
      [p.level, blue, 32],
    ]) {
      s +=
        '<circle cx="' +
        pos +
        '" cy="' +
        y(value) +
        '" r="6" stroke="white" stroke-width="2" fill="' +
        color +
        '"/>' +
        text(pos, y(value) + shift, value, 18, color, 650, 'middle')
    }
    s +=
      text(pos, 598, p.id, 19, ink, 650, 'middle') +
      text(pos, 623, p.kind === 6 ? 'River' : 'Blocked outlet · pond', 16, muted, 400, 'middle')
  }
  s += text(
    46,
    680,
    'The channel ends in local storage. Water levels keep falling or stay level even where mean terrain height rises.',
    17,
    ink,
  )
  save(prefix + 'water.svg', title, 712, s)
}
export function chain(prefix) {
  const report = JSON.parse(readFileSync(prefix + 'replay.json'))
  const cells = read(prefix + 'cells.csv'),
    totals = read(prefix + 'totals.csv'),
    pairs = read(prefix + 'pairs.csv')
  const first = cells.find((c) => c.t === 1)
  waterProfile(prefix, cells)
  const rows = cells.filter((p) => Math.abs(p.x - first.x) <= 20 && Math.abs(p.z - first.z) <= 20)
  const start = rows.filter((p) => p.t === 0)
  assert.equal(start.length, 9)
  const title = 'Landforms revealed on the shared DEV chain'
  let s = header(
    'EXP-0006    /    VARA DEV                                      ABI 33    ·    SURFACE 5',
    title,
    'One exploration area, shown at 16 m per cell. White lines mark river connections. Unrevealed space is blank.',
  )
  const n = Math.max(...totals.map((r) => r.t))
  s +=
    text(46, 168, 'A    Final terrain', 20, ink, 650) +
    text(605, 168, 'B    First reveal by round', 20, ink, 650)
  const ramp = (t) =>
    !t ? '#df884a' : 'hsl(' + (178 + (40 * t) / n) + ' 45% ' + (90 - (65 * t) / n) + '%)'
  s += grid(rows, 46, 187, 20, fill, true) + grid(rows, 605, 187, 20, (d) => ramp(d.t))
  s += legend(711)
  const y = 749
  for (let i = 0; i <= n; i++) {
    const x = 46 + 76 * i
    s +=
      rect(x, y, 70, 21, ramp(i)) +
      text(x + 35, y + 43, i === 0 ? 'Origin' : i, 15, muted, 400, 'middle')
  }
  assert(totals.every((r) => r.expired === (r.awarded === 0)))
  const skipped = totals.filter((r) => r.expired).map((r) => r.t)
  s += text(
    46,
    837,
    rows.length +
      ' cells shown, including 9 at genesis. The other 11 origins are outside the map. No cells were issued in round ' +
      skipped.join(', ') +
      '.',
    16,
    muted,
  )
  save(prefix + 'chain.svg', title, 868, s)
  let b = header(
    'EXP-0006    /    PAIRED REPLAY                                      ABI 33    ·    VARA DEV',
    'What changed when new activity was removed?',
    'Each pair keeps the actual history up to that round, journeys, Gear samples, beacon signature and approved cells.',
  )
  const groups = totals.filter((r) => r.accepted > 0)
  const colors = [blue, teal, orange]
  for (const [j, name] of ['Landform class', 'Mean height', 'Initial stocks'].entries())
    b += rect(46 + 226 * j, 151, 16, 16, colors[j]) + text(71 + 226 * j, 166, name, 17)
  const labels = {
    2: 'Birth',
    3: 'Stationary purchase',
    4: 'Harvest and clearing',
    5: 'Partial purchase',
    13: 'Harvest limit',
  }
  groups.forEach((p, i) => {
    const y = 212 + i * 101
    const cohort = pairs.filter((c) => c.t === p.t)
    const d = report.differences.find((d) => d.t === p.t)
    assert.equal(cohort.length, d.targets)
    b +=
      text(46, y + 21, 'R' + p.t + '    ' + labels[p.t], 19, ink, 600) +
      text(
        46,
        y + 48,
        p.accepted + (p.accepted === 1 ? ' event' : ' events') + '  /  ' + d.targets + ' cells',
        16,
        muted,
      )
    for (const [j, v] of [d.changed, d.heights, d.stock].entries()) {
      const w = (v / d.targets) * 670
      b +=
        rect(328, y + 24 * j, 670, 15, '#edf1f2') +
        rect(328, y + 24 * j, w, 15, colors[j]) +
        text(1013, y + 14 + 24 * j, v + ' / ' + d.targets, 16, ink, 550)
    }
  })
  const y0 = 230 + groups.length * 101
  b +=
    line(46, y0, 1150, y0, '#c8d1d7') +
    text(
      46,
      y0 + 38,
      'Award slots and discoverers were unchanged. The control is an offline replay of each individual round.',
      16,
      muted,
    )
  save(prefix + 'effects.svg', 'Isolated effect of new activity', y0 + 72, b)
}
if (import.meta.main) {
  const [mode, prefix] = process.argv.slice(2)
  if (mode === 'offline') offline(prefix)
  else {
    assert.equal(mode, 'chain')
    chain(prefix)
  }
}
