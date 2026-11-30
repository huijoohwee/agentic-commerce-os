import { SME_PACK_TOOLS } from '../src/local-first/sme-reference-tools.ts'
import { loadLocalReferenceHost, serveSmeTools } from './reference-stdio.mjs'

const args = process.argv.slice(2)
const demo = args[0] === '--demo'
const host = await loadLocalReferenceHost(demo ? args.slice(1) : args, demo)
await serveSmeTools({ name: 'sme-business-pack', version: '0.9.2', tools: SME_PACK_TOOLS, host })
