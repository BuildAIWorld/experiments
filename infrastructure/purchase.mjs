// Run against published, byte-checked npm files. No workspace source or network.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'

function load(file, digest) {
  const bytes = readFileSync(join(process.argv[2], '@myaiworld', file))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest)
  return bytes.toString().replaceAll('export function ', 'function ')
}

const grid = load(
  'protocol/dist/worldGrid.js',
  '7832158b8c1af42bdd73d004b9864aa26c026459a10699213b8d88d4c043c82b',
)
const original = load(
  'game-core/dist/frontier.js',
  '770a30c1d967e0f9773da2a9ad5a63ca4307bbc86879cb5d700596d780be6d22',
)
const planner = original
  .replace("import { worldNeighbors, worldPoint } from '@myaiworld/protocol';", '')
  .replace('targetLimit > 8', 'targetLimit > 18')
  .replace('limit > 256', 'limit > 1024')

function measure(n, layout, repetitions, seed = 0) {
  const map = new Map()
  const spread = layout === 'spread'
  const side = spread ? 128 : 16
  for (let z = 0; z < side; z++) {
    for (let x = 0; x < side; x++) {
      map.set(
        worldId(x, z),
        BigInt(
          1 +
            (((x * 17 + seed * 13) ^
              (z * 31 + seed * 7) ^
              (Math.imul(seed, (x + 13) * (z + 3) * 2654435761) >>> 18)) %
              8),
        ),
      )
    }
  }
  const step = spread ? 16 : 1
  const cell = (x, z) => worldId(1 + step * x, 1 + step * z)
  const start = cell(2, 2)
  const targets = [
    [0, 0],
    [0, 2],
    [0, 4],
    [2, 4],
    [4, 4],
    [4, 2],
    [4, 0],
    [2, 0],
    [0, 1],
    [4, 3],
    [3, 0],
    [1, 4],
    [0, 3],
    [4, 1],
    [1, 0],
    [3, 4],
    [1, 1],
    [3, 3],
  ]
    .slice(0, n)
    .map(([x, z]) => cell(x, z))
  const times = []
  let fare, steps
  for (let r = 0; r < repetitions; r++) {
    const before = performance.now()
    const result = planPurchase(map, start, targets, 512, n)
    times.push(Math.round((performance.now() - before) * 10) / 10)
    if (
      !targets.every((v) => result.path.includes(v)) ||
      !targets.includes(result.path.at(-1)) ||
      result.steps > 512 ||
      result.path[0] !== start ||
      (r && (result.fare !== fare || steps !== result.steps))
    )
      throw Error('route')
    fare = result.fare
    steps = result.steps
  }
  return { n, layout, seed, times, steps, fare: String(fare) }
}

const workload = [grid, planner, measure.toString()].join('\n')
const sizes = [8, 10, 12, 13, 14, 15, 16, 17, 18]
if (process.argv[3] === '--browser') {
  // Load this generated file only in a temporary browser profile.
  console.log(`<!doctype html><meta charset=utf-8><pre id="report"></pre><script>
  const source = ${JSON.stringify(workload)}
  const series = ${process.argv.includes('--series')}
  const run = (n,layout,seed=0)=>new Promise(resolve=>{
    const url=URL.createObjectURL(new Blob([source,';postMessage(measure('+n+',"'+layout+'",'+(series?1:3)+','+seed+'))'],{type:'text/javascript'}))
    const worker=new Worker(url)
    const timer=setTimeout(()=>done({n,layout,timeout:true}),12000)
    function done(v) { clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(url);resolve(v) }
    worker.onmessage=e=>done(e.data)
    worker.onerror=e=>done({error:e.message,n,layout})
  })
  ;(async()=>{
    for(const layout of (series?['spread']:['cluster','spread'])) {
      for(const n of (series?[12,14,16]:${JSON.stringify(sizes)})) {
        if(n>16)break
        for(let i=0; i<(series?20:1); i++){
          const out=await run(n,layout,i)
          report.textContent+=JSON.stringify(out)+'\\n'
          if(out.timeout || out.error) {document.title='failed';return}
        }
      }
    }
    document.title='done'
  })()
  </script>`)
} else {
  for (const layout of ['cluster', 'spread'])
    for (const n of sizes) {
      const out = await new Promise((resolve, reject) => {
        const script =
          workload +
          '\n;require("node:worker_threads").parentPort.postMessage(measure(' +
          n +
          ',"' +
          layout +
          '",' +
          '3,0))'
        const worker = new Worker(script, {
          eval: true,
          resourceLimits: { maxOldGenerationSizeMb: 512 },
        })
        const timer = setTimeout(() => done({ n, layout, timeout: true }), 12000)
        function done(result) {
          clearTimeout(timer)
          worker.terminate()
          resolve(result)
        }
        worker.once('message', done)
        worker.once('error', (error) =>
          error.code === 'ERR_WORKER_OUT_OF_MEMORY'
            ? done({ n, layout, memory: true })
            : reject(error),
        )
      })
      console.log(JSON.stringify(out))
      if (out.timeout || out.memory || Math.max(...out.times) > 3000) break
    }
}
