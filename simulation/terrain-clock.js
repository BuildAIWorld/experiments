// Offline only. The period, clock and immutable evidence are supplied by a
// trusted fixture. No finality or provenance is inferred from a height alone.
export function schedule(end, { future = false, period = 2400, guard = 0, timeout = 8 } = {}) {
  if (
    ![end, period, guard, timeout].every(Number.isSafeInteger) ||
    end < 8 ||
    period < 1 ||
    guard < 0 ||
    timeout < 1
  )
    throw Error('SCHEDULE')
  const sourceAt = (t) => Math.floor(t / period) * period
  const second = future ? sourceAt(end + guard) + period : end + 2
  return Object.freeze({
    end,
    second,
    firstSource: sourceAt(end),
    lastSource: sourceAt(second),
    expiry: end + timeout,
  })
}

// Freeze the identity and value on observation, even when still waiting for
// finality. A conflict invalidates this sample for the rest of the round.
export function evidenceReader(plan, oracle) {
  const observed = new Map()
  let conflict = false
  return (round, slot, now) => {
    if (conflict || now < slot || now >= plan.expiry) return
    const last = slot === plan.second
    if (!last && slot !== plan.end) return
    const s = oracle(round, slot)
    if (!s) return
    const expected = last ? plan.lastSource : plan.firstSource
    if (
      s.slot !== slot ||
      s.source !== expected ||
      s.round !== round ||
      !Number.isSafeInteger(s.known) ||
      s.known < 0 ||
      s.known > s.source ||
      !(s.bytes instanceof Uint8Array) ||
      s.bytes.length !== 32 ||
      !s.bytes.some(Boolean) ||
      (last && (s.known <= plan.end || s.source === plan.firstSource))
    ) {
      conflict = true
      return
    }
    const value = [...s.bytes]
    const fingerprint = JSON.stringify([s.source, s.known, value])
    const prior = observed.get(slot)
    if (prior && prior !== fingerprint) {
      conflict = true
      return
    }
    observed.set(slot, fingerprint)
    if (
      !Number.isSafeInteger(s.finalized) ||
      s.finalized < s.source ||
      s.finalized > now ||
      s.proven !== true
    )
      return
    return value
  }
}

export function simulatedSource(plan, lead, lag) {
  return (round, slot) => {
    const source = slot === plan.end ? plan.firstSource : plan.lastSource
    return {
      round,
      slot,
      source,
      known: source - lead,
      finalized: source + lag,
      proven: true,
      bytes: new Uint8Array(32).fill(1 + (source % 251)),
    }
  }
}
