import assert from 'node:assert/strict'
import { schedule, simulatedSource } from './terrain-clock.js'
import { survey } from './terrain-round.js'

// Sweep all positions of the closing block within an idealised epoch.
// No need to poll unchanged state between sample, finality and timeout.
export function timing(options, lead = 0, lag = 2, period = 2400) {
  const waits = []
  let refunds = 0
  for (let phase = 0; phase < period; phase++) {
    const end = 2 * period + phase
    const plan = schedule(end, { ...options, period })
    const oracle = simulatedSource(plan, lead, lag)
    let commits = 0
    const fixture = {
      batch(draws) {
        commits++
        return { rows: new Map(draws) }
      },
    }
    const round = survey(fixture, 1, end, oracle, plan)
    round.enter(end - 8, 1, [1])
    const instants = new Set([end, plan.second, plan.lastSource + lag, plan.expiry])
    for (const t of [...instants].sort((a, b) => a - b)) {
      const result = round.settle(t)
      if (!result) continue
      if (result.refund) {
        assert.equal(t, plan.expiry)
        refunds++
      } else {
        assert.ok(t >= plan.lastSource + lag && plan.lastSource - lead > end)
        waits.push(t - end)
      }
      assert.equal(commits + result.refund, 1)
      assert.deepEqual(round.settle(plan.expiry + 1), result)
      break
    }
  }
  assert.equal(waits.length + refunds, period)
  waits.sort((a, b) => a - b)
  const percentile = (p) => waits[Math.ceil(waits.length * p) - 1] ?? null
  return {
    period,
    ...options,
    lead,
    lag,
    success: waits.length,
    refunds,
    min: waits[0] ?? null,
    median: percentile(0.5),
    p95: percentile(0.95),
    max: percentile(1),
  }
}
export function compareTiming() {
  return [0, 4].flatMap((lead) => [
    timing({ future: false, timeout: 8 }, lead),
    timing({ future: true, timeout: 8 }, lead),
    timing({ future: true, timeout: 2403 }, lead),
    timing({ future: true, timeout: 2407, guard: 4 }, lead),
    timing({ future: true, timeout: 2407, guard: 4 }, lead, 12),
  ])
}
if (import.meta.main) console.table(compareTiming())
