import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const bundlePath = path.join(root, 'desktop', 'plugin.js')
const srcDir = path.join(root, 'desktop', 'src')

const ALLOWED = new Set(['@hermes/plugin-sdk', 'react', 'react/jsx-runtime'])

function fail(message) {
  console.error(`check-bundle: ${message}`)
  process.exitCode = 1
}

if (!fs.existsSync(bundlePath)) {
  fail('desktop/plugin.js is missing; run npm run build first')
} else {
  const source = fs.readFileSync(bundlePath, 'utf8')
  if (!source.trim()) {
    fail('desktop/plugin.js is empty')
  } else {
    const specs = new Set()
    const staticImportRe = /(?:^|[;}\n])\s*import\s+(?:[^'"]*?\sfrom\s*)?['"]([^'"]+)['"]/g
    const sideEffectImportRe = /(?:^|[;}\n])\s*import\s*['"]([^'"]+)['"]/g
    const dynamicImportRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g
    for (const re of [staticImportRe, sideEffectImportRe, dynamicImportRe]) {
      let match
      while ((match = re.exec(source)) !== null) {
        specs.add(match[1])
      }
    }
    if (specs.size === 0) {
      fail('no external imports found (expected @hermes/plugin-sdk and react/jsx-runtime)')
    }
    for (const spec of specs) {
      if (spec.startsWith('.') || spec.startsWith('/')) {
        fail(`relative or absolute import is not allowed in the bundle: ${spec}`)
      } else if (!ALLOWED.has(spec)) {
        fail(`unsupported external import in the bundle: ${spec}`)
      }
    }
    if (!specs.has('@hermes/plugin-sdk')) {
      fail('bundle does not import @hermes/plugin-sdk')
    }
    if (!specs.has('react/jsx-runtime')) {
      fail('bundle does not import react/jsx-runtime (JSX must be compiled to jsx/jsxs calls)')
    }
    // The runtime loader evaluates a plain ESM file; make sure there is no
    // leftover JSX-ish component tag in the generated bundle.
    if (/<\/[A-Za-z][\w.]*\s*>/.test(source)) {
      fail('bundle appears to contain uncompiled JSX')
    }
    // The workbench must have a persistently visible entry point. A palette
    // command and keybind alone are not discoverable enough (the rc.1/rc.2 bug).
    for (const symbol of ['ROUTES_AREA', 'SIDEBAR_NAV_AREA']) {
      if (!new RegExp(`import\\s*\\{[^}]*\\b${symbol}\\b[^}]*\\}\\s*from\\s*["']@hermes/plugin-sdk["']`).test(source)) {
        fail(`bundle does not import ${symbol}; the workbench needs a route and visible sidebar/rail row`)
      }
    }
    if (!source.includes('area: SIDEBAR_NAV_AREA') || !source.includes('label: "Condense"')) {
      fail('bundle does not contribute a visible Condense sidebar/rail row')
    }
    if (!source.includes('var WORKBENCH_ROUTE = "/condensekit"')) {
      fail('bundle does not define the /condensekit workbench route')
    }
  }
}

// No hardcoded hex/rgb/hsl colors in authored source or generated bundle.
const colorRe = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/g
function scanColors(file) {
  const text = fs.readFileSync(file, 'utf8')
  const match = colorRe.exec(text)
  colorRe.lastIndex = 0
  if (match) {
    fail(`hardcoded color value in ${path.relative(root, file)} near ${JSON.stringify(match[0])}`)
  }
}
if (fs.existsSync(bundlePath)) scanColors(bundlePath)
if (fs.existsSync(srcDir)) {
  for (const file of fs.readdirSync(srcDir)) {
    if (/\.(?:js|jsx|css|mjs)$/.test(file)) scanColors(path.join(srcDir, file))
  }
}

if (!process.exitCode) {
  console.log('check-bundle: desktop/plugin.js is non-empty and uses only allowed external imports')
}
