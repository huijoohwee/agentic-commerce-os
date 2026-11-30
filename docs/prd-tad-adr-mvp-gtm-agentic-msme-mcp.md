---
title: "Reference answers for small-business agents: sourced, dated, read-only records from published data"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "0.2.0"
revision: "0.2.0"
date: "2026-11-30"
lang: "en-US"
frontmatter_contract: "required"
owner: "Commerce product function"
continuity_id: "MSME-REFERENCE-DATA-001"
prd_revision: "0.2.0"
tad_revision: "0.2.0"
adr_revision: "0.2.0"
mvp_revision: "0.2.0"
gtm_revision: "0.2.0"
local_rung: "dev-proven"
delivered_rung: "undocumented"
lifecycle_status: "proposed"
demand_status: "unvalidated"
lane: "authoring"
universal_scope: true
worktree_id: "device-0232231d4a19--msme-reference-package"
agent_id: "cursor-agent"
guideline_revision: "3.5.1"
source_docs:
  - "guideline/prd-tad-adr-mvp-gtm"
  - "huijoohwee.github.io@1325c9635b841be8f63d628ad9fffc1d731cf6cb:guidelines/prd-tad-adr-mvp-gtm-diagram-guidelines.companion.md"
  - "huijoohwee.github.io@1325c9635b841be8f63d628ad9fffc1d731cf6cb:guidelines/codebase-neutrality-guidelines.md"
  - "agentic-commerce-os@772f1905dcbd8623c991259881a789bf072aeb0f:public/local-first/sme-business-pack-core.js"
  - "agentic-commerce-os@9d8f5fc042513e235cd51bf1ca552ea3c18dea8d:src/local-first/sme-reference-tools.ts"
  - "agentic-commerce-os@772f1905dcbd8623c991259881a789bf072aeb0f:src/domain/playbook-pack.ts"
  - "agentic-commerce-os@9d8f5fc042513e235cd51bf1ca552ea3c18dea8d:scripts/sme-business-pack-local.mjs"
  - "agentic-gateway@c30bef19c05589ebe7b8dd7eb116f6a836db9a2b:resolver.mjs"
  - "agentic-gateway@c30bef19c05589ebe7b8dd7eb116f6a836db9a2b:references.mjs"
  - "agentic-os@912a254cedf843a7aaaabcde7e63d3189925a529:catalog/fleet-ownership.json"
  - "AGENTIC-COMMERCE-PLAYBOOK-001@0.1.3"
  - "COMMERCE-CONTROL-PLANE-001@0.4.3"
  - "PRD-TAD-ADR-COMMERCE-A2MCP-001@0.5.6"
---

# Reference answers for small-business agents: sourced, dated, read-only records from published data

The owner of a micro, small or medium enterprise asks an assistant factual questions about the place they trade in: what a premises costs, how goods and people move, whether a counterparty is registered, what an economic indicator was, which public service applies, and which official financial figure is in force. An assistant that answers from memory gives no source and no date. This artifact specifies a reference answer: a record read from a published dataset, returned with its publisher, licence and as-of date, or returned as unknown.

This artifact is one joined record at `MSME-REFERENCE-DATA-001@0.2.0`. The synthetic reader, service discovery and playbook fixture pass their local checks. Demand is unvalidated. [Implementation evidence](evidence/reference-reads.md) Revision 0.2.0 keeps the capability in the product's repository and adds a package runner and a single-request demonstration over the same reader. Product, repository, protocol, vendor and jurisdiction names appear only in the reference implementation.

## Scope and join

- **Reference answer.** A reference answer is data. It holds rows from one published source, the source's identity and licence, the date the rows describe, and a digest. It holds no advice, no estimate and no personal data.
- **Headless.** The contract defines a source descriptor, a reader and an answer. It defines no user interface, no model, no prompt, no agent runtime and no transport. Each of those is a consumer.
- **Unopinionated.** The contract fixes the shape of a question and the meaning of an answer. It does not choose a jurisdiction, a domain or a source. A source the operator has not admitted does not exist.
- **Original.** The design derives from the owners' existing contracts named in the reference-implementation sections. No external reference design is named, copied or added as a dependency.
- **Companion split.** This is the stated companion of `AGENTIC-COMMERCE-PLAYBOOK-001@0.1.3`. That artifact is at its line limit and serves a seller who gates agent operations. This one serves an owner who asks factual questions. The playbook governs operation classes, rule kinds and outcomes; this artifact adds none.
- **Conflict rule.** Where a statement here disagrees with an owner's published contract, the owner governs and this artifact is revised.
- **0.** The synthetic reader, the three reads and the playbook fixture pass their local checks, MRD-V1 to MRD-V7. No real source is admitted, no package exists and nothing is delivered. Owner pain, admissible sources and willingness to pay are unknown.
- **1.** One official source has a recorded licence review that admits it, and one documented command on a clean machine prints a dated demonstration answer, MRD-V8 and MRD-V9.
- **Not in scope.** Retrieval from any real publisher, interpretation of a figure, conversion between units or currencies, free-text search, a library export for other products, a dedicated repository, and any production delivery.

## Decision record (ranked next outcome)

| Rank | Next outcome | Riskiest uncertainty | Cheapest sufficient test | Threshold / window | Stop / revisit | Bounds |
|---|---|---|---|---|---|---|
| 1 | One official source in one jurisdiction has a recorded licence review that admits it | It may be that no candidate is keyless, free, reusable with attribution and free of personal fields | Desk review of the published reuse terms of one candidate per domain; no retrieval | At least 1 source admitted by a named reviewer, and candidates in at least 4 of 6 domains. One slice. | None admissible: change the jurisdiction or domain under MRD-Q6 | 90 active minutes; reading only; $0; operator instruction first |
| 2 | One owner sees the same three answers with and without source and date and says which they would act on | Owners may not value a dated answer enough to accept "unknown" | Show fixture answers on paper; no charge | Sourced form chosen for at least 2 of 3. Before any retrieval. | No preference: do not retrieve the admitted source | 30 active minutes; $0 |
| 3 | One documented command on a clean machine prints a dated demonstration answer and exits | The reader's source cannot run unbuilt from an installed package, so a built runner could drift from the service | Build the runner from the reader source, pack it, run the packed bytes in an empty directory, and compare its answer digest with the service's | Exit 0 from one command, and equal digests on both adapters. One slice; independent of outcomes 1 and 2. | Digests differ: fix the build before any publication | 90 active minutes; packed bytes only; no publication; $0 |

## PRD

### Problem statement

A small business decides on a lease, a hire, a price or a takeover using facts about its surroundings. Official bodies publish many of those facts as open datasets. An assistant that recalls them cannot say where a figure came from or when it was true, and the owner cannot tell a current figure from an old one. Connecting an assistant to each dataset one at a time produces a long list of tools, each written for one place. The opportunity is three read operations that work for any admitted source in any jurisdiction and that always return the source and the date, or say unknown.

### Personas and journey stage

| Persona | Job to be done | Journey stage addressed |
|---|---|---|
| Business owner | Get a figure they can show to an adviser or lender | Ask and decide |
| Source reviewer (the operator or their delegate) | Decide whether a published source may be used and how old it may be | Admit a source |
| Integrator | Connect any assistant with one command or one request, without a checkout and without learning each dataset | Try, discover and read |
| Pack author (joined playbook) | Require a current official figure before a staged change | Write a rule |
| Maintainer | Add a jurisdiction without adding code | Add descriptors |

### Pain-point-to-feature mapping

No user research exists. Each pain is inferred from one product's code and documents and is marked `unvalidated`.

| Pain | Hook | Break | Fix | Close | Reuse or build |
|---|---|---|---|---|---|
| MRD-P1 An assistant states an official figure with no source or date (`unvalidated`) | "Where did that come from, and as of when?" | Recall has no provenance | MRD-F2 | Every answer names its source, licence and as-of date | Reuse the existing digest utility; new answer envelope |
| MRD-P2 An old figure looks the same as a current one (`unvalidated`) | "Is this still the rate?" | No age limit on a figure | MRD-F3 | A source past its age limit answers unknown | Reuse the existing expiry rule for public artifacts; new reader |
| MRD-P3 Each place needs its own code (`unvalidated`) | "Does this work where I trade?" | Sources are hard-coded per place | MRD-F1, MRD-F5 | A jurisdiction is a set of descriptors | Reuse the existing exact-key loader pattern; new descriptor schema |
| MRD-P4 A live source is slow, limited or down when asked (`unvalidated`) | "Why did the answer fail today?" | Each answer depends on a publisher's uptime | MRD-F4 | An answer is computed from pinned bytes with no network call | Reuse the resolver owner's pinned index and verified read |
| MRD-P5 A tool per dataset makes a long list an assistant chooses badly from (`unvalidated`) | "Which of forty tools do I call?" | Tool count grows with sources | MRD-F6 | Three operations for every source | Reuse the existing service; no new server |
| MRD-P6 A rule cannot require a current official figure (`unvalidated`) | "Was the rate checked before this price change?" | Rules see no reference read | MRD-F7 | An existing rule kind names a reference read | Reuse the joined playbook unchanged |
| MRD-P7 Trying the reads needs a checkout, locked dependencies and a setting (`unvalidated`) | "Can I see an answer before I clone anything?" | The only local entry is a script inside the product's source tree | MRD-F9, MRD-F10 | One documented command, or one request, returns a dated answer | Reuse the existing local adapter and bundle build; new package directory |

### Question shapes by domain

Domains are tags in a descriptor. Code names none. The six below are the fixture coverage target, with one question shape each.

| Domain tag | Question shape | Query in the contract's shape |
|---|---|---|
| `premises` | "What figure was published for [premises type] in [area] for [period]?" | `equals` on type, area and period |
| `transport` | "Which stops lie inside [bounding box]?" | `at-least` and `at-most` on two coordinate fields |
| `companies` | "Is entity [registration id] recorded as active, and under which activity code?" | Key lookup |
| `economy` | "What was the published [indicator] for [period]?" | `equals` on indicator and period |
| `public-services` | "Which permits are listed for [activity code]?" | `equals` on activity code |
| `financial-reference` | "Which published rate applied to [series] on [date]?" | `equals` on series and date |

### User stories, acceptance criteria and VCCs

| ID | Priority | Story | Acceptance | VCC |
|---|---|---|---|---|
| MRD-F1 | Must | As a source reviewer I want one validated descriptor per source so that a source is admitted once, with its licence | Given a descriptor, when it is loaded, then unknown keys, a missing licence block, an undeclared field type and any field marked personal are refused with a reason | **MRD-V1** Verify a valid descriptor loads and each malformed fixture is refused with a reason by the `source-contract` check exiting 0, with no source, publisher or jurisdiction named in the loader |
| MRD-F2 | Must | As a business owner I want every answer to carry its source and date so that I can show where a figure came from | Given a query that matches, when the reader answers, then the answer carries source id, publisher, licence, attribution, as-of date, snapshot digest and rows | **MRD-V2** Verify identical descriptor, snapshot and query yield an identical answer digest and every KNOWN answer carries all provenance fields by the `answer-envelope` check exiting 0, with rows returned exactly as published |
| MRD-F3 | Must | As a business owner I want an old or missing figure reported as unknown so that I never act on a stale one | Given a source that is unpinned, unverified, past its age limit, unreviewed, or a result over the bound, when queried, then the answer is UNKNOWN with one reason and zero rows | **MRD-V3** Verify each UNKNOWN reason has a passing case and none returns a row by the `unknown-states` check exiting 0, with no truncated result |
| MRD-F4 | Must | As an integrator I want answers computed offline so that a publisher's uptime is not mine | Given the three operations, when each runs, then it opens no connection, calls no model and is class `read` | **MRD-V4** Verify the answer path makes zero network calls and zero model calls by the `offline-read` check exiting 0, with no credential accepted |
| MRD-F5 | Should | As a maintainer I want the same code for any place so that a jurisdiction is data | Given synthetic packs for two jurisdictions and six domain tags, when each is read, then all answer with identical code | **MRD-V5** Verify twelve synthetic sources answer and reader code names zero jurisdictions, publishers and domains by the `jurisdiction-fixtures` check exiting 0, with no operation added |
| MRD-F6 | Should | As an integrator I want three operations on an existing service so that discovery stays short | Given the hosting service, when its operations are listed, then exactly three reference reads appear and listing sources reads zero snapshot bytes | **MRD-V6** Verify three reads are listed and a source listing opens no snapshot by the `service-listing` check exiting 0, with the service's existing limits unchanged |
| MRD-F7 | Should | As a pack author I want to require a current reference read so that a staged change rests on a checked figure | Given a pack whose `prior-read` rule names a reference read, when a change is staged, then a KNOWN answer within the age passes and an UNKNOWN answer does not | **MRD-V7** Verify a KNOWN read passes, an UNKNOWN read yields UNKNOWN, and a reference answer never satisfies `source-join` by the `playbook-join` check exiting 0, with the evaluator and its eight kinds unchanged |
| MRD-F9 | Should | As an integrator I want one command that needs no checkout so that I see a dated answer before I adopt anything | Given a machine with only the runtime, when the documented command runs with the demonstration choice, then it prints one KNOWN answer with its source, licence and as-of date, states that the answer is synthetic, and exits 0; with no choice it lists zero sources | **MRD-V8** Verify the packed runner, run in an empty directory with no checkout, prints one dated demonstration answer and exits 0 by the `clean-machine` check exiting 0, with no declared runtime dependency, no network call at run time and no source admitted by default |
| MRD-F10 | Should | As an integrator I want every entry point to give the same answer so that the way in never matters | Given one query and one pack, when it is read through the package runner, the local adapter and the service's single-request route, then the answer digests are equal | **MRD-V9** Verify the runner's answer digest equals the service's for the same query and pack, and that the runner records the reader revision it was built from, by the `adapter-parity` check exiting 0, with no second reader implementation |
| MRD-F8 | Could | As a source reviewer I want a person-started retrieval so that a real source can be pinned | Given a recorded licence review, when the operator runs retrieval, then one snapshot and one pin are written and nothing else changes | Stated at the revision that admits MRD-G3 and MRD-G4 |

### Success metrics

Baselines come from [Baseline observations](#baseline-observations--reference-implementation).

| Metric | Baseline | Target | Timeline |
|---|---|---|---|
| Contract items present | 0 of 16 | 7 of 16 after Phase 2 (descriptor, reader, envelope, MRD-N2, MRD-N3, MRD-N4, MRD-N8); 9 of 16 after Phase 3 (adds MRD-N6 and reference-pack fixtures) | Phases 2 and 3 |
| Reference operations | 0 | 3, and never more | Phase 4 |
| Question shapes expressible | Untested | At least 9 of 12 | Phase 1 |
| Network calls in the answer path | 0; no answer path exists | 0 | Every phase |
| Files that name a jurisdiction | 2, both in user-facing text; no reader exists | 0 | Phase 3 |
| New runtime dependencies | 0 | 0 | Every phase |
| Readiness rung (local / delivered) | dev-proven / undocumented for the synthetic reads; spec-complete / undocumented for the runner | dev-proven / undocumented for the runner | After Phase 9 |
| Time-to-value (TTV steps) | 3 documented steps, from a prepared checkout | 1 command on a clean machine | Phase 9 |
| Time-to-value (TTV elapsed) | Unmeasured | Measured once on a clean machine; no target before that measurement | Phase 9 |
| Token cost / month | 0; the reader makes no model call | 0 | Every phase |
| Monthly TCO | 0 | 0 through Phase 5; snapshot storage and review labour unknown after | Every phase |
| ROI score | Unscored | Unscored until the economics owner's template is applied | Before baseline |

### MoSCoW priority and min-viable scope

- **Must:** MRD-F1 to MRD-F4. Together they make an answer sourced, dated, offline and honest about what it does not know.
- **Should:** MRD-F5 to MRD-F7, MRD-F9 and MRD-F10. Each needs fixtures for a second jurisdiction, a change on an existing surface, or a second adapter over the same reader.
- **Could:** MRD-F8; an instruction package that teaches list, describe, find and cite; a planning worksheet that cites an answer digest as evidence; a shared source connector for a second product; a public address for the single-request entry, once a real source is admitted and delivery is instructed.
- **Won't (this increment):** a tool per dataset; a free-text "ask" operation; a model in the answer path; live calls to a publisher; aggregation, ranking, conversion or advice; a source that needs a key, an account or a fee; a source with personal data; a new server, registry or controller; default sources; a dedicated repository; a library export from the package; a second implementation of the reader; real data inside the package.
- **Min-viable scope:** the four `Must` conditions on synthetic sources.

### Out of scope, dependencies and open questions

- **Out of scope:** turning a natural-language question into a query. The caller's assistant does that. This contract is the query and the answer.
- **Dependencies:** the joined playbook's operation classes and rule kinds; the product's existing service, limits, digest utility, local adapter and bundle build; the resolver owner's pinned index and manifest contract; the lifecycle owner's lane and check tooling.
- **Ecosystem outcome:** an owner shows a dated source instead of an assistant's recollection. Publishers keep their licences and attribution. Value exchanged is avoided search effort; payer evidence is absent.

| ID | Open question | Decision owner |
|---|---|---|
| MRD-Q1 | Existing small-business pack service, including its local adapter. | Commerce product function, decided for synthetic sources |
| MRD-Q2 | Product-local synthetic pins. A shared dataset kind awaits the resolver owner. | Commerce product function, synthetic scope only |
| MRD-Q3 | Classify all three reads in the playbook map. A KNOWN find supplies the existing prior-read fact. | Commerce product function, decided for synthetic sources |
| MRD-Q4 | Where do snapshot bytes live, and what is the largest admissible snapshot? | Commerce product function |
| MRD-Q5 | Who reviews a licence, how old may a review be, and may one person author and review? | Commerce product function |
| MRD-Q6 | Which jurisdiction and which domain come first? | First interviewed owner, recorded by the product function |
| MRD-Q7 | Is there a second consumer for economy or financial reference figures? | Lifecycle governance |
| MRD-Q8 | May the existing planning worksheet cite an answer digest as evidence? | Owner of the small-business workflow |
| MRD-Q9 | Which registry carries the package, under which name, and who holds the publishing credential? | Commerce product function, with the lifecycle owner for the release path |

## TAD

### Overview

Four parts: a source descriptor (data), a pinned snapshot (bytes), a reader (one pure function) and an answer (data). A host supplies a query and a clock; the reader returns an answer. Retrieval from a publisher is a separate step that a person starts and that no agent can call. Every entry point is an adapter over the one reader.

### Reference answer contract

**Terms.** A *source* is one dataset published by an official body. A *descriptor* describes one source. A *snapshot* is the exact bytes of a source, or of a bounded extract of it, taken at one time and identified by digest. A *reference pack* is a versioned list of descriptors and snapshot pins for one jurisdiction.

**Invariants.** These are part of the contract and cannot be switched off by a descriptor.

| ID | Invariant |
|---|---|
| MRD-N1 | Every operation is class `read`. Nothing here writes to a publisher or to a seller's record. |
| MRD-N2 | An answer is computed from a pinned snapshot. The answer path opens no connection. Retrieval is a host step a person starts. |
| MRD-N3 | Every answer carries source id, publisher, licence, attribution, as-of date and snapshot digest. Rows are labelled third-party data with a size bound, as CPB-N3 requires. |
| MRD-N4 | A source that is missing, unpinned, unverified, unreviewed or past its age limit is UNKNOWN. A result over the bound is UNKNOWN. UNKNOWN carries one reason and zero rows, and never becomes KNOWN. |
| MRD-N5 | The reader returns values and units as published. It does not convert, aggregate, rank, join sources, estimate or advise. |
| MRD-N6 | Jurisdiction, domain, publisher and field names are data. Reader and loader code name none. |
| MRD-N7 | A field that identifies a natural person is not admitted. A descriptor declares each field as not personal, and a field marked personal refuses the descriptor. |
| MRD-N8 | Model tokens are 0 and spend is 0. A source that needs a key, an account or a fee is not admitted. |
| MRD-N9 | A demonstration pack is synthetic. A host admits it only by an explicit choice, on the pack's own stated clock, and never in the same process as an admitted source. The runner says so beside every demonstration answer. |

**Descriptor shape.** One document per source, schema `[source-schema]/v1`. Each bound is `{value, source}` or null, and null is UNKNOWN.

| Section | Content |
|---|---|
| `identity` | Source id, revision, jurisdiction code, domain tag |
| `publisher` | Name and role of the publishing body |
| `licence` | Identifier, required attribution text, reviewer role and review date |
| `fields` | For each field: name, type (`text`, `code`, `integer`, `decimal`, `date`), unit as published, personal flag. One field is the key. |
| `limits` | Maximum age of a snapshot; maximum rows and bytes per answer; maximum conditions per query |
| `snapshot` | Digest, byte length, as-of date stated by the publisher, retrieval time |

**Query shape.** A source id; an optional key; a bounded list of conditions, each a declared field with `equals`, `at-least` or `at-most` and a value of the field's type. No free text, no expression, no ordering and no reference to a second source. Rows return in key order.

**Answer.** Schema `[answer-schema]/v1`: state, reason, source block, as-of date, retrieval time, snapshot digest, query digest, matched count, rows and answer digest, with the fixed label "published reference data; not verified by the host; not advice". The digest covers the descriptor revision, the snapshot digest, the query and the rows. It does not cover the clock.

| State | Reason | Meaning |
|---|---|---|
| KNOWN | `matched` | Rows are returned. They were true as of the as-of date. |
| KNOWN | `not-in-snapshot` | Zero rows. The snapshot holds no match. This is not evidence that the thing does not exist. |
| UNKNOWN | `source-unknown`, `source-unpinned` | No such admitted source, or no snapshot is pinned |
| UNKNOWN | `snapshot-unverified` | Bytes are unavailable or do not match the pinned digest |
| UNKNOWN | `snapshot-expired` | The clock is past retrieval time plus the maximum age, or the maximum age is null |
| UNKNOWN | `licence-unreviewed` | The licence review is null or older than the host's review bound |
| UNKNOWN | `query-invalid` | An undeclared field, a wrong type or too many conditions |
| UNKNOWN | `result-over-bound` | Matches exceed the row or byte bound. The matched count is returned so that the caller narrows the query. |

**Operations.** Three, all class `read`: *list sources* returns descriptor metadata and reads no snapshot; *describe source* returns one descriptor's fields, units, licence, as-of date and limits; *find records* takes a query and returns an answer. **Entry points.** The service answers a single request or a protocol session. The package runner has two modes: *serve* answers the three reads over standard streams until the caller closes them, and *read once* runs one read, prints the answer and exits. A host choice admits packs, sets the review age and selects the demonstration; a request argument never does. With no choice the catalog is empty.

**Playbook join.** The joined playbook is unchanged. A pack's `prior-read` rule may name *find records*; the host reports the read time only for a KNOWN answer. A pack parameter's source may cite an answer digest, and the value remains the author's. A reference answer is not the seller's record and never satisfies `source-join`. No ninth kind is added.

**Advisory guidance (not enforceable here).** An assistant states an official figure only from an answer in the current conversation, repeats its as-of date, and says "unknown" when the answer is UNKNOWN. This binds the assistant's instructions, not the reader, because the reader does not see free text.

### Component specifications and reuse record

Paths and revisions are in [Role bindings](#role-bindings--reference-implementation).

| Component | Responsibility | Decision and smallest delta | Runtime boundary | VCC | Evidence Reference | Local / delivered rung |
|---|---|---|---|---|---|---|
| MRD-C1 Descriptor schema and loader | Loader validates one descriptor | New, one owner; closed key set, following the existing exact-key loaders | Pure data and one pure function | MRD-V1 | [Local checks](evidence/reference-reads.md#verification) | dev-proven / undocumented |
| MRD-C2 Snapshot index and verified read | Index pins a digest; a read verifies supplied bytes | Verify the selected synthetic bytes against the admitted SHA-256 pin | Product-local synthetic index | MRD-V3 | [Synthetic pin checks](evidence/reference-reads.md#verification) | dev-proven / undocumented |
| MRD-C3 Reader | Reader returns rows for a query | New, one owner; three operators; one pass over the snapshot | Pure function; no I/O | MRD-V2, MRD-V4 | [Local checks](evidence/reference-reads.md#verification) | dev-proven / undocumented |
| MRD-C4 Answer envelope | Envelope binds rows to source, date and digest | New, one owner; canonical digest reused from the existing digest utility | Pure data | MRD-V2, MRD-V3 | [Local checks](evidence/reference-reads.md#verification) | dev-proven / undocumented |
| MRD-C5 Operation listing | Service lists three reads | Extend one existing service's tool list; no new server; decided by MRD-Q1 | Existing service and its limits | MRD-V6 | [Local checks](evidence/reference-reads.md#verification) | dev-proven / undocumented |
| MRD-C6 Reference pack fixtures | Fixtures cover two jurisdictions and six domain tags | New; synthetic rows under reserved jurisdiction codes; never loaded as defaults | Test data | MRD-V5 | [Local checks](evidence/reference-reads.md#verification) | dev-proven / undocumented |
| MRD-C7 Retrieval step | Step writes one snapshot and one pin | Deferred; host-only and person-started; owner per ADR MRD-A5 | Operator machine | Stated with MRD-F8 | None yet | undocumented / undocumented |
| MRD-C8 Instruction package | Package teaches list, describe, find and cite | Reuse the skills-catalog owner; not specified here | Other owner | That owner's check | None yet | undocumented / undocumented |
| MRD-C9 Package runner | Package owns one executable, its version, its quickstart and one demonstration pack | New directory in the product's repository; built from the reader source by the existing bundle build; exports an executable and no library entry | Caller's machine; standard streams | MRD-V8, MRD-V9 | [Packed executable checks](evidence/reference-reads.md#packed-executable-verification) | dev-proven / undocumented |

**Dependency order.** Descriptor, then reader and envelope, then fixtures, then the service listing, then the playbook fixture, then the package runner. The reader imports no handler, no resolver, no service and no user-interface module. Sharing is by declared export or exact pin, never by sibling source import.

**Invocation join.** No route is added. MRD-C5 adds three names to an existing tool list. MRD-C9 adds one executable name. Any command or binding token is assigned by the invocation-dictionary owner; none is invented here.

**Compatibility cases.** A source with a null maximum age. A snapshot whose bytes changed after pinning. A query on the key that matches nothing. A query matching one row more than the bound. A descriptor revised while a snapshot is pinned to the earlier revision. Two jurisdictions with the same source id. A text field whose content reads like an instruction. A runner built from a different reader revision than the service. A demonstration choice combined with a pack path, which the runner refuses before it serves. A runtime older than the runner's stated minimum.

**Migration and recovery.** Nothing existing changes in the minimum scope. Removing the three names from the tool list restores prior behavior exactly. Deleting a snapshot and its pin makes that source answer UNKNOWN. No persisted seller data is read or written. Withdrawing a package version leaves the service untouched.

### Applicable flows

| Flow type | Applicable? | View / reason |
|---|---|---|
| User journey | yes | MRD-D1 |
| Workflow | yes | MRD-D2 |
| Data flow | yes | MRD-D3 |
| Orchestration / harness | not applicable | This capability adds no dispatcher, loop, retry or fallback. The agent loop that calls it is bounded in the joined playbook at CPB-D4, and an UNKNOWN answer returns to that caller. |
| Topology | yes | MRD-D4, version 2. Retrieval, the snapshot store, the service and the package runner are four runtime components once MRD-F8 and MRD-F9 are admitted. |

Convention for all diagrams: a solid edge is a runtime call. A node whose label ends in "(planned)" is not built. These diagrams record the proposed topology. The implementation table below records the current synthetic scope.

**Diagram MRD-D1** · Class: Journey stage map · Notation: flowchart LR · Version: 1 — 2026-11-30
**Caption**: An owner asks, any assistant picks a source and reads it, and the owner receives either a dated, sourced figure or a plain "unknown".

```mermaid
flowchart LR
  J1["Ask a factual question<br/>Actor · business owner"] -->|"sync request"| J2["Pick a source<br/>Dispatcher · any assistant"]
  J2 -->|"sync request"| J3["Read records<br/>Executor · host (planned)"]
  J3 -->|"sync response"| J4["State the figure with source and date<br/>Producer · assistant"]
  J4 -->|"sync response"| J5["Decide or check further<br/>Actor · business owner"]
  J3 -->|"fallback · UNKNOWN"| J5
```

**Diagram MRD-D2** · Class: User workflow · Notation: sequenceDiagram · Version: 1 — 2026-11-30
**Caption**: One read verifies pinned bytes before the pure reader runs, so a missing or changed snapshot becomes UNKNOWN instead of an answer.

```mermaid
sequenceDiagram
  participant AS as Assistant (Dispatcher · any model or client)
  participant HO as Host (Executor · existing service)
  participant IX as Snapshot index (Store · pinned digests, planned)
  participant RD as Reader (Executor · pure, planned)
  AS->>HO: sync request · find records
  HO->>IX: read-only · select snapshot by pin
  IX-->>HO: sync response · verified bytes or refusal
  HO->>RD: sync request · descriptor, bytes, query, clock
  RD-->>HO: sync response · answer
  HO-->>AS: sync response · KNOWN rows or UNKNOWN with one reason
```

**Diagram MRD-D3** · Class: Data flow · Notation: flowchart LR · Version: 1 — 2026-11-30
**Caption**: A publisher's dataset becomes a pinned snapshot once, by a person; every later answer is derived from that snapshot and its descriptor alone.

```mermaid
flowchart LR
  D1["Published dataset<br/>Producer · official body"] -->|"batch · person-started"| D2["Snapshot and pin<br/>Store · content-addressed (planned)"]
  D3["Source descriptor<br/>Store · versioned data (planned)"] -->|"read-only"| D4["Reader<br/>Executor · pure (planned)"]
  D2 -->|"read-only"| D4
  D4 -->|"sync response"| D5["Answer<br/>Producer · labelled data (planned)"]
  D5 -->|"read-only"| D6["Assistant, rule fact or cited evidence<br/>Consumer · any surface"]
```

**Diagram MRD-D4** · Class: Runtime topology · Notation: flowchart TB · Version: 2 — 2026-11-30
**Caption**: The only outbound connection belongs to a person-started retrieval on the operator's machine; neither the service nor the package runner has a route to a publisher. Version note: 2 adds the package runner on the caller's machine.

```mermaid
flowchart TB
  subgraph PUB["Publisher network · external"]
    T1["Publisher endpoint<br/>Producer · official body"]
  end
  subgraph OPR["Operator machine · authoring lane"]
    T2["Retrieval step<br/>Executor · person-started (planned)"]
  end
  subgraph SVC["Service host · existing lanes"]
    T3["Snapshot store<br/>Store · residency decided by MRD-Q4 (planned)"]
    T4["Existing service with reader<br/>Executor · read operations"]
  end
  subgraph CAL["Caller's machine · assistant outside the contract"]
    T5["Assistant<br/>Consumer · any model or client"]
    T6["Package runner with reader<br/>Executor · read operations"]
  end
  T2 -->|"sync request · the only outbound connection"| T1
  T2 -->|"batch · snapshot and pin"| T3
  T4 -->|"read-only"| T3
  T5 -->|"sync request"| T4
  T5 -->|"sync request · standard streams"| T6
```

| Diagram | Node | Role · type | Status | Spec join |
|---|---|---|---|---|
| MRD-D1 | J1 Ask a factual question | Actor · business owner | existing role | MRD-P1 |
| MRD-D1 | J2 Pick a source | Dispatcher · any assistant | outside the contract | MRD-F6 |
| MRD-D1 | J3 Read records | Executor · host | planned | MRD-F2, MRD-F4 |
| MRD-D1 | J4 State the figure with source and date | Producer · assistant | outside the contract | Advisory guidance |
| MRD-D1 | J5 Decide or check further | Actor · business owner | existing role | MRD-F3 |
| MRD-D2 | AS Assistant | Dispatcher · any model or client | outside the contract | MRD-N1 |
| MRD-D2 | HO Host | Executor · existing service | existing | MRD-C5 |
| MRD-D2 | IX Snapshot index | Store · pinned digests | planned | MRD-C2 |
| MRD-D2 | RD Reader | Executor · pure | planned | MRD-C3 |
| MRD-D3 | D1 Published dataset | Producer · official body | external | MRD-N8 |
| MRD-D3 | D2 Snapshot and pin | Store · content-addressed | planned | MRD-C2, MRD-C7 |
| MRD-D3 | D3 Source descriptor | Store · versioned data | planned | MRD-C1 |
| MRD-D3 | D4 Reader | Executor · pure | planned | MRD-C3 |
| MRD-D3 | D5 Answer | Producer · labelled data | planned | MRD-C4 |
| MRD-D3 | D6 Assistant, rule fact or cited evidence | Consumer · any surface | not specified | MRD-F7 |
| MRD-D4 | T1 Publisher endpoint | Producer · official body | external | MRD-N2 |
| MRD-D4 | T2 Retrieval step | Executor · person-started | planned | MRD-C7 |
| MRD-D4 | T3 Snapshot store | Store · residency undecided | planned | MRD-C2, MRD-Q4 |
| MRD-D4 | T4 Existing service with reader | Executor · read operations | service existing; reader planned | MRD-C3, MRD-C5 |
| MRD-D4 | T5 Assistant | Consumer · any model or client | outside the contract | MRD-N1 |
| MRD-D4 | T6 Package runner with reader | Executor · read operations | dev-proven | MRD-C9 |

### Failure behavior, budgets and quality attributes

| Failure | Behavior |
|---|---|
| Descriptor missing, malformed or with a personal field | Loader refuses; the source is absent from the listing |
| Snapshot missing, or its bytes differ from the pin | UNKNOWN, `snapshot-unverified` |
| Clock past the age limit, or the limit is null | UNKNOWN, `snapshot-expired` |
| Licence review null or too old | UNKNOWN, `licence-unreviewed` |
| Result over the row or byte bound | UNKNOWN, `result-over-bound`, with the matched count |
| A publisher is unreachable | No effect on answers. Only retrieval fails, and the earlier pin stays until it expires. |
| A text field contains instructions | Returned as bounded labelled data. Nothing in the reader or host follows it. |

**Budgets.** Model tokens: 0. Spend: 0. Network calls in the answer path: 0. One pass over one snapshot per query. Snapshot size, rows and bytes per answer, conditions per query, maximum age and review age are host-configured bounds or descriptor values, not constants in code. Request size, response size and deadline are the hosting service's existing limits. Latency is unmeasured, and no target is set before a first measurement. Package size is unmeasured, and its bound is set after the first build. Each authored file stays under the owner's line limit and each bundle under its byte limit.

**Neutrality.** Reader and loader code name no jurisdiction, publisher, domain, currency, product or transport. Validation uses synthetic sources for two jurisdictions and six domain tags. A new operator or operation needs an ADR and a fixture in both jurisdictions.

**Determinism.** Identical descriptor, snapshot and query produce an identical answer digest. The state can change with the clock; the digest of a KNOWN answer cannot.

**Independence.** The reader is a different mechanism from the assistant that asks and from the person who admits a source. A solo operator may hold several roles; whether an answer is KNOWN still comes from the reader.

**Privacy, security and rights.** No personal field is admitted. No credential is accepted or stored. A publisher's licence and attribution travel with every answer. Third-party text is labelled data. A source is used only within the reuse terms its publisher states, and a source whose terms are unclear stays unadmitted.

### Deployment strategy and Deploy Boundary Register

| Gate | Condition | State |
|---|---|---|
| MRD-G0 Harness | The lifecycle doctor exits 0 in the canonical checkout | Doctor passed after the recovery-backed fast-forward to `772f190` |
| MRD-G1 Lane | A lane is admitted with declared write paths and this file as its plan | admitted on `772f190` |
| MRD-G2 Owner decisions | MRD-Q1 and MRD-Q2 are decided before the service listing; MRD-Q3 before the playbook fixture | operator selected all three synthetic bindings on 2026-11-30 |
| MRD-G3 Licence review | A named reviewer records the reuse terms of one real source | closed |
| MRD-G4 Retrieval | The operator instructs one person-started retrieval of that source | closed |
| MRD-G5 Publication | MRD-V8 and MRD-V9 hold, MRD-Q9 is decided, and the operator instructs one publication | closed |

| Boundary | From lane | To lane | Evidence Reference | Operator instruction | Rollback statement | State |
|---|---|---|---|---|---|---|
| Draft to tracked source | Authoring (untracked draft) | Authoring (admitted lane) | START on `772f190` | Implement the supplied plan | Revert the joined source documents | admitted |
| Source to protected branch | Authoring | Mirror | Matching protected PR and Integration Gate | Operator selected the implementation and release workflow | Revert and rerun the bound checks | governed by protected checks |
| Publisher to snapshot store | External | Authoring | None; needs MRD-G3 | None yet | Delete the snapshot and its pin; the source answers UNKNOWN | closed |
| Protected branch to delivery | Mirror | Delivery | None | None yet | Governed by the product's existing release contract | closed |
| Protected branch to package registry | Mirror | Delivery | None; needs MRD-G5 | None yet | Withdraw the version; the service is unaffected | closed |

## ADR

### ADR MRD-A1: Answers come from pinned snapshots, never from a live call
**Status**: Proposed · **Context**: a published source can be read when asked or read ahead of time. · **Decision**: a person-started step pins a snapshot by digest; every answer is computed from pinned bytes; the answer path has no network access. · **Alternatives**: a live call per question (rejected: the resolver owner's contract refuses a route whose cost or locality is unknown, the publisher's uptime and rate limits become the product's, and an answer cannot be replayed); model recall (rejected: no source and no date); datasets committed to the source tree (rejected: file and bundle limits, and a licence review per file with no expiry). · **Rationale**: one design gives provenance, replay, zero cost and independence from the publisher. · **Reuse compatibility**: matches the resolver owner's offline, zero-cost route rule and its verify-on-select index. · **TCO**: $0 to answer; storage and review labour unknown after Phase 5. · **Consequences**: an answer is only as fresh as the last retrieval; the age limit makes that visible. · **Revisit**: if MRD-H1 shows owners need figures fresher than a person can retrieve.

### ADR MRD-A2: Three read operations on an existing service; no new server
**Status**: Proposed · **Context**: each dataset could be its own tool, or one tool could take a question in words. · **Decision**: list sources, describe source and find records, added to one existing service's tool list under its existing limits. · **Alternatives**: a tool per dataset (rejected: the list grows with sources, each dataset becomes code, and an assistant chooses worse from a long list); one free-text "ask" tool (rejected: needs a model in the answer path and hides which source answered); a separate server (rejected: a parallel surface with its own limits and release). · **Rationale**: the smallest surface that works for any source. · **Reuse compatibility**: follows the existing service's pattern of one tool list shared by every adapter. · **TCO**: $0; three names to version. · **Consequences**: a question the query shape cannot express is not answered. · **Revisit**: if fewer than 9 of 12 question shapes fit.

### ADR MRD-A3: Jurisdiction and domain are data
**Status**: Proposed · **Context**: reference data is local by nature, and code written for one place does not travel. · **Decision**: a jurisdiction is a reference pack of descriptors; a domain is a tag; code names neither. Fixtures use reserved codes and synthetic rows. · **Alternatives**: one module per place (rejected: every place is a code change); a fixed domain list in code (rejected: the list differs by place). · **Rationale**: the contract is the same everywhere; only the sources differ. · **Reuse compatibility**: same rule the joined playbook applies to sectors. · **TCO**: $0. · **Consequences**: text in the product that names a jurisdiction is a finding to remove. · **Revisit**: if a second jurisdiction's fixtures need code.

### ADR MRD-A4: Unknown instead of stale, and no interpretation
**Status**: Proposed · **Context**: a figure past its age limit could be returned with a warning, and a reader could convert or summarize. · **Decision**: an expired, unverified or unreviewed source returns UNKNOWN with zero rows. A result over the bound is UNKNOWN, never truncated. The reader returns published values only. · **Alternatives**: return stale rows with a flag (rejected: a caller's model tends to drop the flag); truncate to the bound (rejected: a partial list reads as a complete one); convert units or currencies (rejected: an unsourced figure enters a sourced answer). · **Rationale**: an owner can act on "unknown"; they cannot detect a wrong figure. · **Reuse compatibility**: same rule as the existing public artifact's expiry and as CPB-N4. · **TCO**: $0. · **Consequences**: more UNKNOWN answers until sources are refreshed. · **Revisit**: if MRD-H1 shows owners want last-known values.

### ADR MRD-A5: One owner per concern; share a connector only after two consumers
**Status**: Proposed · **Context**: the resolver owner already holds a pinned index and optional provider connectors; one product needs reference reads. · **Decision**: the product owns its descriptors, reader and answer locally. The pinned index is reused from the resolver owner. Retrieval and any source-specific connector move to the resolver owner only when a second product needs them and that owner accepts. Instruction text belongs to the skills-catalog owner. · **Alternatives**: publish a shared package now (rejected: one consumer, no proof of fit); copy the index code (rejected: duplicate owner). · **Rationale**: extraction before a second caller fixes the wrong interface. · **Reuse compatibility**: same deferral rule as CPB-A4. · **TCO**: $0 now; a later move costs one owner release and one pin. · **Consequences**: a local index of the same shape may exist until MRD-Q2 is decided. · **Revisit**: on MRD-Q7.

### ADR MRD-A6: A source is admitted only with a recorded licence review
**Status**: Proposed · **Context**: open data carries reuse terms, and terms change. · **Decision**: a descriptor holds the licence identifier, the attribution text, the reviewer role and the review date. A null or expired review is UNKNOWN. A source needing a key, an account or a fee, or holding personal fields, is not admitted. · **Alternatives**: trust a publisher's "open" label (rejected: terms differ per dataset); review once (rejected: terms change). · **Rationale**: the publisher's terms are the only authority for reuse. · **Reuse compatibility**: follows the planning guideline's rule to preserve reference-use restrictions. · **TCO**: review labour, unmeasured. · **Consequences**: fewer sources, each defensible. · **Revisit**: on MRD-Q5.

### ADR MRD-A7: The capability stays in the product's repository; the runner is a package directory inside it
**Status**: Proposed · **Context**: an integrator wants one command and one request, and the only local entry is a script inside the product's source tree. One product owns the reader, hosts the three reads and uses their answers in its playbook. No second consumer is confirmed (MRD-Q7). · **Decision**: descriptors, reader, answer and service stay in the product's repository. One package directory there owns an executable, a version, a quickstart and a demonstration pack, and is built from the same reader source. It exports an executable and no library entry. · **Alternatives**: a dedicated repository now (rejected: release coordination before a second product or a second maintainer exists); publishing the product's own package (rejected: it is private and carries unrelated dependencies); shipping the reader's source unbuilt (rejected: the runtime refuses it from an installed package, MRD-B11); a second reader written for the package (rejected: duplicate owner and drift); a library export (rejected: ADR MRD-A5 defers sharing until a second consumer). · **Rationale**: a package changes how the reader is reached, not who owns it. · **Reuse compatibility**: follows the product's existing local adapter and its bundle build with a build receipt. · **TCO**: $0 to build; one more version to maintain; registry terms unknown (MRD-Q9). · **Consequences**: the package and the product carry separate versions, so every package build records the reader revision it came from. · **Revisit**: when another product depends on the reader and coordinating releases through this product causes a recorded problem, or when a separate team takes responsibility for the capability.

## MVP

**Projects** · PRD `Must` features MRD-F1 to MRD-F4 · TAD components MRD-C1, MRD-C3, MRD-C4 and a synthetic part of MRD-C6 · ADR MRD-A1 to MRD-A4 at `MSME-REFERENCE-DATA-001@0.2.0`.

| Feature | VCC | Evidence Reference | Local rung | Delivered rung |
|---|---|---|---|---|
| MRD-F1 | MRD-V1 | [MRD-V1 local check](evidence/reference-reads.md#verification) | dev-proven | undocumented |
| MRD-F2 | MRD-V2 | [MRD-V2 local check](evidence/reference-reads.md#verification) | dev-proven | undocumented |
| MRD-F3 | MRD-V3 | [MRD-V3 local check](evidence/reference-reads.md#verification) | dev-proven | undocumented |
| MRD-F4 | MRD-V4 | [MRD-V4 local check](evidence/reference-reads.md#verification) | dev-proven | undocumented |
| MRD-F5 to MRD-F7 | MRD-V5 to MRD-V7 | [Fixture, service and playbook checks](evidence/reference-reads.md#verification) | dev-proven | undocumented |
| MRD-F9 and MRD-F10 | MRD-V8 and MRD-V9 | [Packed executable checks](evidence/reference-reads.md#packed-executable-verification) | dev-proven | undocumented |

**Demo Skeleton** — budget 600 seconds. "Read one record" is the product's own domain action. No device, channel or provider is assumed.

| Beat | Bound | Content |
|---|---|---|
| Hook | 60 s | "Where did that figure come from, and as of when?" |
| Probe | 120 s | Open one synthetic descriptor; show its licence, its age limit and one field with its unit |
| Reveal = MRD-V3 | 120 s | Run the unknown-states check; each reason shows UNKNOWN with zero rows |
| Read one record | 240 s | Find one record in a synthetic source; read its source, as-of date and digest; move the clock past the age limit and watch the same query return UNKNOWN |
| Close | 60 s | Read the second jurisdiction's fixture with the same code and name the open question MRD-Q6 |

### Roadmap
**Owner and join** · Commerce product function · `MSME-REFERENCE-DATA-001@0.2.0`. The product-owned roadmap is in `AGENTIC-COMMERCE-PLAYBOOK-001@0.1.3`, row "6a Reference reads"; the phases below detail that row. Time figures are unmeasured estimates. Spend and model tokens are capped at zero in every phase.

| Phase / outcome | Pain evidence / rank | Reuse / new delta / owner | Prerequisite / exit VCC | Bounds / wait condition | Stop, recovery / next check |
|---|---|---|---|---|---|
| 0 to 5 Synthetic reads, service listing and playbook fixture | MRD-P1 to MRD-P6 `unvalidated` / completed 2026-11-30 | As planned at revision 0.1.0 of this artifact / Commerce product function | Done / MRD-V1 to MRD-V7 pass locally; ten of twelve questions fit | Closed | Reopen only on a failing check |
| 6 Licence desk review | MRD-H3 / next, and before any retrieval | Published terms only / one table of candidate sources | MRD-Q5, MRD-Q6; operator instruction / at least 4 of 6 domains admissible | 90 active minutes; reading only / waits on the operator | Stop if fewer; narrow the domains |
| 7 First real snapshot | MRD-H1 passed / after 6 | MRD-C2, MRD-C7 / one retrieval step | MRD-G3, MRD-G4, MRD-Q2, MRD-Q4 / stated with MRD-F8 | Unknown / waits on owners | Delete the snapshot and pin |
| 9 Package runner | MRD-P7 `unvalidated` / independent of 6 and 7; synthetic only | Existing local adapter and bundle build / one package directory and one demonstration pack / Commerce product function | Phases 0 to 5 / MRD-V8, MRD-V9 | 90 active minutes; packed bytes only; publication waits on MRD-G5 | Stop if digests differ; remove the directory |
| 8 Shared pieces | Second consumer / last | Resolver owner, skills-catalog owner | MRD-Q7 / each owner's check | Unknown / waits on owners | Retain local |

**Deferred ideas.** A dedicated repository, under the triggers in ADR MRD-A7; scheduled retrieval; a visual source browser; signed snapshots; a hosted reference service; last-known values after expiry. Reason: no evidenced need. Owner: Commerce product function. Revisit when an owner asks.

### Planning record

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `MSME-REFERENCE-DATA-001@0.1.0` | C: it is unknown whether three reads express an owner's questions · I: no code before the query shape fits · D: write twelve questions and translate each by hand | R: Commerce product function · A: owner writes and translates the questions · O: at least 9 of 12 fit · check: question-fit, by inspection | 2026-11-30 |
| `MSME-REFERENCE-DATA-001@0.1.0` | C: no descriptor, reader or answer exists · I: every answer is sourced, dated, offline and honest about unknowns · D: add three pure modules and two synthetic sources | R: Commerce product function · A: owner adds pure modules · O: MRD-V1 to MRD-V4 hold · check: source-contract | 2026-11-30 |
| `MSME-REFERENCE-DATA-001@0.2.0` | C: no real source is admitted, the only local entry needs a checkout, and one product consumes the reader · I: one reader behind every entry point; no library export; no repository split · D: review one official source's terms first; add a package directory built from the reader source | R: Commerce product function · A: owner names the jurisdiction, reviews one source, then builds and packs the runner · O: MRD-G3 recorded; MRD-V8 and MRD-V9 hold · check: clean-machine | 2026-11-30 |

## GTM

All hypotheses are unvalidated. The only evidenced user is the product's own operator. No buyer, payment or demand is claimed.

| ID | Hypothesis | Cheapest test | Threshold | Window | Stop / revisit |
|---|---|---|---|---|---|
| MRD-H1 | An owner acts on a dated, sourced figure in preference to a fluent undated one, and accepts "unknown" | Show one owner three fixture answers in both forms | Sourced form chosen for at least 2 of 3, and "as of" explained correctly | Before Phase 7 | No preference: stop before Phase 7 |
| MRD-H2 | Three reads and three operators express what owners ask | Twelve written questions translated by hand | At least 9 of 12 | Phase 1 | Fewer: change the query shape |
| MRD-H3 | Admissible sources exist for most domains in one jurisdiction | Desk review of published reuse terms; no retrieval | At least 4 of 6 domains | Phase 6 | Fewer: narrow the domains |
| MRD-H4 | A second product needs reference figures | Name one consumer with a compatible need | One named consumer | Not scheduled | None: the contract stays local |
| MRD-H5 | A business would pay for a maintained reference pack | Interview; no charge | An explicit signal | After MRD-H1 | No signal: monetization stays deferred |
| MRD-H6 | An integrator reaches a first dated answer from the documented command without help | Give the command to one person who has not seen the repository and watch | A dated answer on the first attempt | After Phase 9 | Failure: fix the quickstart before any publication |

**Monetization.** `mechanism-proven`: not applicable, since no payment mechanism exists. `demand-validated`: unvalidated. Monetization is deferred. Recognized revenue and collected cash are $0 and unclaimed.

**Economics.** Unit economics and TCO are unknown and labelled unknown. Serving cost is 0 model tokens and $0 by design. Snapshot storage, licence review and refresh labour are unmeasured. Build cost is engineering time, bounded per slice and unmeasured.

**Venture Snapshot.**

| As of · stage | Customer / payer · offer / channel | Last outcome · evidence | Delivery owner · next business outcome | Riskiest H-id · threshold / window | Cash / time bound · source | Next decision · trigger |
|---|---|---|---|---|---|---|
| 2026-11-30 · discover | Small-business owner, payer unknown · dated reference answers / package registry, unproven | Synthetic reads integrated on the protected branch; ten of twelve queries fit · [evidence](evidence/reference-reads.md) | Commerce product function · one official source admitted with a recorded licence review | MRD-H3 · at least 1 source admitted and candidates in 4 of 6 domains, Phase 6 | $0 and 90 active minutes of reading | MRD-Q6 now: the desk review needs one jurisdiction. MRD-Q9 before any publication. |

## Coverage record

**Join** · `MSME-REFERENCE-DATA-001@0.2.0` · **As of** · 2026-11-30 · **Owner** · Commerce product function · **0**: synthetic reads pass MRD-V1 to MRD-V7 locally; no real source, no package, no delivery · **1**: one licence-reviewed source admitted; MRD-V8 and MRD-V9 hold

| Domain ID | Decision | Source section@revision | Evidence / gap | Owner | Next check / trigger |
|---|---|---|---|---|---|
| C01 Purpose, customer, pain | covered | PRD@0.2.0 | Pains `unvalidated`; one evidenced user | Product | MRD-H1 |
| C02 Market and timing | deferred | GTM@0.2.0 | No sizing | GTM | MRD-H4 |
| C03 Offer and alternatives | covered | ADR MRD-A1, MRD-A2@0.2.0 | Alternatives recorded | Product, ADR | Phase 1 |
| C04 Product and experience | covered | Stories, metrics, MRD-D1@0.2.0 | Clean-machine time to first answer unmeasured | Product | Phase 9 |
| C05 Architecture and data | covered | TAD@0.2.0 | Contract, components, flows | TAD | Phase 2 |
| C06 Quality, security, AI | covered | Failure table, invariants@0.2.0 | No model call; MRD-N1 to MRD-N8 | TAD | MRD-V3 |
| C07 Decisions and tradeoffs | covered | ADR MRD-A1 to MRD-A7@0.2.0 | All Proposed | ADR | Owner review |
| C08 Smallest validated slice | covered | MVP@0.2.0 | [Synthetic acceptance evidence](evidence/reference-reads.md#verification) | MVP | MRD-V1 to MRD-V4 |
| C09 Acquisition–retention | deferred | GTM@0.2.0 | A package registry is a candidate channel, unproven | GTM | MRD-H6 |
| C10 Business operations | deferred | — | Refresh and review process undefined before Phase 6 | TAD, GTM | Phase 6 |
| C11 Organization and obligations | covered | ADR MRD-A5, MRD-A6, role bindings@0.2.0 | One owner per concern; publisher terms govern reuse; no review recorded yet | TAD, ADR | MRD-G3 |
| C12 Financial viability | deferred | Economics@0.2.0 | Unknown; $0 scope | GTM | MRD-H5 |
| C13 Capital and milestones | not-applicable | — | $0; no funding sought; reviewer: Commerce product function | GTM | If funding is sought |
| C14 ADLC execution | covered | Gates, handoff@0.2.0 | Synthetic lane integrated; publisher, registry and delivery boundaries closed | ADLC | MRD-G3, MRD-G5 |
| C15 Audience projections | deferred | — | No deck or model needed for an owner decision | Venture | Audience handoff |
| C16 Learning and next increment | covered | Decision record, roadmap@0.2.0 | Ranked outcomes with stop conditions | MVP, GTM | Each phase exit |

**Coverage**: 16/16 dispositioned; 10/15 covered; 5 deferred; 1 not applicable.

## Role bindings — reference implementation

Revisions are each repository's protected `main` on 2026-11-30. The file name of this artifact carries a protocol name by operator instruction; the protocol binding is stated only in this section.

| Role | Repository | Revision | What this capability consumes | What it must not do |
|---|---|---|---|---|
| Commerce product | `agentic-commerce-os` | `9d8f5fc` | The small-business service, its limits, the digest utility, the local stdio adapter, the bundle build and the test runner | Start a second server; name a jurisdiction in code; export the reader as a library |
| Resolver, reference-index and connector owner | `agentic-gateway` | `dffaebf`; Commerce consumes pin `cdb0009` | `openReferenceIndex` for MRD-C2; `{manifest, bindings}` if a reference read is ever resolved as a capability | Be called from the reader; receive a connector before a second consumer exists |
| Lifecycle, invocation-dictionary and skills-catalog owner | `agentic-os` | `99f7fe3`; Commerce pins `ca562fc` | Lanes and checks; any `/`, `#`, `@` token for the three reads; portable skill packaging for MRD-C8 | Gain a register row before a consumer exists |
| Planning-guideline owner | `huijoohwee.github.io` | `45b9384` | Guidelines 3.5.1 and the diagram companion | — |
| Possible second consumer | `agentic-trading-platform` | `438b623` | Nothing; MRD-Q7 is open and no need was verified | Have its source imported |

**Protocol and service binding.** The existing SME business-pack service lists `reference.sources.list`, `reference.source.describe` and `reference.records.find` over API, MCP and local stdio. Each is a read-only, closed-world tool. [Fixture demonstration and wire contract](evidence/reference-reads.md#reading-a-fixture) **Package binding.** The package lives in `packages/agentic-msme-mcp/`, with its own `package.json`, version, `bin` entry and README. The root package stays private and declares no workspace. The [quickstart](../packages/agentic-msme-mcp/README.md) runs the tarball with `npx` and queries the explicitly enabled loopback demonstration with one `curl` POST to the existing `/api` route. The deployed service passes no reference host, so its catalog is empty until a source is admitted there.

| Component | Proposed path | Reused owner |
|---|---|---|
| MRD-C1 | `src/domain/reference-source.ts` | Exact-key pattern of `src/domain/playbook-pack.ts` |
| MRD-C2 | `agentic-gateway/references`, or a product-local index of the same shape | `references.mjs`: `list()` reads no body; `select(key, readBody)` verifies SHA-256 |
| MRD-C3 | `src/domain/reference-reader.ts` | Sits beside the existing pure policies in `src/domain/` |
| MRD-C4 | `src/domain/reference-answer.ts` | `src/shared/digest.ts` |
| MRD-C5 | `src/local-first/sme-reference-tools.ts` | Extends the existing pack tool list for both Worker and stdio. |
| MRD-C6 | `test/fixtures/reference/[code]-[tag].json` | Two user-assigned jurisdiction codes, `XA` and `XB`; synthetic rows only |
| MRD-C7 | Undecided; product-local script first | `agentic-gateway/connectors/` only under ADR MRD-A5 |
| MRD-C9 | `packages/agentic-msme-mcp/` | `scripts/sme-business-pack-local.mjs` for the adapter and pack loading; `scripts/local-host/build.ts` for the bundle and its build receipt |

**Check bindings**

| Check id | Command | Joins |
|---|---|---|
| `source-contract`, `answer-envelope`, `unknown-states`, `offline-read`, `jurisdiction-fixtures` | `npm run test:domain`, new files `test/domain/reference-*.test.ts` | `check:implementation` |
| `service-listing` | `test/shared/sme-business-pack.test.ts`, extended | `npm run test:unit` |
| `playbook-join` | `node --test test/domain/playbook-*.test.ts`, one new case and one fixture pack | `npm run test:domain` |
| `clean-machine`, `adapter-parity` | `npm run test:domain` packs the executable, runs it from an empty directory and compares it with the stdio and HTTP adapters | `check:implementation` |
| File and bundle limits | `npm run check:authored-limits`, `npm run check:bundle-size` | Existing |

## Baseline observations — reference implementation

All observations were read-only, made on 2026-11-30 against `agentic-commerce-os` protected `main` at `772f190` and `agentic-gateway` at `c30bef1`, surface: authoring. They are baseline measurements, not Evidence References for any VCC. Statuses come from a targeted read of the named files, not a full audit. The table records the state before implementation: 0 present, 9 partial and 7 absent of 16. MRD-B10 to MRD-B12 were observed at `9d8f5fc`.

| Contract item | Status | Observation |
|---|---|---|
| MRD-N1 Read-only | Partial | The four tools of the small-business service all carry `readOnlyHint: true`. No reference operation exists. |
| MRD-N2 No network in the answer path | Partial | The service descriptor reports `scope: compute-only` and `persistence: none`. The resolver refuses a binding unless `costUsd` is 0 and `offline` is true, and a manifest unless `locality` is `device`. No reader exists. |
| MRD-N3 Provenance in every answer | Partial | Pack summaries carry `version`, `as_of` and `review_status`. No source or licence field exists. |
| MRD-N4 Unknown instead of stale | Partial | Precedent only: the public catalog artifact has a 24-hour ceiling and "expiry returns unavailable, never stale-as-current" (`PRD-TAD-ADR-COMMERCE-A2MCP-001@0.5.6`); blank plan inputs are unknown. |
| MRD-N5 No interpretation | Partial | Precedent only: the general plan contract states that it makes no location, sector, benchmark or market-data claim, and money is never converted. |
| MRD-N6 Jurisdiction as data | Partial | Pack ids and currency codes are data. `public/local-first/workspace-tour.js` promises a choice between two named country packs and `scripts/sme-business-pack-local.mjs` names one country in a tool description, while the registry holds two packs and neither is a country pack. |
| MRD-N7 No personal data | Partial | Precedent only: worksheet text refuses URLs, e-mail addresses and telephone numbers. No source admission rule exists. |
| MRD-N8 Zero tokens, zero spend, no credential | Partial | The service reports `inferenceTokens: 0` and refuses requests carrying `authorization` or `cookie` headers. |
| Snapshot index and verified read | Partial | `openReferenceIndex` verifies host-supplied bytes against a pinned digest. Its id pattern admits five kinds and none is a dataset. Commerce already imports it in `scripts/project-guideline-sources.mjs`. |
| Descriptor and loader | Absent | None. |
| Reader | Absent | None. |
| Answer envelope | Absent | None. `src/shared/digest.ts` provides the canonical digest. |
| Three operations | Absent | 0 of 22 capability rows and 0 of 4 service tools. |
| Reference pack fixtures | Absent | None. |
| Retrieval step | Absent | The 27 files under `agentic-gateway/connectors/` serve three provider families; none reads published reference data. |
| Instruction package | Absent | None. |

| ID | Named check | Recorded result | Date |
|---|---|---|---|
| MRD-B1 | `git rev-parse HEAD origin/main` in Commerce after `git fetch origin main` | Local `fbbb2b3`, protected `772f190`; the canonical checkout is one revision behind | 2026-11-30 |
| MRD-B2 | Import of `sme-business-pack-core.js` | 2 packs, both `provisional`; 4 tools; all four annotations read-only and closed-world | 2026-11-30 |
| MRD-B3 | Read of `src/local-first/sme-business-pack.ts` | Limits: 32,768 request bytes, 65,536 response bytes, 2,000 ms | 2026-11-30 |
| MRD-B4 | Read of `src/domain/playbook-pack.ts` at `772f190` | A `prior-read` rule takes any read name and a duration; a parameter source is any non-empty string. No loader change is needed for MRD-F7. | 2026-11-30 |
| MRD-B5 | Search of `catalog/fleet-ownership.json` at `912a254` | 27 responsibility rows; none for published reference data | 2026-11-30 |
| MRD-B6 | `npm run doctor` in Commerce | Exit 0 earlier on 2026-11-30, before the fetch in MRD-B1 | 2026-11-30 |
| MRD-B7 | `npm run check`, `npm run test` | Not run. | — |
| MRD-B8 | `wc -l -c` on this file | Under 600 lines and under 128,000 bytes. Diagrams MRD-D1 to MRD-D4 were not rendered; no diagram tool is installed. | 2026-11-30 |
| MRD-B9 | Review of any real publisher's dataset or reuse terms | Not done. No real source, jurisdiction or licence was examined. | — |
| MRD-B10 | Read of the root `package.json`, `src/local-first/worker.ts` and the three sibling pins | The root package is private with no `workspaces`, `bin` or `packages/` directory, and requires Node 22.22.0 or later. The Worker calls the service handler without a reference host. Sibling owners are pinned by commit archive, not by a registry version. | 2026-11-30 |
| MRD-B11 | Import of a `.ts` module from `node_modules` in a throwaway directory, Node 22.22.3 | Refused with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`. The reader's three modules are `.ts`, so a package must ship built JavaScript. | 2026-11-30 |
| MRD-B12 | `npm view agentic-msme-mcp` | Not found in the public registry. Nothing was reserved or published. | 2026-11-30 |

**Risk register.**

| Risk | Likelihood | Impact | Mitigation | Owner |
|---|---|---|---|---|
| A stale figure is acted on | medium | a wrong decision | Age limit per source; UNKNOWN past it; as-of date in every answer | TAD |
| An answer is read as advice | medium | misuse | Fixed label; MRD-N5; no conversion, ranking or summary | Product |
| "Not in snapshot" is read as "does not exist" | medium | a wrong decision | The reason states it is not evidence of absence | Product |
| A publisher's terms forbid or later withdraw reuse | unknown | rights exposure | ADR MRD-A6; dated review; delete the snapshot and pin | Product |
| Personal data enters through a register source | medium | privacy exposure | MRD-N7 relies on the reviewer's declaration; fields are excluded when the snapshot is made | Product |
| Dataset text carries instructions aimed at the caller's model | medium | an assistant is misdirected | Bounded labelled data under CPB-N3; nothing in the host follows content | TAD |
| A real source is too large for a pure reader | medium | the source cannot be admitted | Bounded extract defined in the descriptor; MRD-Q4; no query engine is added | TAD |
| Operations multiply per dataset | medium | the tool list becomes the catalog | Three operations fixed by ADR MRD-A2 | TAD |
| A second server appears | low | parallel controller | ADR MRD-A2; MRD-Q1 names one existing host | TAD |
| The package runner and the service give different answers | medium | two truths for one query | One reader source; `adapter-parity`; each build records its reader revision | TAD |
| A demonstration answer is taken for real data, or a package name or version carries bytes nobody checked | medium | misuse; supply-chain exposure | MRD-N9; publish only packed bytes that passed `clean-machine`; MRD-G5 stays closed until MRD-Q9 | Product |
| This join goes stale when the playbook is revised | medium | broken reference | Refresh the join at the next revision | Product |

**Git handoff.** Native START admitted the 0.2.0 draft against `9d8f5fc`. The packed demonstration and parity checks are recorded locally. The joined playbook retains its 0.1.0 pin until its next revision. Registry publication, publisher retrieval and production delivery await their own gates. [Packed executable verification](evidence/reference-reads.md#packed-executable-verification)
