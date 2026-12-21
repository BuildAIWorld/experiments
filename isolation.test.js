import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isFileServingAllowed, resolveConfig } from 'vite'

import snapshot from './art.json' with { type: 'json' }

test('sandbox art matches the approved source snapshot', () => {
  assert.match(snapshot.revision, /^[a-f0-9]{40}$/)
  assert.deepEqual(Object.keys(snapshot.art), [
    'assets/system/maps/sandbox.js',
    'assets/system/maps/sandboxRelief.js',
    'assets/system/static/logo.svg',
  ])
  for (const [source, expected] of Object.entries(snapshot.art)) {
    const file = new URL('./simulation/world-evolution/' + basename(source), import.meta.url)
    const actual = createHash('sha256').update(readFileSync(file)).digest('hex')
    assert.equal(actual, expected, source)
  }
})

test('world sandbox only serves its own directory', async () => {
  const config = await resolveConfig(
    {
      configFile: fileURLToPath(new URL('./vite.config.js', import.meta.url)),
    },
    'serve',
  )
  const serves = (path) =>
    isFileServingAllowed(
      config,
      '/@fs/' + fileURLToPath(new URL(path, import.meta.url)).replaceAll('\\', '/'),
    )
  assert.equal(config.server.host, '127.0.0.1')
  assert.equal(config.server.proxy, undefined)
  assert.equal(config.publicDir, '')
  assert.ok(serves('./simulation/world-evolution/world.js'))
  for (const source of Object.keys(snapshot.art)) {
    assert.ok(serves('./simulation/world-evolution/' + basename(source)))
    assert.equal(serves('../' + source), false)
  }
  for (const path of [
    '../.env',
    '../assets/organizations/README.md',
    '../assets/system/maps/tiles.ts',
    '../web/index.html',
    '../world-node/src/api/server.ts',
    './infrastructure/blueprint/demo.mjs',
    './simulation/world-evolution/.local/private.json',
  ]) {
    assert.equal(serves(path), false, path)
  }
})
