import type { X402JournalBackend } from '../../src/domain/x402-journal-port.ts'

export function createSqliteX402Journal(options?: Readonly<{
  directory: string
  filename?: string
}>): X402JournalBackend & Readonly<{ close(): void }>
