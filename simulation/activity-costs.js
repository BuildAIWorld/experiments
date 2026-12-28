import assert from 'node:assert/strict'
import { basename } from 'node:path'
import { readFileSync } from 'node:fs'
import { load, csv } from './activity-replay.js'

// The local DEV has one block producer. Identify it independently from the fee
// deposits before accounting for delayed tasks on blocks with no signed calls.
export function measure(data, verified, prefixFor) {
  const select = (k) => data.filter((r) => r.kind === k)
  const tx = select('final')
  const blocks = select('block')
  const payees = new Set(blocks.map((b) => b.payee).filter(Boolean))
  assert.equal(payees.size, 1)
  const beneficiary = [...payees][0]
  const price = BigInt(select('config')[0].price)
  const receipts = select('receipt')
  const rounds = select('round')
  const storage = (run, label) =>
    JSON.parse(readFileSync(prefixFor(run) + 'pages-' + label + '.json'))
  const payments = []
  const totals = rounds.map((r, index) => {
    const a = verified.rounds[index]
    const { t, run } = r
    const [H, br, , orders] = r.closed
    const start = r.summary[1]
    assert.equal(a.t, t)
    const history = blocks.filter((b) => b.run === run && b.gear >= start && b.gear <= br)
    assert.equal(history.length, br - start + 1)
    assert.equal(history.at(-1).hash, select('snapshot').find((s) => s.label === 'close-' + t).hash)
    const sent = tx.filter((v) => v.t === t && v.name !== 'repeat')
    assert(sent.every((v) => history.some((b) => b.hash === v.hash)))
    let cost = 0n,
      messages = 0,
      fees = 0n,
      estimates = 0,
      dispatched = 0
    for (const b of history) {
      const own = sent.filter((v) => v.hash === b.hash)
      assert.equal(own.length, b.txs.length, 'non-experiment transaction')
      const amount = b.eventData
        .filter(
          ([, mod, name, [from, to]]) =>
            mod === 'balances' && name === 'Transfer' && from === b.bank && to === beneficiary,
        )
        .reduce((n, e) => n + BigInt(e[3][2]), 0n)
      assert.equal(amount % price, 0n)
      const gas = amount / price
      const calls = b.eventData
        .filter((e) => e[2] === 'MessagesDispatched')
        .reduce((s, e) => s + e[3][0], 0)
      if (calls) assert(gas > 0n)
      const simulated = own.flatMap((v) => v.items ?? [v]).reduce((s, v) => s + v.sim.burned, 0)
      const paid = own.reduce((s, v) => s + BigInt(v.paid), 0n)
      cost += gas
      messages += calls
      fees += paid
      estimates += simulated
      dispatched += own.reduce((n, v) => n + v.ids.length, 0)
      payments.push({
        run,
        t,
        gear: b.gear,
        n: b.n,
        hash: b.hash,
        actions: own.map((v) => v.name).join('|'),
        txs: own.length,
        messages: calls,
        gas,
        simulated,
        fees: paid,
      })
    }
    const pg = storage(run, 'close-' + t)
    assert.equal(pg.hash, history.at(-1).hash)
    const [resident, world, land] = pg.pages.map((p) => p.bytes)
    const refund = r.orders.reduce((n, o) => n + o.receipt[5], 0)
    return {
      run,
      t,
      open: start,
      H,
      second: r.inputs[3][0],
      br,
      wait: br - start,
      lag: a.lag,
      pulse: a.q,
      players: orders.length,
      requests: r.orders.reduce((n, o) => n + o.terms[4].length, 0),
      awarded: a.awards.length,
      expired: a.expired,
      refund,
      journeys: r.moves.length,
      accepted: r.entries.length,
      excess: r.summary[6],
      maxDelay: r.entries.length ? Math.max(...r.entries.map((e) => e[7] - e[6])) : null,
      txs: sent.length,
      dispatched,
      messages,
      simulated: estimates,
      gas: cost,
      fees,
      resident,
      world,
      land,
    }
  })
  const logs = rounds.at(-1).logs
  const activity = logs.map(([source, k, id, [account, nonce], token, b, result, queued]) => {
    const from = tx.find((z) => z.ids.includes(id))
    assert(from && from.owner === account)
    const receipt = receipts.find(
      (q) => q.role === from.role && q.owner === account && q.nonce === nonce,
    )
    assert.equal(receipt.receipt[1], 2)
    const r = rounds.find((r) => r.t === from.t)
    const e = r?.entries.find((e) => e[3] === id)
    const reason = e
      ? 'included'
      : !r
        ? 'setup'
        : b >= r.closed[0]
          ? 'late'
          : r.summary[6]
            ? 'limit'
            : 'missing'
    assert(reason !== 'missing' && queued)
    return {
      run: from.run,
      t: from.t,
      k,
      source,
      id,
      nonce,
      token,
      b,
      c: e?.[7],
      j: e?.[0],
      result,
      queued,
      reason,
    }
  })
  return { payments, totals, activity }
}
export function pagePrefix(files, run) {
  const suffix = run + '-chain.jsonl'
  const matches = files.filter((file) => basename(file) === suffix || file.endsWith('-' + suffix))
  assert.equal(matches.length, 1, 'expected one chain capture for run ' + run)
  return matches[0].slice(0, -'chain.jsonl'.length)
}

if (import.meta.main) {
  const [prefix, verified, ...files] = process.argv.slice(2)
  const data = load(files)
  const reports = measure(data, JSON.parse(readFileSync(verified)), (run) =>
    pagePrefix(files, run),
  )
  for (const [key, rows] of Object.entries(reports)) csv(prefix + key + '.csv', rows)
  console.log(reports.totals.map((r) => [r.t, r.gas, r.fees]))
}
