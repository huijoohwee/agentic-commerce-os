# Synthetic reference reads

## Question fit

The Commerce implementation exercise translated these twelve hypothetical owner questions by hand before implementing the reader. They use invented sources and periods. In this table, a source is selected by jurisdiction and local ID, and comparisons on the same row are combined with AND.

| Domain | Owner question | Translation |
|---|---|---|
| Premises | What rent was published for a workshop in area A in November? | Select premises, type equals workshop, area equals A, period equals 2026-11. |
| Premises | Which premises entries in A have a published rent at most 80 units? | Select premises, area equals A, rent at-most 80. |
| Transport | Which stops fall between coordinates (1, 2) and (3, 4)? | Select transport, latitude at-least 1 and at-most 3, longitude at-least 2 and at-most 4. |
| Transport | What stop name was published under code S2? | Select transport, key S2. |
| Companies | What status and activity are on file for registration C1? | Select companies, key C1. |
| Companies | Which active businesses have activity A2? | Select companies, status equals active, activity equals A2. |
| Economy | Which figure was published for index I in October? | Select economy, indicator equals I, period equals 2026-10. |
| Economy | By what percentage did I change from October to November? | Outside the contract. Requires arithmetic across two rows. |
| Public services | Which permits are listed for activity A2? | Select public-services, activity equals A2. |
| Public services | Which entry describes permit P1? | Select public-services, key P1. |
| Financial reference | What published rate applied to series R on November 1? | Select financial-reference, series equals R, date equals 2026-11-01. |
| Financial reference | What will interest on my proposed borrowing cost next month? | Outside the contract. Requires a projection and borrower-specific inputs. |

Ten of twelve fit. The threshold was nine. This establishes query coverage for these examples. Buyer interviews, licence review, willingness to pay and first revenue remain open.

## Operator decisions

On 2026-11-30 the operator selected the existing SME business-pack service for the three reads, a Commerce-local synthetic pin index and the existing prior-read rule for reference.records.find. The service starts with an empty catalog. The operator or a test host admits sources. Fixture rows never ship as defaults.

## Reading a fixture

1. From a checkout with the locked dependencies installed, run `node --test test/domain/reference-reader.test.ts`. The clock in the tests is 2026-11-30 UTC.
2. For an MCP client, use `node scripts/sme-business-pack-local.mjs test/fixtures/reference/XA-financial-reference.json` as the stdio command. Set `REFERENCE_REVIEW_AGE_MS=604800000` for this fixture exercise. Startup reads the selected file into memory. Additional positional paths admit additional fixtures. The real clock applies on stdio, so this example expires.
3. Call `reference.records.find` with `{"sourceId":"XA/financial-reference","key":"F1"}`. At the fixture clock the rate is `"1.2300"` percent, as of 2026-11-01, attributed to Synthetic XA office under CC0-1.0. The same request past its freshness window returns UNKNOWN.

The service also supports `reference.sources.list` with `{}` and `reference.source.describe` with `{"sourceId":"XA/financial-reference"}`. The HTTP host can supply its reader when constructing the existing handler. Request arguments cannot admit sources, provide snapshot bytes, change the clock or set bounds.

## Wire contract

The source selector combines the jurisdiction, a slash and the local dataset id. Each UTF-8 snapshot has a schema, sourceId, descriptor revision, asOf and rows. The descriptor pins its exact byte length and SHA-256, including whitespace. The host supplies a finite snapshot byte budget and a licence review age. It supplies an in-memory map keyed by digest. Installation refuses an invalid descriptor before exposing a catalog.

Dates use YYYY-MM-DD. Retrieval times use UTC with optional three-digit milliseconds. The clock compares inclusive millisecond ages at midnight UTC for reviews and at the published retrieval instant for snapshot freshness. Integer cells use safe JSON integer literals. Decimal cells and conditions use ordinary signed decimal strings, preserving significant trailing zeros and values beyond binary floating-point precision. Text and code compare by code unit, dates by calendar date and numbers by numeric value. Keys are unique within a snapshot. Rows return in typed key order.

The byte bound applies to the complete KNOWN answer encoded as UTF-8 JSON. A refusal retains the source metadata available to the host. A missing source has null provenance fields. Every UNKNOWN answer has zero rows. An over-bound refusal carries the full matched count. The service also checks its existing MCP result encoding so a row set is consistent across transports.

## Verification

| Condition | Executable evidence |
|---|---|
| MRD-V1 | The source-contract case rejects malformed dates, sections, personal fields, constrained access, duplicate identity and invalid bounds. [Descriptor tests](../../test/domain/reference-reader.test.ts) |
| MRD-V2 | The answer-envelope and precision cases recompute both digests, replay at another clock, check key order and preserve exact decimal strings and units. [Answer tests](../../test/domain/reference-reader.test.ts) |
| MRD-V3 | The unknown-states and byte-bound cases exercise all seven reasons, including tampering, revision mismatch, expiry and overflow. [Failure cases](../../test/domain/reference-reader.test.ts) |
| MRD-V4 | The offline-read case instruments network access and snapshot reads and checks the domain import boundary. The service test exercises credential refusal. [Offline checks](../../test/domain/reference-reader.test.ts) |
| MRD-V5 | All twelve source fixtures serve KNOWN with one reader. Shared local dataset IDs resolve separately. [Jurisdiction fixtures](../../test/fixtures/reference) |
| MRD-V6 | Service discovery lists exactly three reference reads alongside the original four tools. API and MCP return the same answer, and list/describe perform zero snapshot reads. [Service tests](../../test/shared/sme-business-pack.test.ts) |
| MRD-V7 | A current KNOWN read passes prior-read, an old read fails, and an UNKNOWN read leaves the rule UNKNOWN. The seller join stays UNKNOWN in every case. [Playbook check](../../test/domain/playbook-reference.test.ts) |

With four-character keys and the XA premises fixture row shape, 878 matches used 64,197 snapshot bytes, 64,829 answer bytes and 64,973 bytes in a JSON-RPC response with request id 1. At 879 matches the service returned UNKNOWN and matchedCount 879. This measurement applies to that row shape and the existing 65,536-byte service ceiling. Different fields, attribution or request ids change the available space.

Real-source selection, publisher access, review of actual reuse terms and delivery require their own owner decisions. The first buyer test compares three sourced fixture answers with their undated versions and records whether an owner chooses at least two sourced answers and correctly explains the as-of date.

## Packed executable verification

Use `node --test test/domain/reference-package.test.mjs` or the existing `npm run test:domain` gate.

| Condition | Executable evidence |
|---|---|
| MRD-V8 | The check packs the built executable, verifies the tarball file list and manifest, and runs the documented command from an empty directory with a fresh offline npm cache. A network guard rejects socket connections and fetches. The demonstration returns a dated synthetic record and normal startup returns an empty catalog. |
| MRD-V9 | The same query and fixture clock produce the same answer and digest through the packed single-read command, packed MCP server, existing stdio adapter, and existing HTTP route. The check also verifies the recorded source commit and reader content revision. |
| MRD-N9 | The command rejects mixed pack selection. The loopback demo is absent from a default boot, non-loopback requests, and a release build. |

The package's [quickstart](../../packages/agentic-msme-mcp/README.md) uses a locally built tarball and the existing loopback Dev service. The registry gate stays closed. The first licence desk review still needs an owner-selected jurisdiction and domain.
