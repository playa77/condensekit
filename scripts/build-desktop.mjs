import { build } from 'esbuild'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const entry = path.join(root, 'desktop', 'src', 'main.jsx')
const outfile = path.join(root, 'desktop', 'plugin.js')

await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  jsxImportSource: 'react',
  external: ['@hermes/plugin-sdk', '@hermes/plugin-sdk/status', 'react', 'react/jsx-runtime'],
  legalComments: 'none',
  sourcemap: false,
  charset: 'utf8',
  logLevel: 'info'
})

console.log(`Built ${path.relative(root, outfile)} from ${path.relative(root, entry)}`)
