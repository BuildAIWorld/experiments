import test from 'node:test'
import assert from 'node:assert/strict'
import { worldId as id, worldNeighbors } from '@myaiworld/protocol'
import { candidate } from './terrain.js'
import { stream, origin, rings, run } from './terrain-run.js'
import { survey } from './terrain-round.js'

function checkEdges(world, ids) {
  for (const i of ids) {
    const p = world.read(i)
    for (const [d, j] of worldNeighbors(i).entries()) {
      const q = world.read(j)
      if (!q) continue
      assert.equal((p.ports >> d) & 1, (q.ports >> (d ^ 1)) & 1)
      const side = 1 << (d >> 1)
      for (let k = 0; k < 4; k++)
        if (Number(!!(k & side)) === (d & 1)) {
          assert.equal(p.cornersDm[k], q.cornersDm[k ^ side])
        }
    }
  }
}
test('20 + 20 + 10 replay, reversed input, immutable old cells and stocks', () => {
  const draw = stream(418)
  const { fresh, start, old } = origin(draw)
  const reverse = candidate(start, [{ x: 0, z: 0 }], old.remaining())
  const history = new Map(start)
  const groups = [...rings(8, 0)].slice(1)
  let funds = old.remaining()
  for (const [k, group] of groups.entries()) {
    const input = draw(
      group.slice(0, k === 2 ? 10 : 20).map((i) => id((i % 8) - 4, Math.floor(i / 8) - 4)),
    )
    const { rows } = fresh.batch(input)
    assert.deepEqual(reverse.batch(new Map([...input].reverse())).rows, rows)
    for (const [i, p] of rows) {
      history.set(i, p)
      funds = funds.map((v, j) => v - p.initial[j])
    }
    assert.deepEqual(funds, fresh.remaining())
    for (const [i, p] of history) assert.deepEqual(fresh.read(i), p)
    assert.throws(() => fresh.batch(input), /DRAW/)
  }
  assert.equal(history.size, 59)
  checkEdges(fresh, history.keys())
  const p = fresh.read(id(0, 0))
  p.initial[0] = -1
  assert.deepEqual(fresh.read(id(0, 0)), start.get(id(0, 0)))
})
test('multi-front v4 migration across 127, hole, corner, branching and finite stock', () => {
  for (let k = 0; k < 64; k++) {
    const draw = stream(1300 + k)
    const site = { x: 125, z: -3 }
    const { old, start } = origin(draw, site)
    const arm = [id(127, -3), id(127, -4), id(127, -2), id(128, -2), id(128, -4)]
    const past = new Map([...start, ...old.batch(draw(arm))])
    const w = candidate(past, [{ ...site, dry: 5 }], [3, 2])
    const branch = [id(129, -4), id(129, -3), id(129, -2)]
    w.batch(draw(branch))
    const hole = id(128, -3)
    assert.equal(w.read(hole), undefined)
    w.batch(draw([hole]))
    for (const [i, p] of past) assert.deepEqual(w.read(i), p)
    checkEdges(w, [...past.keys(), ...branch, hole])
    for (const j of [0, 1])
      assert.equal(
        [...branch, hole].reduce((a, i) => a + w.read(i).initial[j], w.remaining()[j]),
        [3, 2][j],
      )
  }
})
test('same polar snapshot supports sea, mountain and plain with different future draws', () => {
  const site = { x: 0, z: -100000 }
  const { start, old } = origin(stream(2), site)
  const types = new Set()
  for (let k = 0; k < 1024; k++) {
    const w = candidate(start, [site], old.remaining())
    const i = id(2, site.z)
    assert.equal(w.read(i), undefined)
    const p = w.batch(stream(k + 1000)([i])).rows.get(i)
    types.add(p.terrain)
    if (p.water) assert.equal(p.initial[0], 0)
  }
  for (const t of [0, 1, 4]) assert.ok(types.has(t), String(t))
})
test('64 cells, final freshwater obligation, no partial commit on failure', () => {
  const { start } = origin(stream(55))
  const site = { x: 0, z: 0, dry: 63 }
  const line = Array.from({ length: 64 }, (_, i) => id(i + 2, 0))
  const w = candidate(start, [site], [0, 0])
  const draw = stream(81)
  assert.throws(() => w.batch(draw([id(2, 0), id(4, 0)])), /DISCONNECTED/)
  assert.throws(() => w.batch(new Map([[id(2, 0), new Uint8Array(1)]])), /DRAW/)
  assert.throws(() => w.batch(draw([...line, id(66, 0)])), /CAPACITY/)
  assert.equal(w.read(line[0]), undefined)
  const limited = candidate(start, [site], [500, 500], 12)
  assert.throws(() => limited.batch(draw(line)), /BUDGET/)
  assert.deepEqual(limited.remaining(), [500, 500])
  assert.equal(limited.read(line[0]), undefined)
  const result = w.batch(draw(line))
  assert.equal(w.read(line[0]).water, 2)
  for (const p of result.rows.values()) assert.deepEqual(p.initial, [0, 0])
  checkEdges(w, line)
})
const oracle = (_, slot) => ({ slot, available: slot, bytes: new Uint8Array(32).fill(slot) })
const target = id(2, 0)
function fixture(source = oracle) {
  const { fresh } = origin(stream(3))
  const r = survey(fresh, 1, 10, source)
  return { ...r, fresh }
}
test('competition, independent activity, duplicate and reordered messages, delayed replay', () => {
  function play(people, mode, at) {
    const r = fixture()
    for (const p of people) r.enter(4, p, [target])
    r.activity(4, 'register', 'registration', 1)
    if (mode) r.activity(6, 'a', 'walk', 10)
    if (mode === 2) r.activity(6, 'a', 'walk', 10)
    assert.equal(r.settle(10), undefined)
    assert.throws(() => r.enter(10, 44, [target]), /REGISTRATION/)
    r.activity(11, 'ignored', 'purchase', 12)
    const result = r.settle(at)
    assert.deepEqual(r.settle(25), result)
    assert.equal(result.refund, people.length - 1)
    assert.ok(people.includes(result.winners.get(target)))
    return result
  }
  const a = play([2, 1], 1, 12)
  assert.deepEqual(a, play([1, 2], 2, 15))
  assert.deepEqual(a.rows, play([5], 1, 12).rows)
  assert.notDeepEqual(a.rows, play([5], 0, 12).rows)
})
test('missing, pre-known or substituted final evidence refunds without a reveal', () => {
  for (const override of [null, { slot: 13 }, { available: 10 }]) {
    const r = fixture((n, slot) =>
      slot === 10 ? oracle(n, slot) : override && { ...oracle(n, slot), ...override },
    )
    r.enter(5, 1, [target])
    const balance = r.fresh.remaining()
    assert.equal(r.settle(12), undefined)
    assert.equal(r.settle(18).refund, 1)
    assert.equal(r.fresh.read(target), undefined)
    assert.deepEqual(r.fresh.remaining(), balance)
  }
})
test('rotations, distinct latitudes and every edge in paired windows', () => {
  for (const i of [0, 5, 10, 15]) assert.deepEqual(run(i, 16), run(i, 16))
})
test('four orders fill 64 slots, repeated registrations and excess targets are rejected', () => {
  const r = fixture()
  for (const [index, [dx, dz]] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ].entries()) {
    const ids = Array.from({ length: 16 }, (_, j) => id(dx * (2 + j), dz * (2 + j)))
    r.enter(3, index + 1, ids)
    assert.throws(() => r.enter(4, index + 1, ids), /REGISTRATION/)
  }
  assert.throws(() => r.enter(4, 9, [target]), /REGISTRATION/)
  const result = r.settle(12)
  assert.equal(result.rows.size, 64)
  assert.equal(result.refund, 0)
  checkEdges(r.fresh, result.rows.keys())
})
test('a fully constrained hole keeps all four heights for every draw', () => {
  const draw = stream(422)
  const { old, start } = origin(draw)
  const around = [id(2, -1), id(3, -1), id(3, 0), id(3, 1), id(2, 1)]
  const boundary = new Map([...start, ...old.batch(draw(around))])
  const heights = new Set()
  for (let i = 0; i < 32; i++) {
    const w = candidate(boundary, [], [100, 100])
    const { rows } = w.batch(draw([target]))
    heights.add(rows.get(target).cornersDm.join(','))
    checkEdges(w, [target])
  }
  assert.equal(heights.size, 1)
})
