import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const local = (path) => fileURLToPath(new URL(path, import.meta.url))
const root = local('./simulation/world-evolution')

export default defineConfig({
  root,
  base: './',
  envDir: false,
  publicDir: false,
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    fs: {
      allow: [
        root,
        local('../assets/system/maps/sandbox.js'),
        local('../assets/system/maps/sandboxRelief.js'),
        local('../assets/system/static/logo.svg'),
      ],
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/.local/**',
        '**/mnemonic-seed.txt*',
      ],
    },
  },
})
