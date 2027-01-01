# PRD / TAD / ADR / MVP / GTM — Neutral `a2a-x402` Agent Service Monetization

## 1. Product Requirements (PRD)
- **Objective**: Enable agents hosted on `agentic-commerce-os` (`COMMERCE_CORE` + `edge` and `local-first` + `FulfillmentRuntime`) to declare monetizable service capabilities, issue neutral `PaymentRequired` challenges, verify and settle on-chain payments via `a2a-x402`, and record replay-fenced atomic ledger receipts.
- **Principles**:
  1. **Universality**: Multi-transport parity across A2A v0.1/v0.2 Standalone (`x402.payment.*`) and AP2 v0.2 Embedded (`CartMandate` / `PaymentMandate`), HTTP `402` (`PAYMENT-REQUIRED` / `PAYMENT-SIGNATURE` / `PAYMENT-RESPONSE` + v1 `X-PAYMENT*`), MCP `_meta["x402/payment*"]`, and WebMCP confirmation gates.
  2. **Neutrality**: Zero hardcoded facilitator URL, zero default chain/token bias, and `AgentCard` `required: false` by default so free discovery/catalog tools remain accessible alongside paid SKUs.
  3. **Agnosticity**: Open CAIP-2 (`^[a-z0-9-]{2,32}:[a-zA-Z0-9._-]{1,64}$`), exact `BigInt` decimal strings (`/^(?:0|[1-9]\d{0,77})$/`), 1-argument `JSON.parse` (no `context.source` dependency), and pure WinterCG WebCrypto (`crypto.subtle`).
  4. **Modularity**: Shared `X402JournalBackend` port (`src/domain/x402-journal-port.ts`) implemented by `X402SettlementJournal` SQLite Durable Object (`src/core/x402-settlement-journal.ts`, migration `v6`) and device-session `node:sqlite` (`scripts/durable-fulfillment/x402-sqlite-journal.mjs`), keeping `wrangler.local-first.jsonc` 100% locked-key clean.
  5. **Simplicity**: `$0` provider hard cap (`freeTier === true`, `providerHardCapUsd === 0`, `reservedCalls === 1`, manual redirect refusal, `<=30s`, `<=480,000 B`), `<600L/file`, and `<500,000 B/chunk` (`edge` slimmed from `492,362 B` below `390,000 B`).

## 2. Technical Architecture & Decisions (TAD / ADR)
- **ADR-1 (Edge Bundle Headroom)**: Migrating `src/edge/mcp.ts` and `src/local-host/workspace-pack-host.ts` from `McpServer` + `zod/v4` to low-level MCP `Server` + static JSON Schema eliminates duplicate `zod/v3` + `zod/v4` + `zod-to-json-schema` (`>100 kB` saved) while exposing `params._meta` natively for `x402/payment`. Externalizing `src/edge/experience-styles.css` as a Wrangler `Text` rule saves an additional `~16.8 kB`.
- **ADR-2 (Exact 6-Tuple Qualification & Replay Fence)**: `qualifyPaymentSubmission` binds `(scheme, network, asset, payTo, amount)` + `HMAC-SHA256` `quoteCommitment` over `(taskId, resource, inputDigest, quoteId, issuedAt, expiresAt)` before reserving `(network, asset, payer, nonce)` in `X402SettlementJournal` — preventing multi-tier `accepts[0]` confusion, cross-endpoint replay, and duplicate settlement.
- **ADR-3 (`SettlementFeeMode` & Multi-Currency Isolation)**: `RevenueLedger.readPeriod` groups strictly by ISO-4217 `currency` (`summedMarkupMinor: null` on mixed-currency windows), `X402SettlementJournal.readAssetPeriod` groups `BigInt` totals by `(network, asset)`, and `SettlementFeeMode` cleanly separates `'direct-first-party'` (`0` bps) from `'routed-marketplace'` (`1..1000` bps).
- **ADR-4 (3-Tier Autonomous Spend Governance)**: Outbound agent-as-buyer spend defaults to `0n` (`OUTBOUND_SPEND_DISABLED`), unlocks non-interactive Tier 1 execution only under a valid WebCrypto `Ed25519`/`ECDSA` `SpendMandateGrantV1` within `maxPerCallAtomic` & `maxWindowAtomic`, and escalates to Tier 2 human review above per-call caps or for push-only `upfront` flows.

## 3. MVP & Release Boundary (GTM)
- **Delivery Boundary**: `a2a-x402-live-settlement` is registered as `"closed"` in `docs/deploy-boundary-register.json` until pinned `agentic-gateway` integration, `$0` facilitator/RPC reservation proof, external-principal settlement evidence, and human release authorization within 24 hours are recorded.

### Host verification contract

Edge and local-first handlers use the same `configuredVerifier`. A URL alone
cannot authorize a request. The trusted host must supply `X402_VERIFIER_RESERVE`
and return the exact frozen effect, one free call, a provider hard cap of $0,
`quotaDenied: true`, known nonnegative `remainingAfterReservation` and an explicit
expiry. The Gateway checks the lease before dispatch. The current pinned transport
needs the legacy redirect guard. When Gateway supplies manual handling, the adapter
forwards the request unchanged. Remove the guard when the protected pin advances.
No live payment or settlement is authorized by these checks.
