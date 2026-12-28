// Render the same paired window and category bins as the measurement runner.
import { run } from './terrain-run.js'

const index = Number(process.argv[2] ?? 0)
if (!Number.isInteger(index) || index < 0 || index >= 512)
  throw Error('Expected a window index from 0 to 511')
const size = 256,
  seed = 800000
const { baseline, candidate, maps } = run(index, size, seed, true)
const colors = ['#277fa8', '#94c87e', '#bd9462', '#635665']
const legend = ['水域', '平地', '坡地及岸边', '陡峭地']
const pct = (x) => (x * 100).toFixed(2) + '%'
function map(grid) {
  const paths = ['', '', '', '']
  for (let i = 0; i < grid.length;) {
    const x = i % size,
      y = Math.floor(i / size)
    let n = 1
    while (x + n < size && grid[i + n] === grid[i]) n++
    paths[grid[i]] += 'M' + x + ' ' + y + 'h' + n + 'v1h-' + n + 'z'
    i += n
  }
  return paths.map((d, i) => '<path fill="' + colors[i] + '" d="' + d + '"/>').join('')
}
function panel(key, label, m) {
  const x = key ? 592 : 48
  return `<g transform="translate(${x} 0)">
  <text y="140" font-weight="600" font-size="22">${label}</text>
  <text x="512" y="140" text-anchor="end" fill="#49605a">平地 ${pct(m.plain)}</text>
  <g transform="translate(0 160) scale(2)" shape-rendering="crispEdges">${map(maps[key])}</g>
  <text y="707">孤立格 ${pct(m.lone)}</text>
  <text x="512" y="707" text-anchor="end">最大连片平地 ${pct(m.largest)}</text>
  </g>`
}
console.log(`<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="798" viewBox="0 0 1152 798">
<title>同一探索路径下的两种地貌生成结果</title>
<rect width="1152" height="798" fill="#f7f7f1"/>
<g font-family="PingFang SC, Noto Sans CJK SC, sans-serif" fill="#183f3c" font-size="17">
<text x="48" y="56" font-size="32" font-weight="700">同一条探索路线，两种地貌</text>
<text x="48" y="89" fill="#49605a">EXP-0005　/　合成窗口 ${index}　/　种子 ${seed + index}　/　256 × 256 格</text>
${legend.map((name, i) => `<rect x="${657 + 110 * i}" y="44" width="17" height="17" rx="3" fill="${colors[i]}"/><text x="${681 + 110 * i}" y="59">${name}</text>`).join('')}
${panel(0, '当前算法 · 地表 4', baseline)}
${panel(1, '候选算法 · 共享顶点与坡向延续', candidate)}
<path stroke="#ccd9d2" d="M48 735H1104"/>
<text x="48" y="767" fill="#49605a" font-size="16">从中心向外螺旋探索，每轮最多 20 格。比例按本窗口总面积计算。颜色只表示地貌类别，未叠加植被和产权。</text>
</g></svg>`)
