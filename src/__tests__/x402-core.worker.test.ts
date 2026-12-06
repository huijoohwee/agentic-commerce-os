import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { RevenueLedger } from '../core/revenue-ledger.ts'
import { X402SettlementJournal } from '../core/x402-settlement-journal.ts'

describe('Core Durable Objects: multi-currency RevenueLedger and X402SettlementJournal', () => {
  it('isolates ISO-4217 currencies in RevenueLedger.readPeriod and sets summedMarkupMinor to null on mixed windows', async () => {
    const stub = env.REVENUE_LEDGER.get(env.REVENUE_LEDGER.newUniqueId())
    const result = await runInDurableObject(stub, async (instance) => {
      const ledger = instance as RevenueLedger
      const t1 = 1_800_000_000_100
      const t2 = 1_800_000_000_200
      await ledger.appendLine({
        settlementId: 'settle-usd-1',
        agentId: 'agent-1',
        settledAmountMinor: 10_000,
        currency: 'USD',
        appliedRateBasisPoints: 250,
        markupMinor: 250,
        recordedAtMs: t1,
        recordedAt: new Date(t1).toISOString(),
      })
      await ledger.appendLine({
        settlementId: 'settle-jpy-1',
        agentId: 'agent-1',
        settledAmountMinor: 15_000,
        currency: 'JPY',
        appliedRateBasisPoints: 250,
        markupMinor: 375,
        recordedAtMs: t2,
        recordedAt: new Date(t2).toISOString(),
      })
      const mixed = await ledger.readPeriod(1_800_000_000_000, 1_800_000_001_000)
      const usdOnly = await ledger.readPeriod(1_800_000_000_000, 1_800_000_001_000, 'USD')
      return { mixed, usdOnly }
    })

    expect(result.mixed).toMatchObject({
      ok: true,
      lineCount: 2,
      summedMarkupMinor: null,
      totalsByCurrency: {
        JPY: { lineCount: 1, settledAmountMinor: 15_000, summedMarkupMinor: 375 },
        USD: { lineCount: 1, settledAmountMinor: 10_000, summedMarkupMinor: 250 },
      },
    })
    expect(result.usdOnly).toMatchObject({
      ok: true,
      lineCount: 1,
      summedMarkupMinor: 250,
    })
  })

  it('enforces replay nonce fencing, idempotent replay, and BigInt asset period grouping in X402SettlementJournal DO', async () => {
    const stub = env.X402_SETTLEMENT_JOURNAL.get(env.X402_SETTLEMENT_JOURNAL.newUniqueId())
    const outcome = await runInDurableObject(stub, async (instance) => {
      const journal = instance as X402SettlementJournal
      await journal.reserveQuotes([{
        quoteId: 'qt-do-1',
        taskId: 'task-do-1',
        resource: 'https://commerce.example/services/sme-pack',
        inputDigest: 'bf40745fc3c0d6031f7e98063d4d5783aec10a93fe25a2a141e2ac365b102703',
        scheme: 'exact',
        network: 'eip155:8453',
        asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
        amount: '1000000',
        issuedAt: 1_765_000_000_000,
        expiresAt: 1_765_000_600_000,
      }])
      const firstClaim = await journal.claimSubmissionNonce({
        network: 'eip155:8453',
        asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
        nonce: '0xnonce_do_1',
        taskId: 'task-do-1',
        requestDigest: 'req-digest-1',
        expiresAtMs: 1_765_000_600_000,
      })
      const recorded = await journal.recordSettlementOutcome({
        settlementId: 'x402-settle-do-1',
        taskId: 'task-do-1',
        skuId: 'sme-pack',
        agentId: 'agent-1',
        scheme: 'exact',
        network: 'eip155:8453',
        asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
        payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
        nonce: '0xnonce_do_1',
        requestDigest: 'req-digest-1',
        settledAmountAtomic: '1000000',
        feeMode: 'direct-first-party',
        appliedRateBasisPoints: 0,
        markupAtomic: '0',
        txHash: '0xtx_do_1',
        state: 'settled',
        settleResponse: { success: true, transaction: '0xtx_do_1', network: 'eip155:8453' },
        cachedOutput: { delivered: true },
        recordedAtMs: 1_765_000_100_000,
      })
      const sameReplay = await journal.claimSubmissionNonce({
        network: 'eip155:8453',
        asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
        nonce: '0xnonce_do_1',
        taskId: 'task-do-1',
        requestDigest: 'req-digest-1',
        expiresAtMs: 1_765_000_600_000,
      })
      const forgedReplay = await journal.claimSubmissionNonce({
        network: 'eip155:8453',
        asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
        nonce: '0xnonce_do_1',
        taskId: 'task-do-2',
        requestDigest: 'req-digest-2',
        expiresAtMs: 1_765_000_600_000,
      })
      const period = await journal.readAssetPeriod(1_765_000_000_000, 1_765_000_200_000)
      return { firstClaim, recorded, sameReplay, forgedReplay, period }
    })

    expect(outcome.firstClaim).toEqual({ status: 'claimed' })
    expect(outcome.recorded).toEqual({ ok: true, idempotent: false })
    expect(outcome.sameReplay).toMatchObject({ status: 'idempotent-replay', state: 'settled', cachedOutput: { delivered: true } })
    expect(outcome.forgedReplay).toEqual({ status: 'duplicate-nonce' })
    expect(outcome.period).toMatchObject({
      ok: true,
      lineCount: 1,
      totalsByAsset: {
        'eip155:8453:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913': {
          lineCount: 1,
          settledAmountAtomic: '1000000',
          summedMarkupAtomic: '0',
        },
      },
    })
  })
})
