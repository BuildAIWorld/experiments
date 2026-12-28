import test from 'node:test'
import assert from 'node:assert/strict'
import { worldId as id } from '@myaiworld/protocol'
import { candidate } from './terrain.js'
import { origin, rings, stream } from './terrain-run.js'
import { survey } from './terrain-round.js'
import { schedule, simulatedSource } from './terrain-clock.js'
import { timing } from './terrain-timing.js'
import { drainage, trace } from './terrain-drainage.js'
import { channel } from './terrain-water.js'

const flat = [10, 10, 10, 10]
function river(side, level) {
  return {
    ports: 1 << side,
    cornersDm: flat,
    water: 3,
    moisture: 0,
    vein: 0,
    flow: {
      kind: 'river',
      level: level + 1,
      out: { side, level, bed: level - 1, cut: 11 - level },
    },
  }
}

test('two incoming streams constrain a new junction, enclosed hole and high bank', () => {
  const near = [river(1, 9), river(0, 6)]
  const r = new Uint8Array(32)
  const join = channel(flat, 10, near, 3, [2, 3], r, false, 10)
  assert.equal(join.flow.level, 6)
  assert.equal(join.flow.out.level, 5)
  assert.equal(join.flow.out.side, 2)
  r[15] = 1
  assert.equal(channel(flat, 10, near, 3, [2, 3], r, false, 10).flow.out.side, 3)
  assert.equal(channel(flat, 10, near, 3, [2], r, false, 5).flow.kind, 'blocked')
  const boundary = new Map([
    [id(-1, 0), near[0]],
    [id(1, 0), near[1]],
    ...[-1, 1].map((z) => [id(0, z), { cornersDm: flat, ports: 0, moisture: 0, vein: 0 }]),
  ])
  const world = candidate(boundary, [], [100, 100], 16384, true, 10)
  const p = world.batch(stream(42)([id(0, 0)])).rows.get(id(0, 0))
  assert.equal(p.flow.kind, 'enclosed')
  assert.equal(p.flow.level, 6)
  assert.deepEqual(
    p.flow.incoming.map((p) => p.level),
    [9, 6],
  )
  for (const [i, old] of boundary) assert.deepEqual(world.read(i), old)
  const cliff = channel([10, 60, 10, 60], 35, near, 1, [1, 2, 3], r, false, 10)
  assert.equal(cliff.flow.kind, 'lip')
  assert.equal(cliff.flow.level, null)
  assert.equal(cliff.flow.out, null)
  const sea = channel([10, -20, 10, -20], -5, near, 1, [1], r, false, 10)
  assert.equal(sea.flow.level, 0)
  assert.equal(sea.water, 1)
})

test('unknown legacy or invalid inlet aborts the entire batch without a partial debit', () => {
  for (const legacy of [true, false]) {
    const old = river(1, 9)
    if (legacy) delete old.flow
    else old.flow.out.bed++
    const world = candidate(new Map([[id(0, 0), old]]), [], [70, 90], 16384, true, 10)
    const input = stream(23)([id(-1, 0), id(1, 0)])
    assert.throws(() => world.batch(input), legacy ? /LEGACY_LEVEL/ : /INVALID_INLET/)
    assert.deepEqual(world.remaining(), [70, 90])
    assert.equal(world.read(id(-1, 0)), undefined)
    assert.equal(world.read(id(1, 0)), undefined)
    assert.deepEqual(world.read(id(0, 0)), old)
  }
})

test('fresh spring obligation, zero stocks, frozen outlet into unknown terrain', () => {
  const site = { x: 0, z: 0, dry: 63 }
  const { start } = origin(stream(2))
  const w = candidate(start, [site], [0, 0], 16384, true, 20)
  const row = w.batch(stream(34)([id(2, 0)])).rows.get(id(2, 0))
  assert.equal(row.flow.kind, 'spring')
  assert.deepEqual(row.initial, [0, 0])
  const upstream = river(1, 9)
  const world = candidate(new Map([[id(0, 0), upstream]]), [], [0, 0], 16384, true, 20)
  assert.equal(world.read(id(1, 0)), undefined)
  const p = world.batch(stream(129)([id(1, 0)])).rows.get(id(1, 0))
  assert.equal(p.flow.incoming[0].level, 9)
  assert.deepEqual(world.read(id(0, 0)), upstream)
})

test('reverse submission, prior batch immutability, conservation and replay with water levels', () => {
  const draw = stream(181)
  const { old, start } = origin(draw)
  const worlds = [0, 1].map(() => candidate(start, [], old.remaining(), 16384, true, 20))
  const history = new Map(start)
  const balance = old.remaining()
  for (const group of [...rings(32, 2)].slice(1)) {
    const input = draw(group.map((i) => id((i % 32) - 16, Math.floor(i / 32) - 16)))
    const a = worlds[0].batch(input)
    assert.deepEqual(a, worlds[1].batch(new Map([...input].reverse())))
    for (const [i, p] of a.rows) {
      history.set(i, p)
      for (let j = 0; j < 2; j++) balance[j] -= p.initial[j]
    }
    for (const [i, p] of history) assert.deepEqual(worlds[0].read(i), p)
    assert.deepEqual(worlds[0].remaining(), balance)
  }
  const metrics = trace(history, 20)
  assert.ok(metrics.rivers > 0)
  assert.equal(metrics.rises + metrics.broken + metrics.cycles + metrics.overLimit, 0)
})

test('retained adverse cases, both batch sizes and all four cut limits', () => {
  for (const [index, batchSize] of [
    [33, 20],
    [38, 1],
  ]) {
    const results = drainage(index, 910000, batchSize)
    for (const r of results.slice(1)) {
      assert.equal(r.rises + r.broken + r.cycles + r.overLimit, 0)
      assert.ok(r.rivers > 0)
    }
    assert.ok(results[4].lip > 0)
    assert.equal(results[4].totalLength, batchSize === 20 ? 118 : 58)
  }
})

function fixture(transform = (s) => s) {
  const end = 29,
    plan = schedule(end, { future: true, period: 10, timeout: 10 })
  const oracle = simulatedSource(plan, 0, 2)
  const { fresh } = origin(stream(91))
  const r = survey(
    fresh,
    1,
    end,
    (n, t) => (t === end ? oracle(n, t) : transform(oracle(n, t))),
    plan,
  )
  r.enter(23, 1, [id(2, 0)])
  return { r, world: fresh }
}
test('earliest knowledge, source identity, unproven or repeated sample and deadline', () => {
  for (const transform of [
    () => null,
    (s) => ({ ...s, known: 29 }),
    (s) => ({ ...s, round: 2 }),
    (s) => ({ ...s, slot: 31 }),
    (s) => ({ ...s, source: 31 }),
    (s) => ({ ...s, source: 20 }),
    (s) => ({ ...s, proven: false }),
    (s) => ({ ...s, bytes: new Uint8Array(32).fill(21) }),
    (s) => ({ ...s, finalized: 39 }),
    (s) => ({ ...s, finalized: undefined }),
    (s) => ({ ...s, bytes: new Uint8Array(32) }),
  ]) {
    const { r, world } = fixture(transform)
    const balance = world.remaining()
    for (const now of [29, 30, 34, 38]) assert.equal(r.settle(now), undefined)
    assert.equal(r.settle(39).refund, 1)
    assert.deepEqual(r.settle(60), r.settle(39))
    assert.deepEqual(world.remaining(), balance)
    assert.equal(world.read(id(2, 0)), undefined)
  }
})
test('an observed sample cannot be replaced while waiting for finality', () => {
  let changed = false
  const { r } = fixture((s) => (changed ? { ...s, bytes: new Uint8Array(32).fill(41) } : s))
  assert.equal(r.settle(30), undefined)
  changed = true
  assert.equal(r.settle(32), undefined)
  changed = false
  assert.equal(r.settle(34), undefined)
  assert.equal(r.settle(39).refund, 1)
})
test('original evidence can arrive late and a successful outcome cannot be withdrawn', () => {
  const { r, world } = fixture()
  const before = world.remaining()
  assert.equal(r.settle(30), undefined)
  assert.equal(r.settle(31), undefined)
  assert.deepEqual(world.remaining(), before)
  const result = r.settle(32)
  assert.equal(result.refund, 0)
  assert.equal(result.rows.size, 1)
  assert.deepEqual(fixture().r.settle(38), result)
  const after = world.remaining()
  assert.deepEqual(r.settle(41), result)
  assert.deepEqual(world.remaining(), after)
})
test('only an eligible new period settles and an early-knowledge guard changes waiting time', () => {
  assert.equal(timing({ future: false, timeout: 8 }).success, 2)
  assert.equal(timing({ future: false, timeout: 8 }, 4).success, 0)
  assert.equal(timing({ future: true, timeout: 2403 }, 4).refunds, 4)
  assert.equal(timing({ future: true, timeout: 2407, guard: 4 }, 4).refunds, 0)
  assert.equal(timing({ future: true, timeout: 2407, guard: 4 }, 4, 12).refunds, 10)
})
