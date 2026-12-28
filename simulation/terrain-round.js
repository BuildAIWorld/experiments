// Synthetic timing model. The fixture's clock and sample oracle are trusted.
// This does not verify that a real chain can supply such an oracle.
import { createHash } from 'node:crypto'
import { evidenceReader } from './terrain-clock.js'
const digest = (...items) => createHash('sha256').update(JSON.stringify(items)).digest()

export function survey(world, round, end, oracle, schedule) {
  const plan = schedule && Object.freeze({ ...schedule })
  if (plan && plan.end !== end) throw Error('ROUND_END')
  const read = plan && evidenceReader(plan, oracle)
  const second = plan?.second ?? end + 2
  const expiry = plan?.expiry ?? end + 8
  const entries = new Map(),
    events = new Map()
  let closed, result, first, last
  function enter(now, resident, targets) {
    if (
      closed ||
      now >= end ||
      now < end - 8 ||
      entries.has(resident) ||
      !targets.length ||
      targets.length > 20 ||
      new Set(targets).size !== targets.length ||
      entries.size >= 8 ||
      count() + targets.length > 64
    )
      throw Error('REGISTRATION')
    entries.set(resident, [...targets])
  }
  function count() {
    return [...entries.values()].reduce((n, ids) => n + ids.length, 0)
  }
  function activity(now, id, kind, detail) {
    if (
      closed ||
      now < end - 8 ||
      now >= end ||
      events.has(id) ||
      !['walk', 'purchase'].includes(kind)
    )
      return
    events.set(id, [now, id, kind, structuredClone(detail)])
  }
  function settle(now) {
    if (now < end) return
    if (result) return structuredClone(result)
    closed ??= digest('closed', round, end, [...events.values()])
    if (now >= expiry) {
      result = { refund: count(), rows: new Map() }
      return structuredClone(result)
    }
    function sample(slot) {
      if (read) return read(round, slot, now)
      const s = oracle(round, slot)
      if (
        !s ||
        s.slot !== slot ||
        s.bytes?.length !== 32 ||
        s.available > now ||
        !Number.isSafeInteger(s.available) ||
        (slot === end + 2 && s.available <= end)
      )
        return
      return [...s.bytes]
    }
    first ??= sample(end)
    if (now >= second) last ??= sample(second)
    if (!first || !last) return
    if (plan && first.every((v, i) => v === last[i])) return
    const seed = plan
      ? digest(
          'terrain-clock-v1',
          round,
          end,
          second,
          expiry,
          plan.firstSource,
          plan.lastSource,
          closed,
          first,
          last,
        )
      : digest('terrain-experiment-v1', round, end, closed, first, last)
    const players = new Map()
    for (const [resident, ids] of entries)
      for (const id of ids) {
        if (!players.has(id)) players.set(id, [])
        players.get(id).push(resident)
      }
    const draws = new Map(),
      winners = new Map()
    for (const [id, list] of players) {
      draws.set(id, digest('ground', seed, id))
      list.sort((a, b) => a - b)
      let i = 0,
        v
      do {
        v = digest('winner', seed, id, i++)[0]
      } while (v >= Math.floor(256 / list.length) * list.length)
      winners.set(id, list[v % list.length])
    }
    const { rows } = world.batch(draws)
    result = { rows, winners, refund: count() - rows.size }
    return structuredClone(result)
  }
  return { enter, activity, settle }
}
