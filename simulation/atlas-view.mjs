// Offline atlas. Produce a self-contained, network-free canvas with batch and provenance controls.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
const [fixture, base, target] = process.argv.slice(2)
const report = JSON.parse(readFileSync(base + '-stats.json'))
const { maps } = JSON.parse(readFileSync(fixture))
function pack(name) {
  const raw = readFileSync(base + '-' + name + '.jsonl')
  assert.equal(createHash('sha256').update(raw).digest('hex'), report[name].sha256)
  const data = Array(65536)
  for (const row of raw.toString().trim().split('\n')) {
    const c = JSON.parse(row)
    data[(c.z + 128) * 256 + c.x + 128] = [
      ...c.cornersDm,
      c.forest,
      c.terrain,
      c.ports,
      c.round,
      c.heightDm,
      c.reliefDm,
      c.family,
    ]
  }
  return data
}
const payload = gzipSync(
  JSON.stringify({ single: pack('single'), twelve: pack('twelve'), maps, report }),
).toString('base64')
async function atlas() {
  const bytes = Uint8Array.from(atob(document.getElementById('payload').textContent), (x) =>
    x.charCodeAt(0),
  )
  const db = await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
  ).json()
  const $ = (s) => document.querySelector(s)
  const num = (n) => n.toLocaleString('en-US')
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
  const mix = (a, b, t) => a + (b - a) * clamp(t)
  const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t))
  const tag = ['河流', '内陆水体', '海域', '低平地', '高平地', '坡地或岸边', '陡峭地']
  const category = (t) => (t <= 0 ? 0 : t <= 2 ? 1 : t - 1)
  const palette = ['#277fa8', '#94c87e', '#bd9462', '#635665']
  const local = { x: 23, y: 33, n: 17 },
    full = { x: 0, y: 0, n: 256 }
  const cache = new Map()
  function canvas(w, h = w) {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    return c
  }
  function relief(name, box) {
    const id = name + box.n
    if (cache.has(id)) return cache.get(id)
    const n = box.n,
      s = n === 17 ? 96 : 8,
      N = n * s,
      field = db[name]
    const c = canvas(N),
      ctx = c.getContext('2d'),
      frame = ctx.createImageData(N, N)
    const at = (x, y) => field[(box.y + clamp(y, 0, n - 1)) * 256 + box.x + clamp(x, 0, n - 1)]
    const line = (a, b, t) => a + (b - a) * t
    const interp = (a, b, d, e, u, v) => line(line(a, b, u), line(d, e, u), v)
    const grid = (x, y, i) => {
      const ix = Math.floor(x),
        iy = Math.floor(y)
      return interp(
        at(ix, iy)[i],
        at(ix + 1, iy)[i],
        at(ix, iy + 1)[i],
        at(ix + 1, iy + 1)[i],
        x - ix,
        y - iy,
      )
    }
    let rand = 2831
    const noise = () => (rand = (Math.imul(1664525, rand) + 1013904223) >>> 0) / 4294967296
    // Colour the interpolated surface. Exact categories stay available on a separate layer.
    const lut = Array.from({ length: 511 }, (_, i) => {
      const h = i - 180
      if (h <= 0) return blend([71, 174, 177], [14, 67, 104], Math.pow(-h / 98, 0.65))
      if (h < 6) return blend([229, 213, 163], [168, 189, 114], h / 6)
      if (h < 80) return blend([168, 189, 114], [145, 161, 89], (h - 6) / 74)
      if (h < 152) return blend([145, 161, 89], [184, 161, 110], (h - 80) / 72)
      return blend([184, 161, 110], [230, 224, 204], (h - 152) / 115)
    })
    const woods = [30, 91, 63],
      rock = [161, 143, 119]
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const p = at(x, y)
        const [a, b, d, e] = p
        const slopes = [0, 1, 2, 3].map((k) => {
          const xx = x + (k & 1) - 0.5,
            yy = y + (k >> 1) - 0.5
          return [
            grid(xx + 0.5, yy, 8) - grid(xx - 0.5, yy, 8),
            grid(xx, yy + 0.5, 8) - grid(xx, yy - 0.5, 8),
            grid(xx + 2, yy, 8) - grid(xx - 2, yy, 8),
            grid(xx, yy + 2, 8) - grid(xx, yy - 2, 8),
          ]
        })
        const gradient = (i, u, v) =>
          interp(slopes[0][i], slopes[1][i], slopes[2][i], slopes[3][i], u, v)
        for (let j = 0; j < s; j++)
          for (let i = 0; i < s; i++) {
            const u = (i + 0.5) / s,
              v = (j + 0.5) / s
            const h = interp(a, b, d, e, u, v)
            const X = x + u - 0.5,
              Y = y + v - 0.5
            const gx = gradient(2, u, v),
              gy = gradient(3, u, v)
            const w = n === 17 ? 0.1 : 0.47
            const dx = line(gradient(0, u, v), line(b - a, e - d, v), w),
              dy = line(gradient(1, u, v), line(d - a, e - b, u), w)
            const slope = Math.sqrt(dx * dx + dy * dy)
            const stone = clamp((slope - 12) / 35) * 0.74
            const forest =
              clamp((grid(X, Y, 4) + 145) / 900) * clamp(1 - (h - 110) / 110) * (1 - stone)
            const lit =
              ((dx + dy) * 0.47) / Math.sqrt(184 + slope * slope) +
              ((gx + gy) * 0.19) / Math.sqrt(2500 + gx * gx + gy * gy)
            const grain = noise() - 0.5
            const sea = h <= 0 && (p[5] === 0 || (p[5] > 0 && grid(X, Y, 8) <= 0))
            const base = lut[clamp(Math.round(sea ? h : Math.max(1, h)), -180, 330) + 180]
            const shade = sea
              ? 1 + 0.042 * grain
              : 1 + lit * 0.63 + grain * (0.07 + 0.16 * forest + 0.08 * stone)
            const k = 4 * ((y * s + j) * N + x * s + i)
            for (let l = 0; l < 3; l++) {
              const color = sea ? base[l] : line(line(base[l], rock[l], stone), woods[l], forest)
              frame.data[k + l] = color * shade + (l === 2 ? Math.max(0, -lit) * 18 : 0)
            }
            frame.data[k + 3] = 255
          }
      }
    ctx.putImageData(frame, 0, 0)
    // Stipples are symbols of woodland density. No individual tree positions are inferred.
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const p = at(x, y)
        if (!p[10]) continue
        for (let i = 0; i < Math.floor((s * s) / (n === 17 ? 57 : 11)); i++) {
          const u = noise(),
            v = noise()
          const density =
            clamp((grid(x + u - 0.5, y + v - 0.5, 4) + 80) / 860) * clamp((55 - p[9]) / 42)
          if (noise() > density) continue
          if (interp(...p.slice(0, 4), u, v) < 3) continue
          const tx = (x + u) * s,
            ty = (y + v) * s,
            r = (0.6 + noise()) * (n === 17 ? 2.95 : 1.12)
          for (const [shift, style] of [
            [0.55, '#1b342e66'],
            [0, p[10] === 1 ? '#164737b0' : '#25573599'],
            [-0.35, '#8aaf5266'],
          ]) {
            ctx.fillStyle = style
            ctx.beginPath()
            ctx.arc(tx + r * shift, ty + r * shift, r * (shift < 0 ? 0.68 : 1), 0, 7)
            ctx.fill()
          }
        }
      }
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const rivers = new Path2D(),
      ponds = new Path2D()
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const p = at(x, y),
          X = (x + 0.5) * s,
          Y = (y + 0.5) * s
        if (p[5] === -1) {
          ponds.moveTo(X + 0.43 * s, Y)
          ponds.ellipse(X, Y, 0.43 * s, 0.34 * s, 0, 0, 7)
        }
        if (!p[6]) continue
        const ends = []
        for (let side = 0; side < 4; side++)
          if (p[6] & (1 << side))
            ends.push([X + [-0.5, 0.5, 0, 0][side] * s, Y + [0, 0, -0.5, 0.5][side] * s])
        if (ends.length === 2) {
          rivers.moveTo(...ends[0])
          rivers.quadraticCurveTo(X, Y, ...ends[1])
        } else
          for (const point of ends) {
            rivers.moveTo(...point)
            rivers.lineTo(X, Y)
          }
      }
    for (const [w, color] of [
      [0.46, '#e1d3a6'],
      [0.325, '#136886'],
      [0.17, '#5bc0cf'],
    ]) {
      ctx.strokeStyle = color
      ctx.lineWidth = w * s
      ctx.stroke(rivers)
    }
    ctx.fillStyle = '#227d99'
    ctx.fill(ponds)
    cache.set(id, c)
    return c
  }
  const output = $('canvas'),
    ctx = output.getContext('2d'),
    slider = $('input')
  const names = ['中心螺旋', '十二处扩散', '五人实测局部', '扩散过程', '算法对照']
  const keys = ['single', 'twelve', 'local', 'stages', 'compare']
  const fixed = keys.indexOf(location.hash.slice(1))
  let choice = Math.max(fixed, 0),
    hover
  const label = (text, x, y, size, color = '#173d36', weight = 500, align = 'left') => {
    ctx.font = weight + ' ' + size + 'px "PingFang SC",sans-serif'
    ctx.textAlign = align
    ctx.fillStyle = color
    ctx.fillText(text, x, y)
  }
  function panel(name, box, x, y, size, limit, mode = 0, marks = false) {
    const n = box.n,
      s = size / n,
      data = db[name]
    ctx.fillStyle = '#d4ddd6'
    ctx.fillRect(x, y, size, size)
    if (mode === 0) ctx.drawImage(relief(name, box), x, y, size, size)
    let count = 0
    const counts = [0, 0, 0, 0]
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        const k = (b + box.y) * 256 + a + box.x,
          p = data[k]
        const visible = p[7] <= limit
        if (visible) count++
        if (!visible || mode) {
          const bin = mode <= 1 ? category(p[5]) : db.maps[mode - 2][k]
          if (visible) counts[bin]++
          ctx.fillStyle = visible ? palette[bin] : '#d4ddd6'
          ctx.fillRect(x + a * s, y + b * s, s, s)
        }
      }
    if (choice === 4) {
      const c = db.report.single.classes
      const expected =
        mode === 1
          ? [c[0] + c[1] + c[2], c[3] + c[4], c[5], c[6]]
          : ['water', 'plain', 'slope', 'steep'].map(
              (f) => (mode === 2 ? db.report.baseline : db.report.candidate)[f] * 65536,
            )
      if (counts.some((v, i) => v !== expected[i])) throw Error('Mismatched comparison layer')
    }
    if (marks) {
      for (const [i, o] of db.report[name].centers.entries()) {
        const r = i ? 1 : 8
        ctx.strokeStyle = '#102a2d'
        ctx.lineWidth = 5
        const rect = [
          x + (128 + o.x - r) * s,
          y + (128 + o.z - r) * s,
          (2 * r + 1) * s,
          (2 * r + 1) * s,
        ]
        ctx.strokeRect(...rect)
        ctx.strokeStyle = '#ffe484'
        ctx.lineWidth = 2
        ctx.strokeRect(...rect)
      }
    }
    return count
  }
  function draw() {
    const step = +slider.value,
      compact = choice >= 3,
      name = choice === 0 || choice === 4 ? 'single' : 'twelve',
      box = choice === 2 ? local : full
    const w = compact ? 1696 : 1120
    output.width = w * 2
    output.height = (compact ? 825 : 1240) * 2
    ctx.scale(2, 2)
    ctx.fillStyle = '#f9f7ed'
    ctx.fillRect(0, 0, w, 1300)
    const title = [
      '从一处向外螺旋',
      '从十二处发源地向外扩散',
      '五人七轮走过的河谷',
      '五人实测之后，十二处如何连成一片',
      '同一条螺旋路线，三种地表',
    ][choice]
    const sub = [
      '单中心  ·  全部为 JS 模拟  ·  沿用早期对比实验第 0 窗口',
      '金框圈出 388 格实测范围，其余 65,148 格为 JS 模拟',
      '首个发源地  ·  9 格创世与 280 格新探索  ·  全部来自 DEV 实测',
      '第一幅仅含实测。后两幅为 JS 离线续推，每批最多 20 格。浅灰表示尚未探索。',
      '坐标、32 字节取样与批次相同，各版本分别计算创世。三图均为 JS 模拟。',
    ][choice]
    label(title, 48, 55, 34, '#173d36', 700)
    label(sub, 48, 93, 19, '#46655a')
    label(
      choice === 4 ? 'EXP-0005   /   EXP-0008' : 'STDiff     /     ABI 37',
      w - 48,
      52,
      19,
      '#336959',
      650,
      'right',
    )
    const times = choice === 2 ? 7 : db.report[name].batches
    hover = null
    if (!compact) {
      const count = panel(name, box, 48, 124, 1024, step, $('select').selectedIndex, choice === 1)
      label(
        num(count) + ' 格   ·   ' + box.n + ' × ' + box.n,
        w - 48,
        93,
        19,
        '#46655a',
        500,
        'right',
      )
      hover = { box, name, step }
      const legend = $('select').selectedIndex
        ? ['水域', '平地', '坡岸', '陡地']
        : ['海域', '河湖', '林地', '草地', '岩坡']
      const colors = $('select').selectedIndex
        ? palette
        : ['#155478', '#49a9c2', '#39693e', '#9aaa62', '#ab9073']
      legend.forEach((v, i) => {
        ctx.fillStyle = colors[i]
        ctx.fillRect(48 + i * 99, 1179, 20, 20)
        label(v, 78 + i * 99, 1197, 18)
      })
      label(
        choice === 2
          ? '实测局部   /   其余 11 处各有 9 格创世地'
          : '地形晕渲   /   色彩与河宽为示意，地类以分类图为准',
        1072,
        1197,
        17,
        '#48655b',
        500,
        'right',
      )
      $('output').textContent =
        (choice === 2 ? '实测轮次 ' : '批次 ') + step + ' / ' + times + '　' + num(count) + ' 格'
    } else {
      for (let i = 0; i < 3; i++) {
        const x = 48 + 544 * i
        const t = choice === 3 ? [7, 821, 3265][i] : 3277
        const count = panel(
          name,
          full,
          x,
          188,
          512,
          t,
          choice === 3 ? (i === 0 ? 1 : 0) : [2, 3, 1][i],
          choice === 3 && i === 0,
        )
        label(
          choice === 3
            ? ['七轮实测', '续推至约四分之一', '初始区域填满'][i]
            : ['旧地表 4', '早期候选', 'ABI 37 · 地表 6'][i],
          x,
          161,
          24,
          '#173d36',
          650,
        )
        const p = [
          db.report.baseline.plain,
          db.report.candidate.plain,
          (db.report.single.classes[3] + db.report.single.classes[4]) / 65536,
        ][i]
        label(
          choice === 3 ? num(count) + ' 格' : '平地 ' + (100 * p).toFixed(2) + '%',
          x + 512,
          161,
          19,
          '#46655a',
          500,
          'right',
        )
      }
      if (choice === 4)
        ['水域', '平地', '坡地及岸边', '陡峭地'].forEach((v, i) => {
          ctx.fillStyle = palette[i]
          ctx.fillRect(48 + 180 * i, 747, 24, 24)
          label(v, 84 + 180 * i, 768, 21)
        })
      else
        label(
          '金框标出 12 处起点。左上方最大的方块为 17 × 17 格，其余 11 处各有 3 × 3 格。',
          48,
          767,
          21,
        )
      label('256 × 256   /   65,536 格', w - 48, 767, 20, '#46655a', 500, 'right')
    }
    document.title = title
  }
  function choose(i) {
    choice = i
    const times = [3277, 3265, 7, 0, 0][i]
    slider.max = String(times)
    slider.value = String(times)
    $('section').hidden = !times
    document.querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-pressed', i === j))
    $('#tip').textContent = ''
    draw()
  }
  for (const [i, name] of names.entries()) {
    const b = document.createElement('button')
    b.textContent = name
    b.onclick = () => choose(i)
    $('nav').appendChild(b)
  }
  output.onpointermove = (e) => {
    if (!hover) return
    const { box, name, step } = hover
    const r = output.getBoundingClientRect()
    const x = Math.floor(((((e.clientX - r.left) * 1120) / r.width - 48) * box.n) / 1024)
    const y = Math.floor(((((e.clientY - r.top) * 1240) / r.height - 124) * box.n) / 1024)
    if (x < 0 || y < 0 || x >= box.n || y >= box.n) {
      $('#tip').textContent = ''
      return
    }
    const a = x + box.x,
      b = y + box.y,
      p = db[name][b * 256 + a]
    $('#tip').textContent =
      '(' +
      [a - 128, b - 128].join(', ') +
      ')　' +
      (p[7] > step
        ? '未探索'
        : [
            name === 'twelve' && p[7] <= 7 ? 'DEV 实测' : 'JS 模拟',
            p[7] ? '第 ' + p[7] + ' 批' : '创世',
            tag[p[5] + 2],
            '高程 ' + p[8] / 10 + ' 米',
            '起伏 ' + p[9] / 10 + ' 米',
          ].join('　'))
  }
  slider.oninput = draw
  $('select').onchange = draw
  if (fixed >= 0) document.body.className = 'print'
  choose(choice)
}
const html = `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{background:#e8ede8;margin:0;color:#214c42;font:16px system-ui}
header{padding:12px 6px 0;text-align:center;position:sticky;top:0;background:#e8ede8}
button,select{border:0;font:inherit;background:#fff;color:inherit;padding:7px 12px;margin:2px;cursor:pointer;border-radius:5px}
button[aria-pressed=true]{background:#194f44;color:#fff}
canvas{display:block;margin:auto;width:min(100%, 1180px)}
input{width:min(40vw,460px);accent-color:#214c42;vertical-align:middle}
#tip{min-height:28px;font-size:15px}
.print header{display:none}.print canvas{width:100%;margin:0}
</style><header><nav></nav><section><select><option>地形晕渲</option><option>地貌分类</option></select> <input aria-label="批次" type="range" min="0"> <output></output></section><div id="tip"></div></header><canvas></canvas><script type="application/octet-stream" id="payload">${payload}</script><script>(${atlas.toString()})()</script></html>`
writeFileSync(target, html, { flag: 'wx' })
