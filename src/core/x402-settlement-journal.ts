import { DurableObject } from 'cloudflare:workers'
import type {
  X402AssetPeriodTotal,
  X402JournalBackend,
  X402NonceClaimResult,
  X402SettlementRecordInput,
} from '../domain/x402-journal-port.js'
import type { QuoteClaims, SettleResponse } from '../domain/x402-protocol-contract.js'
import { canonicalJson } from '../shared/digest.js'
import { computeAtomicMarkup } from './take-rate.js'

const ATOMIC_UINT_PATTERN = /^(?:0|[1-9]\d{0,77})$/u
const CAIP2_PATTERN = /^[a-z0-9-]{2,32}:[a-zA-Z0-9._-]{1,64}$/u
export const MAXIMUM_X402_PERIOD_LINES = 500

export class X402SettlementJournal extends DurableObject<CoreEnv> implements X402JournalBackend {
  readonly #sql: SqlStorage

  constructor(state: DurableObjectState, env: CoreEnv) {
    super(state, env)
    this.#sql = state.storage.sql
    state.blockConcurrencyWhile(async () => {
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS x402_quote_reservation (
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
      )`)
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS x402_nonce_reservation (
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
      )`)
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS x402_settlement_line (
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
      )`)
      this.#sql.exec(`CREATE INDEX IF NOT EXISTS x402_settlement_period
        ON x402_settlement_line(recorded_at_ms, settlement_id)`)
    })
  }

  async reserveQuotes(quotes: readonly QuoteClaims[]): Promise<Readonly<{ ok: true; reservedCount: number }>> {
    this.ctx.storage.transactionSync(() => {
      for (const q of quotes) {
        this.#sql.exec(
          `INSERT INTO x402_quote_reservation (
            quote_id, task_id, resource_url, input_digest, scheme, network, asset, pay_to,
            amount_atomic, issued_at_ms, expires_at_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(quote_id) DO NOTHING`,
          q.quoteId, q.taskId, q.resource, q.inputDigest, q.scheme, q.network, q.asset,
          q.payTo, q.amount, q.issuedAt, q.expiresAt,
        )
      }
    })
    return Object.freeze({ ok: true, reservedCount: quotes.length })
  }

  async claimSubmissionNonce(input: Readonly<{
    network: string
    asset: string
    payer: string
    nonce: string
    taskId: string
    requestDigest: string
    expiresAtMs: number
  }>): Promise<X402NonceClaimResult> {
    const key = nonceKey(input.network, input.asset, input.payer, input.nonce)
    const existing = this.#sql.exec<StoredNonceRow>(
      'SELECT * FROM x402_nonce_reservation WHERE nonce_key = ?',
      key,
    ).toArray()[0]
    if (existing) {
      if (existing.task_id === input.taskId
        && existing.request_digest === input.requestDigest
        && (existing.state === 'settled' || existing.state === 'settlement_pending')
        && existing.settle_response_json) {
        const replayState = existing.state === 'settled' ? 'settled' as const : 'settlement_pending' as const
        return Object.freeze({
          status: 'idempotent-replay' as const,
          state: replayState,
          settleResponse: JSON.parse(existing.settle_response_json) as SettleResponse,
          ...(existing.cached_output_json !== null
            ? { cachedOutput: JSON.parse(existing.cached_output_json) as unknown }
            : {}),
        })
      }
      return Object.freeze({ status: 'duplicate-nonce' })
    }
    this.#sql.exec(
      `INSERT INTO x402_nonce_reservation (
        nonce_key, network, asset, payer, nonce, task_id, request_digest, expires_at_ms, state
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'claimed')`,
      key, input.network, input.asset, input.payer, input.nonce, input.taskId,
      input.requestDigest, input.expiresAtMs,
    )
    return Object.freeze({ status: 'claimed' })
  }

  async recordSettlementOutcome(
    input: X402SettlementRecordInput,
  ): Promise<Readonly<{ ok: boolean; idempotent?: boolean; code?: string }>> {
    if (!CAIP2_PATTERN.test(input.network)
      || !ATOMIC_UINT_PATTERN.test(input.settledAmountAtomic)
      || !ATOMIC_UINT_PATTERN.test(input.markupAtomic)) {
      return Object.freeze({ ok: false, code: 'x402_settlement_malformed' })
    }
    const expectedMarkup = computeAtomicMarkup(input.settledAmountAtomic, input.appliedRateBasisPoints, input.feeMode)
    if (expectedMarkup !== input.markupAtomic) {
      return Object.freeze({ ok: false, code: 'x402_markup_mismatch' })
    }
    if ((input.state === 'settled' || input.state === 'settlement_pending') && !input.txHash) {
      return Object.freeze({ ok: false, code: 'x402_tx_hash_required' })
    }
    const key = nonceKey(input.network, input.asset, input.payer, input.nonce)
    const prior = this.#sql.exec<{ settlement_id: string; state: string; tx_hash: string }>(
      'SELECT settlement_id, state, tx_hash FROM x402_settlement_line WHERE settlement_id = ?',
      input.settlementId,
    ).toArray()[0]
    if (prior) {
      if (prior.state === 'settlement_pending' && input.state === 'settled' && prior.tx_hash === input.txHash) {
        this.ctx.storage.transactionSync(() => {
          this.#sql.exec('UPDATE x402_settlement_line SET state = ? WHERE settlement_id = ?', 'settled', input.settlementId)
          this.#sql.exec(
            'UPDATE x402_nonce_reservation SET state = ?, settle_response_json = ? WHERE nonce_key = ?',
            'settled', canonicalJson(input.settleResponse), key,
          )
        })
        return Object.freeze({ ok: true, idempotent: false })
      }
      return prior.tx_hash === input.txHash
        ? Object.freeze({ ok: true, idempotent: true })
        : Object.freeze({ ok: false, code: 'x402_settlement_precondition_failed' })
    }
    this.ctx.storage.transactionSync(() => {
      this.#sql.exec(
        `INSERT INTO x402_settlement_line (
          settlement_id, nonce_key, task_id, sku_id, agent_id, scheme, network, asset, pay_to, payer,
          settled_amount_atomic, fee_mode, applied_rate_basis_points, markup_atomic, tx_hash, state,
          recorded_at_ms, recorded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        input.settlementId, key, input.taskId, input.skuId, input.agentId, input.scheme, input.network,
        input.asset, input.payTo, input.payer, input.settledAmountAtomic, input.feeMode,
        input.appliedRateBasisPoints, input.markupAtomic, input.txHash, input.state,
        input.recordedAtMs, new Date(input.recordedAtMs).toISOString(),
      )
      this.#sql.exec(
        `UPDATE x402_nonce_reservation
         SET state = ?, settle_response_json = ?, cached_output_json = ?
         WHERE nonce_key = ?`,
        input.state,
        canonicalJson(input.settleResponse),
        input.cachedOutput !== undefined ? canonicalJson(input.cachedOutput) : null,
        key,
      )
    })
    return Object.freeze({ ok: true, idempotent: false })
  }

  async readAssetPeriod(startInclusiveMs: number, endExclusiveMs: number): Promise<Readonly<{
    ok: boolean
    lineCount: number
    totalsByAsset: Readonly<Record<string, X402AssetPeriodTotal>>
  }>> {
    if (!Number.isSafeInteger(startInclusiveMs) || !Number.isSafeInteger(endExclusiveMs)
      || startInclusiveMs < 0 || endExclusiveMs <= startInclusiveMs) {
      return Object.freeze({ ok: false, lineCount: 0, totalsByAsset: Object.freeze({}) })
    }
    const rows = this.#sql.exec<StoredSettlementRow>(
      `SELECT network, asset, settled_amount_atomic, markup_atomic
       FROM x402_settlement_line
       WHERE state = 'settled' AND recorded_at_ms >= ? AND recorded_at_ms < ?
       ORDER BY recorded_at_ms ASC, settlement_id ASC LIMIT ?`,
      startInclusiveMs, endExclusiveMs, MAXIMUM_X402_PERIOD_LINES + 1,
    ).toArray()
    if (rows.length > MAXIMUM_X402_PERIOD_LINES) {
      return Object.freeze({ ok: false, lineCount: rows.length, totalsByAsset: Object.freeze({}) })
    }
    const grouped = new Map<string, { network: string; asset: string; count: number; settled: bigint; markup: bigint }>()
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
  }
}

type StoredNonceRow = Readonly<{
  nonce_key: string
  task_id: string
  request_digest: string
  state: string
  settle_response_json: string | null
  cached_output_json: string | null
}>

type StoredSettlementRow = Readonly<{
  network: string
  asset: string
  settled_amount_atomic: string
  markup_atomic: string
}>

function nonceKey(network: string, asset: string, payer: string, nonce: string): string {
  return `${network}|${asset}|${payer.toLowerCase()}|${nonce}`
}
