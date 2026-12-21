import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isFileServingAllowed, resolveConfig } from 'vite'

test('world sandbox only serves its own files and selected system art', async () => {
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
  assert.ok(serves('../assets/system/maps/sandbox.js'))
  assert.ok(serves('../assets/system/maps/sandboxRelief.js'))
  assert.ok(serves('../assets/system/static/logo.svg'))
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
