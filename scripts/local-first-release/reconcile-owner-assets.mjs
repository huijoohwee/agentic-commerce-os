import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const inventories = ['scripts/local-first-release/artifact.mjs', 'src/local-first/worker.ts', 'public/local-first/sw.js']
const anchor = "'exchange.mjs'"

// Keep the three existing offline inventories aligned with registered owner modules.
export function includeOfflineOwnerAssets(text, names) {
  const parts = text.split(anchor)
  if (parts.length !== 2) throw Error('Expected one planning module inventory anchor')
  const additions = [...new Set(names)].sort()
  if (additions.some(name => !/^[a-z][a-z0-9.-]*\.mjs$/u.test(name))) throw Error('Invalid offline module name')
  const missing = additions.filter(name => !text.includes("'" + name + "'"))
  return parts[0] + anchor + missing.map(name => ", '" + name + "'").join('') + parts[1]
}

export function reconcileOwnerAssets(root, paths, write = false) {
  const read = path => readFileSync(resolve(root, path), 'utf8')
  const projections = JSON.parse(read('.agentic-os/owner-projections.json'))
  const names = paths.filter(path => /^public\/local-first\/[a-z][a-z0-9.-]*\.mjs$/u.test(path)
    && projections[path]?.pin).map(path => path.slice('public/local-first/'.length))
  if (!names.length) return []
  const changes = []
  for (const path of inventories) {
    const original = read(path), updated = includeOfflineOwnerAssets(original, names)
    if (updated !== original) changes.push({ path, updated })
  }
  if (write) for (const { path, updated } of changes) writeFileSync(resolve(root, path), updated)
  return changes.map(change => change.path)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [mode, ...paths] = process.argv.slice(2)
  if (mode !== '--write') throw Error('Expected --write and registered projection paths')
  console.log(JSON.stringify(reconcileOwnerAssets(process.cwd(), paths, true)))
}
