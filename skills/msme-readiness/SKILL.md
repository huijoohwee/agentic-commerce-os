---
name: msme-readiness
description: Verify dated MSME reference records, stress-test loan repayments, and assess offer economics offline at $0 without giving financial, legal, or tax advice. Activate for pre-opening cost/lease/rate checks, debt-service headroom scenarios, or merchant offer readiness; skip for live payment settlement or external web scraping.
---

# MSME readiness, reference verification, and repayment stress checks

This skill is plain Markdown (`authority: false`) for any agent host. Every step runs offline or over loopback MCP at `$0` incremental spend with zero external API calls, zero model invocations inside tools, and zero state mutation. Outputs are dated reference facts or deterministic arithmetic over caller-supplied figures, never underwriting, valuation, accounting, legal, tax, or financial advice.

## 1. Select the narrowest MCP profile and transport

Connect to `agentic-msme-mcp` over local `stdio` (`serve`) or loopback stateless Streamable HTTP (`serve --http --host 127.0.0.1 --port 3000` targeting `POST /mcp`), choosing the smallest `--profile` for the task:

| Task | Profile | Exposed read-only tools |
|---|---|---|
| Published reference lookup only | `reference` | `reference.sources.list`, `reference.source.describe`, `reference.records.find` |
| Financing & rate-shock math only | `finance` | `finance.repayment.scenario` |
| Combined pre-opening readiness | `all` | All four read-only tools above |

All tools carry `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, and `openWorldHint: false`. Never supply bearer tokens, cookies, or personal data.

## 2. Verify dated reference figures before citing them

Never state an official rate, fee, threshold, or premises figure from model memory without checking admitted snapshots:

1. Call `reference.sources.list` (`{}`) to inspect admitted `sourceId`, `jurisdiction`, `domain`, `licence`, and `asOf` metadata without opening snapshot bytes. An empty list means no reference file is installed: say so, give no figure, and continue with the loan and offer checks, which do not need one.
2. Call `reference.source.describe` (`{"sourceId": "<id>"}`) to confirm field names, exact units, condition limits, and licence attribution.
3. Call `reference.records.find` with exact `key` or bounded `conditions` (`equals`, `at-least`, `at-most`).
4. When `state === "KNOWN"`, cite `source.publisher.name`, `source.licence`, `asOf`, exact string-preserved decimals, and `answerDigest`. If `demonstration.synthetic === true`, label the figure explicitly as synthetic demonstration data.
5. When `state === "UNKNOWN"` (`source-unknown`, `source-unpinned`, `snapshot-unverified`, `snapshot-expired`, `licence-unreviewed`, `query-invalid`, `result-over-bound`), report `UNKNOWN` and the exact `reason` — never substitute recalled numbers or treat `missing` as `0`.

## 3. Stress-test loan repayments and operating cashflow headroom

Before committing to equipment, fit-out, working-capital, or takeover debt, evaluate repayment sensitivity with `finance.repayment.scenario`:

1. Supply `principal`, `annualRatePercent`, and `termMonths` (plus optional 3-letter `currencyCode`, `existingMonthlyDebtService`, `monthlyNetOperatingCashflow`, and `stressRateBps` defaulting to `[100, 200, 300]`).
2. Keep calculations in one declared currency (`conversionApplied: false`); never invent FX rates or substitute `0` when `monthlyNetOperatingCashflow` is unknown (`null`).
3. Report both the `baseline` schedule (`monthlyPayment`, `totalInterest`, `year1PrincipalPaid`, `year1InterestPaid`, `endingBalanceYear1`) and every stressed rate row (`monthlyPaymentDelta`, `totalInterestDelta`, `debtServiceCoverageRatio`, `debtServiceShareRatio`, `monthlyCashflowHeadroom`).
4. Flag negative `monthlyCashflowHeadroom` or `debtServiceCoverageRatio < 1.25` as an arithmetic stress signal for human review, and include the returned `caveat` and `answerDigest`.

## 4. Pair with offer economics and preserve human gates

When assessing a merchant offer or business takeover alongside reference and financing checks:

- Check contribution margin, first-sale net, ten-sale net, and break-even volume (`evaluateOfferSetup` / `sme.business-plan` / `sme.takeover-checker`), keeping unvalidated demand labelled `unvalidated`.
- Distinguish observed evidence (`document_reviewed`, `counted`, `directly_observed`) from `assumption` or `self_reported` inputs.
- Keep `humanReview: "still-required"` intact: passing local arithmetic or reference checks never authorizes publication, borrowing, lease execution, or payment settlement.
