import assert from 'node:assert/strict'
import test from 'node:test'
import { worldId } from '@myaiworld/protocol'
import { bytes, hex, metrics, roll, terrain, zero, eventHash, le128 } from './activity-model.js'
import { windowPair } from './activity-windows.js'
import { pagePrefix } from './activity-costs.js'
import { parseValue } from './activity-figures.js'

test('ABI 33 DEV round 2, single explorer with another resident born', () => {
  const entry = [
    0,
    '0xd4c384f795a7d0e56a3391c4d024e50a7f4b8f3c8b3d6b4b60f1d0be8bd19677',
    1,
    '0x41d123a09feb10cf5b2097aafb2a29a75d9610ef2d9a40331dbe2c04302baca6',
    ['0xdacf32831d27260b96e1c5f9c500a4a3115c4b9971a5d51248a89ccc35fad33a', 1],
    7,
    62534,
    62534,
    '0x759a61edd6651ef770aa17cf506d3741d0e6a383988b54d6bd6d25ec8f2914d1',
  ]
  const world = bytes('0x092ffa30a413237c188f01a4bcccefc262ab2424cbda2fbba2c04c0c34f71f90')
  const S = bytes('0x028ea6f565d64de5905b6a4e298118360770df2735ae2a10948b90e66d0fb097')
  const X = eventHash(zero, entry)
  assert.equal(hex(X), '0x04839912d2fb1a09a213685a0685ddb0cb799289b48d5a6368d613f5a0fbaa1f')
  const L = terrain(world, 2, 62541, 1, S, 1, X)
  assert.equal(hex(L), '0xf9160b08fc3aa332f650a6409225c0d412631d08e786ff78502a82f56f45438b')
  assert.equal(
    hex(roll(1, L, 2, 10526)),
    '0xa4aa8db2696ff27c6f2ae01bdd8f023340c482c543725ec1bcab7c2f1ff884eb',
  )
  assert.notDeepEqual(L, terrain(world, 2, 62541, 1, S, 0, zero))
  assert.equal(hex(le128(1n << 64n)), '0x00000000000000000100000000000000')
})
test('shared vertices must agree across zero', () => {
  const flat = { cornersDm: [1, 1, 1, 1], terrain: 1, water: 0, ports: 0, initial: [1, 2] }
  const map = new Map([
    [worldId(-1, 0), flat],
    [worldId(0, 0), flat],
  ])
  assert.equal(metrics(map).seams, 2)
  map.set(worldId(0, 0), { ...flat, cornersDm: [2, 1, 1, 1] })
  assert.throws(() => metrics(map), assert.AssertionError)
})
test('window 0 reproduces both landscape and drainage counts', () => {
  const pair = windowPair(0)
  assert.deepEqual(
    pair.map((p) => [p.changed, p.heights, p.stock, p.river, p.maxLength, p.seams]),
    [
      [2910, 4065, 3973, 174, 18, 12159],
      [2910, 4065, 3973, 134, 14, 12159],
    ],
  )
})
test('chart data keeps zero, false and empty fields separate', () => {
  assert.deepEqual(['true', 'false', '0', '', '0x11'].map(parseValue), [
    true,
    false,
    0,
    null,
    '0x11',
  ])
})

test('page evidence follows exact run IDs with and without a world prefix', () => {
  const paths = ['data/A-chain.jsonl', 'data/terrain-33-0x123-B-chain.jsonl', 'data/BA-chain.jsonl']
  assert.equal(pagePrefix(paths, 'A'), 'data/A-')
  assert.equal(pagePrefix(paths, 'B'), 'data/terrain-33-0x123-B-')
  assert.throws(() => pagePrefix(paths, 'C'), assert.AssertionError)
  assert.throws(() => pagePrefix([...paths, 'copy/A-chain.jsonl'], 'A'), assert.AssertionError)
})
