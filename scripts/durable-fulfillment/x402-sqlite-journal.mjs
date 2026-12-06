import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { computeAtomicMarkup } from '../../src/core/take-rate.ts'
import { canonicalJson } from '../../src/shared/digest.ts'

const ATOMIC_UINT_PATTERN = /^(?:0|[1-9]\d{0,77})$/u
const CAIP2_PATTERN = /^[a-z0-9-]{2,32}:[a-zA-Z0-9._-]{1,64}$/u
const MAXIMUM_LINES = 500

export function createSqliteX402Journal({ directory, filename = 'x402-settlement-journal.sqlite' } = {}) {
  const dbPath = directory === ':memory:' ? ':memory:' : path.resolve(directory, filename)
  const db = new DatabaseSync(dbPath)
  db.exec(`
    CREATE TABLE IF NOT EXISTS x402_quote_reservation (
      quote_id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      resource_url TEXT NOT NULL,
      input_digest TEXT NOT NULL,
      scheme TEXT NOT NULL,
      network TEXT NOT NULL,
      asset TEXT NOT NULL,
      pay_to TEXT NOT NULL,
      amount_atomic TEXT NOT NULL,
      issued_at_ms INTEGER NOT NULL,
      expires_at_ms INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS x402_nonce_reservation (
      nonce_key TEXT PRIMARY KEY,
      network TEXT NOT NULL,
      asset TEXT NOT NULL,
      payer TEXT NOT NULL,
      nonce TEXT NOT NULL,
      task_id TEXT NOT NULL,
      request_digest TEXT NOT NULL,
      expires_at_ms INTEGER NOT NULL,
      state TEXT NOT NULL,
      settle_response_json TEXT,
      cached_output_json TEXT
    );
    CREATE TABLE IF NOT EXISTS x402_settlement_line (
      settlement_id TEXT PRIMARY KEY,
      nonce_key TEXT NOT NULL UNIQUE,
      task_id TEXT NOT NULL,
      sku_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      scheme TEXT NOT NULL,
      network TEXT NOT NULL,
      asset TEXT NOT NULL,
      pay_to TEXT NOT NULL,
      payer TEXT NOT NULL,
      settled_amount_atomic TEXT NOT NULL,
      fee_mode TEXT NOT NULL CHECK (fee_mode IN ('direct-first-party', 'routed-marketplace')),
      applied_rate_basis_points INTEGER NOT NULL CHECK (
        (fee_mode = 'direct-first-party' AND applied_rate_basis_points = 0)
        OR (fee_mode = 'routed-marketplace' AND applied_rate_basis_points BETWEEN 1 AND 1000)
      ),
      markup_atomic TEXT NOT NULL,
      tx_hash TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('settled', 'settlement_pending', 'failed')),
      recorded_at_ms INTEGER NOT NULL,
      recorded_at TEXT NOT NULL
    );
  `)

  const insertQuote = db.prepare(`
    INSERT INTO x402_quote_reservation (
      quote_id, task_id, resource_url, input_digest, scheme, network, asset, pay_to,
      amount_atomic, issued_at_ms, expires_at_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(quote_id) DO NOTHING
  `)
  const selectNonce = db.prepare('SELECT * FROM x402_nonce_reservation WHERE nonce_key = ?')
  const insertNonce = db.prepare(`
    INSERT INTO x402_nonce_reservation (
      nonce_key, network, asset, payer, nonce, task_id, request_digest, expires_at_ms, state
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'claimed')
  `)

  return Object.freeze({
    async reserveQuotes(quotes) {
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const q of quotes) {
          insertQuote.run(
            q.quoteId, q.taskId, q.resource, q.inputDigest, q.scheme,
            q.network, q.asset, q.payTo, q.amount, q.issuedAt, q.expiresAt,
          )
        }
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
      return Object.freeze({ ok: true, reservedCount: quotes.length })
    },

    async claimSubmissionNonce(input) {
      const key = `${input.network}|${input.asset}|${input.payer.toLowerCase()}|${input.nonce}`
      const existing = selectNonce.get(key)
      if (existing) {
        if (existing.task_id === input.taskId
          && existing.request_digest === input.requestDigest
          && (existing.state === 'settled' || existing.state === 'settlement_pending')
          && existing.settle_response_json) {
          return Object.freeze({
            status: 'idempotent-replay',
            state: existing.state,
            settleResponse: JSON.parse(existing.settle_response_json),
            ...(existing.cached_output_json !== null
              ? { cachedOutput: JSON.parse(existing.cached_output_json) }
              : {}),
          })
        }
        return Object.freeze({ status: 'duplicate-nonce' })
      }
      insertNonce.run(
        key, input.network, input.asset, input.payer, input.nonce,
        input.taskId, input.requestDigest, input.expiresAtMs,
      )
      return Object.freeze({ status: 'claimed' })
    },

    async recordSettlementOutcome(input) {
      if (!CAIP2_PATTERN.test(input.network)
        || !ATOMIC_UINT_PATTERN.test(input.settledAmountAtomic)
        || !ATOMIC_UINT_PATTERN.test(input.markupAtomic)) {
        return Object.freeze({ ok: false, code: 'x402_settlement_malformed' })
      }
      if (computeAtomicMarkup(input.settledAmountAtomic, input.appliedRateBasisPoints, input.feeMode) !== input.markupAtomic) {
        return Object.freeze({ ok: false, code: 'x402_markup_mismatch' })
      }
      if ((input.state === 'settled' || input.state === 'settlement_pending') && !input.txHash) {
        return Object.freeze({ ok: false, code: 'x402_tx_hash_required' })
      }
      const key = `${input.network}|${input.asset}|${input.payer.toLowerCase()}|${input.nonce}`
      const prior = db.prepare('SELECT settlement_id, state, tx_hash FROM x402_settlement_line WHERE settlement_id = ?').get(input.settlementId)
      if (prior) {
        if (prior.state === 'settlement_pending' && input.state === 'settled' && prior.tx_hash === input.txHash) {
          db.exec('BEGIN IMMEDIATE')
          try {
            db.prepare(
              'UPDATE x402_settlement_line SET state = ?, recorded_at_ms = ?, recorded_at = ? WHERE settlement_id = ?',
            ).run('settled', input.recordedAtMs, new Date(input.recordedAtMs).toISOString(), input.settlementId)
            db.prepare(
              'UPDATE x402_nonce_reservation SET state = ?, settle_response_json = ? WHERE nonce_key = ?',
            ).run('settled', canonicalJson(input.settleResponse), key)
            db.exec('COMMIT')
          } catch (err) {
            db.exec('ROLLBACK')
            throw err
          }
          return Object.freeze({ ok: true, idempotent: false })
        }
        return prior.tx_hash === input.txHash
          ? Object.freeze({ ok: true, idempotent: true })
          : Object.freeze({ ok: false, code: 'x402_settlement_precondition_failed' })
      }
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare(`
          INSERT INTO x402_settlement_line (
            settlement_id, nonce_key, task_id, sku_id, agent_id, scheme, network, asset, pay_to, payer,
            settled_amount_atomic, fee_mode, applied_rate_basis_points, markup_atomic, tx_hash, state,
            recorded_at_ms, recorded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          input.settlementId, key, input.taskId, input.skuId, input.agentId, input.scheme, input.network,
          input.asset, input.payTo, input.payer, input.settledAmountAtomic, input.feeMode,
          input.appliedRateBasisPoints, input.markupAtomic, input.txHash, input.state,
          input.recordedAtMs, new Date(input.recordedAtMs).toISOString(),
        )
        db.prepare(`
          UPDATE x402_nonce_reservation SET state = ?, settle_response_json = ?, cached_output_json = ?
          WHERE nonce_key = ?
        `).run(
          input.state,
          canonicalJson(input.settleResponse),
          input.cachedOutput !== undefined ? canonicalJson(input.cachedOutput) : null,
          key,
        )
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
      return Object.freeze({ ok: true, idempotent: false })
    },

    async readAssetPeriod(startInclusiveMs, endExclusiveMs) {
      if (!Number.isSafeInteger(startInclusiveMs) || !Number.isSafeInteger(endExclusiveMs)
        || startInclusiveMs < 0 || endExclusiveMs <= startInclusiveMs) {
        return Object.freeze({ ok: false, lineCount: 0, totalsByAsset: Object.freeze({}) })
      }
      const rows = db.prepare(`
        SELECT network, asset, settled_amount_atomic, markup_atomic
        FROM x402_settlement_line
        WHERE state = 'settled' AND recorded_at_ms >= ? AND recorded_at_ms < ?
        ORDER BY recorded_at_ms ASC, settlement_id ASC LIMIT ?
      `).all(startInclusiveMs, endExclusiveMs, MAXIMUM_LINES + 1)
      if (rows.length > MAXIMUM_LINES) {
        return Object.freeze({ ok: false, lineCount: rows.length, totalsByAsset: Object.freeze({}) })
      }
      const grouped = new Map()
      for (const row of rows) {
        const id = `${row.network}:${row.asset}`
        const cur = grouped.get(id) ?? { network: row.network, asset: row.asset, count: 0, settled: 0n, markup: 0n }
        cur.count += 1
        cur.settled += BigInt(row.settled_amount_atomic)
        cur.markup += BigInt(row.markup_atomic)
        grouped.set(id, cur)
      }
      const totalsByAsset = Object.freeze(Object.fromEntries(
        [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, g]) => [
          id,
          Object.freeze({
            network: g.network,
            asset: g.asset,
            lineCount: g.count,
            settledAmountAtomic: String(g.settled),
            summedMarkupAtomic: String(g.markup),
          }),
        ]),
      ))
      return Object.freeze({ ok: true, lineCount: rows.length, totalsByAsset })
    },

    close() {
      db.close()
    },
  })
}
