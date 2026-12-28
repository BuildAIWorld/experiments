// Run in the historical EXP-0005 installation. Only coordinates cross versions.
import { rings, stream, run } from './terrain-run.js'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const [file] = process.argv.slice(2)
const seed = 800000
const random = stream(seed)
const batches = [...rings(256, 0)]
batches[0].sort((a, b) => a - b) // origin() draws in row order
const order = batches.flat()
assert.equal(new Set(order).size, 65536)
const draws = batches.flatMap((b) =>
  [...random(b).values()].map((r) => Buffer.from(r).toString('hex')),
)
const { baseline, candidate, maps } = run(0, 256, seed, true)
const spiral = [...rings(512, 0)].flat().map((i) => [(i % 512) - 256, (i >> 9) - 256])
const data = { seed, batches, draws, spiral, baseline, candidate, maps: maps.map((m) => [...m]) }
writeFileSync(file, JSON.stringify(data), { flag: 'wx' })
