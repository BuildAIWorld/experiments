// Depth and cut include the channel bed. All vertical units are decimetres.
// Only the two already fixed corners of a boundary contribute to its sill.
const ends = [
  [0, 2],
  [1, 3],
  [0, 1],
  [2, 3],
]
export function sill(corners, side) {
  const [a, b] = ends[side]
  return Math.floor((corners[a] + corners[b]) / 2)
}

export function channel(corners, height, near, ports, exits, draw, due, limit) {
  const incoming = []
  for (let side = 0; side < 4; side++) {
    if (!(ports & (1 << side))) continue
    const upstream = near[side].flow
    if (!upstream) throw Error('LEGACY_LEVEL')
    const out = upstream.out
    if (
      !out ||
      out.side !== (side ^ 1) ||
      !Number.isSafeInteger(upstream.level) ||
      !Number.isSafeInteger(out.level) ||
      out.level < 0 ||
      out.bed !== out.level - 1 ||
      out.level >= upstream.level ||
      out.cut !== sill(corners, side) - out.bed ||
      out.cut < 1 ||
      out.cut > limit
    )
      throw Error('INVALID_INLET')
    incoming.push({ ...out, side })
  }
  // In a terminal cell, all inflows stop. For a steep lip, each inlet
  // has only a local pool. Never claim a path across the higher centre.
  function terminal(kind, water, level) {
    return {
      water,
      ports,
      flow: { incoming, kind, level, bed: level === null ? null : level - 1, out: null },
    }
  }
  if (height <= 0 && !due) return terminal('sea', 1, 0)
  if (!incoming.length && !due && draw[12] >= 2) return { water: 0, ports }
  const level = Math.min(height, ...incoming.map((p) => p.level))
  if (height - level + 1 > limit) return terminal('lip', 2, null)
  if (due) return terminal('spring', 2, level)
  const viable = []
  for (const side of exits) {
    const ground = sill(corners, side)
    const outlet = Math.min(level - 1, ground)
    const cut = ground - outlet + 1
    if (outlet >= 0 && cut <= limit)
      viable.push({ side, level: outlet, bed: outlet - 1, cut, ground })
  }
  if (!viable.length) return terminal(exits.length ? 'blocked' : 'enclosed', 2, level)
  const min = Math.min(...viable.map((p) => p.ground))
  const best = viable.filter((p) => p.ground === min)
  const out = best[draw[15] % best.length]
  return {
    water: 3,
    ports: ports | (1 << out.side),
    flow: { incoming, kind: 'river', level, bed: level - 1, out },
  }
}
