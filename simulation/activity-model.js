// EXP-0006: fixed-width offline inputs. No chain connection, signing or application imports.
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { worldPoint, worldNeighbors } from '@myaiworld/protocol'
import { trace } from './terrain-drainage.js'

export const digest = (...xs) => xs.reduce((h, x) => h.update(x), createHash('blake2s256')).digest()
export const hex = (x) => '0x' + x.toString('hex')
export const bytes = (x) => Buffer.from(x.slice(2), 'hex')
export const u32 = (x) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(x)
  return b
}
export const u64 = (x) => {
  const b = Buffer.alloc(8)
  b.writeBigUInt64LE(BigInt(x))
  return b
}
export const le128 = (x) =>
  Buffer.concat([u64(BigInt(x) & ((1n << 64n) - 1n)), u64(BigInt(x) >> 64n)])
export const zero = Buffer.alloc(32)
export const roll = (domain, seed, t, id) => digest(Buffer.from([domain]), seed, u32(t), u64(id))
export const terrain = (world, t, H, v, S, count, X) =>
  digest('MAW/terrain/33', world, Buffer.of(1), u32(t), u32(H), u32(v), S, u32(count), X)
export function eventHash(X, [j, source, k, id, [account, nonce], token, b, c, result]) {
  return digest(
    'MAW/activity/1',
    X,
    u32(j),
    bytes(source),
    Buffer.of(k),
    bytes(id),
    bytes(account),
    le128(nonce),
    u64(token),
    u32(b),
    u32(c),
    bytes(result),
  )
}

// Heights and momentum share the same layers. Compute momentum independently of
// the simulator's private vertex cache so all four on-chain components are tested.
const stride = 1048579
const key = (id) => {
  const { x, z } = worldPoint(id)
  return x + z * stride
}
const corners = (id) => [0, 1, stride, stride + 1].map((d) => key(id) + d)
const neighbors = (k) => [k - 1, k + 1, k - stride, k + stride]
export function momentum(genesis) {
  const fixed = new Map()
  for (const id of genesis.keys()) for (const p of corners(id)) fixed.set(p, 0)
  return (draws) => {
    const pending = new Map(),
      fresh = new Map()
    for (const id of [...draws.keys()].sort((a, b) => a - b)) {
      corners(id).forEach((p, i) => {
        if (!fixed.has(p) && !pending.has(p)) pending.set(p, draws.get(id)[i + 4] - 128)
      })
    }
    while (pending.size) {
      const layer = new Map()
      for (const [p, shock] of pending) {
        const ns = neighbors(p)
          .map((n) => fixed.get(n) ?? fresh.get(n))
          .filter((x) => x !== undefined)
        if (!ns.length) continue
        const prior = Math.trunc(ns.reduce((x, y) => x + y, 0) / ns.length)
        const impulse = shock < -126 || shock >= 126 ? shock : Math.trunc(shock / 17)
        layer.set(p, [prior, Math.max(-115, Math.min(115, Math.trunc((prior * 8) / 10) + impulse))])
      }
      assert(layer.size)
      for (const [p, [, value]] of layer) {
        fresh.set(p, value)
        pending.delete(p)
      }
      for (let pass = 0; pass < 2; pass++) {
        const updates = new Map()
        for (const [p, [prior]] of layer) {
          const ns = neighbors(p).filter((n) => fresh.has(n))
          let sum = ns.reduce((a, k) => a + fresh.get(k), 2 * fresh.get(p))
          if (!pass && !ns.length) sum = 2 * prior + Math.round(((sum - 2 * prior) * 62) / 100)
          updates.set(p, Math.round(sum / (ns.length + 2)) || 0)
        }
        for (const [p, v] of updates) fresh.set(p, v)
      }
    }
    for (const [p, v] of fresh) fixed.set(p, v)
    return new Map([...draws.keys()].map((id) => [id, corners(id).map((p) => fixed.get(p))]))
  }
}
export function metrics(rows) {
  const counts = Array(7).fill(0),
    points = new Map(),
    seen = new Set()
  let lone = 0,
    coast = 0,
    largest = 0,
    wood = 0,
    ore = 0,
    seams = 0
  for (const [id, p] of rows) {
    counts[p.terrain + 2]++
    wood += p.initial[0]
    ore += p.initial[1]
    corners(id).forEach((k, j) => {
      if (points.has(k)) {
        assert.equal(points.get(k), p.cornersDm[j])
        seams++
      }
      points.set(k, p.cornersDm[j])
    })
    const near = worldNeighbors(id).filter((j) => rows.has(j))
    if (near.length && !near.some((j) => rows.get(j).terrain === p.terrain)) lone++
    if (p.water === 1) coast += near.filter((j) => !rows.get(j).water).length
    if (p.terrain !== 1 || seen.has(id)) continue
    const group = new Set([id])
    for (const k of group) {
      seen.add(k)
      for (const j of worldNeighbors(k)) if (rows.get(j)?.terrain === 1) group.add(j)
    }
    largest = Math.max(largest, group.size)
  }
  const flow = trace(rows, 20)
  assert.equal(flow.rises + flow.broken + flow.cycles + flow.overLimit, 0)
  const [river, lake, sea, plain, plateau, slope, steep] = counts
  return {
    n: rows.size,
    river,
    lakeCells: lake,
    seaCells: sea,
    plain,
    plateau,
    slope,
    steep,
    lone,
    coast,
    largest,
    wood,
    ore,
    seams,
    ...flow,
  }
}
export function compare(a, b) {
  assert.equal(a.size, b.size)
  let changed = 0,
    heights = 0,
    stock = 0,
    ports = 0
  for (const [id, p] of a) {
    const q = b.get(id)
    changed += +(p.terrain !== q.terrain)
    heights += +(p.heightDm !== q.heightDm)
    stock += +(p.initial[0] !== q.initial[0] || p.initial[1] !== q.initial[1])
    ports += +(p.ports !== q.ports)
  }
  return { targets: a.size, changed, heights, stock, ports }
}
