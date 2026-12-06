import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire, isBuiltin } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateFile, generationManifest } from 'agentic-os/generation'

const root = fileURLToPath(new URL('../..', import.meta.url))
const directory = fileURLToPath(new URL('.', import.meta.url))
const entry = join(directory, 'cli.mjs'), outfile = join(directory, 'dist/cli.mjs')
const require = createRequire(import.meta.url)
const esbuild = createRequire(require.resolve('wrangler/package.json'))('esbuild')
const { name, version, license } = require('./package.json')
const readerFiles = ['src/domain/reference-source.ts', 'src/domain/reference-answer.ts', 'src/domain/reference-reader.ts', 'src/shared/digest.ts']
const buildFiles = ['build.mjs', 'cli.mjs', 'demo.json', 'finance.mjs', 'http.mjs', 'package.json', 'server.json', 'server.mjs']
  .map(file => 'packages/agentic-msme-mcp/' + file)
const sourceFiles = [...buildFiles, ...readerFiles, 'src/local-first/sme-reference-tools.ts',
  'public/local-first/sme-business-pack-core.js', 'public/local-first/sme-pack-business-plan.js',
  'public/local-first/sme-decision-contract.js', 'package-lock.json', 'LICENSE']
const manifest = paths => generationManifest(root, { paths, maxEntries: 32, maxBytes: 2_000_000 }).digest

function buildId() {
  const sourceRevision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 5_000 }).trim()
  if (!/^[a-f0-9]{40}$/u.test(sourceRevision)) throw new Error('reference_build_revision_invalid')
  return { name, version, sourceRevision, readerRevision: manifest(readerFiles) }
}

function licenseNotice(inputs) {
  const packages = new Set()
  for (const path of Object.keys(inputs)) {
    const matches = [...path.matchAll(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/gu)]
    const match = matches.at(-1)
    if (match) packages.add(join(root, path.slice(0, match.index + match[0].length)))
  }
  const notices = [name + ' (' + license + ')', readFileSync(join(root, 'LICENSE'), 'utf8')]
  for (const path of [...packages].sort()) {
    const pkg = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'))
    const files = readdirSync(path).filter(file => /^(?:licen[cs]e|copying|notice)(?:\.[\w-]+)?$/iu.test(file)).sort()
    if (!/^(?:MIT|ISC|Apache-2\.0|BSD-[23]-Clause)$/u.test(pkg.license) || !files.length)
      throw new Error('reference_bundle_licence_unverified:' + pkg.name)
    notices.push(pkg.name + '@' + pkg.version + ' (' + pkg.license + ')',
      ...files.map(file => readFileSync(join(path, file), 'utf8')))
  }
  return notices.join('\n').split('\n').map(line => '// ' + line).join('\n') + '\n'
}

await generateFile({
  destination: outfile, receipt: join(directory, 'dist/build-receipt.json'), maxOutputBytes: 499_999, timeoutMs: 30_000,
  inputs: () => ({ identity: buildId(), esbuild: esbuild.version,
    sources: manifest(sourceFiles) }),
  produce: async ({ signal }) => {
    const context = await esbuild.context({ absWorkingDir: root, entryPoints: [entry], outfile, write: false,
      bundle: true, platform: 'node', format: 'esm', target: 'node22', minify: true, legalComments: 'none',
      metafile: true, banner: { js: '#!/usr/bin/env node' }, define: { BUILD_ID: JSON.stringify(buildId()) } })
    const cancel = () => { void context.cancel().catch(() => {}) }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      if (signal.aborted) throw new Error('reference_build_cancelled')
      const result = await context.rebuild()
      if (result.outputFiles?.length !== 1 || !result.metafile
        || Object.values(result.metafile.outputs).some(out => out.imports.some(item => !isBuiltin(item.path))))
        throw new Error('reference_bundle_not_self_contained')
      for (const path of Object.keys(result.metafile.inputs)) {
        const input = path.split('?')[0]
        if (input !== '<define:BUILD_ID>' && !input.startsWith('node_modules/') && !sourceFiles.includes(input))
          throw new Error('reference_bundle_source_unbound:' + input)
      }
      return result.outputFiles[0].text + licenseNotice(result.metafile.inputs)
    } finally {
      signal.removeEventListener('abort', cancel)
      await context.dispose()
    }
  },
})
