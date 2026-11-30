---
title: "Reference Implementation — Business Transfer Catalogue and Takeover Check"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "0.5.0"
revision: "0.5.0"
date: "2026-11-30"
updated_date: "2026-11-30"
lang: "en-US"
frontmatter_contract: "required"
owner: "Commerce product function"
continuity_id: "COMMERCE-CONTROL-PLANE-001"
prd_revision: "0.5.0"
tad_revision: "0.5.0"
adr_revision: "0.5.0"
mvp_revision: "0.5.0"
gtm_revision: "0.5.0"
local_rung: "dev-proven"
delivered_rung: "undocumented"
lifecycle_status: "proposed"
demand_status: "unvalidated"
lane: "business-transfer-catalogue"
universal_scope: false
supersedes_revision: "0.4.3"
parent: "docs/prd-tad-adr-mvp-gtm-edge-commerce-agent.md"
parent_version: "0.23.0"
companion: "docs/prd-tad-adr-mvp-gtm-commerce-workspaces.md"
companion_revision: "0.26.0"
guideline_revision: "3.5.1"
guideline_source_revision: "45b9384c3b3f8994d0ad4325efc1b9b39ab37c38"
guideline_sha256: "2bfe506681780ffe609eec676e61fe7ee5e5080edd3f26802c50217ee248bb88"
template_revision: "1.6.0"
template_sha256: "28deb7b70b9b5cac5c6555b8208752e87106435bec5a53d7c146d119e67639ae"
worktree_id: "device-0232231d4a19--business-transfer-catalogue"
agent_id: "codex"
source_revision: "8b004e05a316dd29f427ca943f8a527470ffd7b8"
source_docs:
  - "agentic-commerce-os@8b004e05a316dd29f427ca943f8a527470ffd7b8:docs/prd-tad-adr-mvp-gtm-agentic-commerce-os.md"
  - "agentic-commerce-os@8b004e05a316dd29f427ca943f8a527470ffd7b8:public/local-first/drafts.js"
  - "agentic-commerce-os@8b004e05a316dd29f427ca943f8a527470ffd7b8:public/local-first/sme-pack-business-plan.js"
  - "agentic-commerce-os@8b004e05a316dd29f427ca943f8a527470ffd7b8:src/domain/reference-reader.ts"
  - "agentic-commerce-os@8b004e05a316dd29f427ca943f8a527470ffd7b8:src/local-first/sme-reference-tools.ts"
  - "agentic-commerce-os@8b004e05a316dd29f427ca943f8a527470ffd7b8:src/local-first/worker.ts"
  - "listing-db-admin@0.10.0"
  - "MSME-REFERENCE-DATA-001@0.2.1"
load_policy: "on-demand"
runtime_readiness_policy: "fail-closed"
agenticOsCanvasRenderMode: "2d"
agenticOsCanvas2dRenderer: "flowchart"
---
# Reference implementation — business transfer catalogue and takeover check

**Join:** `COMMERCE-CONTROL-PLANE-001@0.5.0`. A buyer browses a dated, moderated catalogue of real businesses for sale in Singapore and checks any one of them privately. A seller lists one from the private listing editor the workspace already has. This revision specifies the shared catalogue that sits between those two existing halves.

**Succession.** Protected revision `0.4.3` at source `8b004e05a316dd29f427ca943f8a527470ffd7b8` stays the record for COM-01–08, DEC-01–06, ADR-01, ADR-02 and their release evidence. This revision keeps them by reference and adds MKT-01–09 and ADR-03–05. The split has one reason: the 600-line file cap. Nothing in `0.4.3` is withdrawn, and pins to `@0.4.3` keep resolving at that source revision. The implementation candidate proposes this revision at the existing locator. The [handoff](#adlc-seam-and-handoff) records the source and delivery decisions.

**Baseline at the source revision above.** The workspace holds a private listing editor and a private takeover check. It has no shared catalogue, no publication step and no enquiry path. Seller supply, buyer demand and willingness to pay are unvalidated. **1.** One real, consented listing is published in a dated catalogue; one buyer browses it, carries it into the takeover check and prepares an enquiry in five minutes or less. The observation window is 30 days from the first authorized contact. The paid checkout and the agent rule packs stay with their own owners and are not consumed here.
## Reference implementation — grounding

The grounding table describes the protected baseline at the source revision in frontmatter. Inspection covered the named symbols only. A confirmed gap is planned work, never existing capability.

| ID / claim | Inspected source and contract | Disposition and limit |
|---|---|---|
| G1 private listing facts | `public/local-first/drafts.js`: `LISTING_FIELDS` (14 optional facts: category, country, region, currency, asking price, monthly revenue, monthly profit or loss, monthly rent, established year, lease end, premises area, staff count, source link, facts-as-of), `validListing`, `listingFieldIssues`, `assertUniqueListingSources`, `LIMITS.count` 100; status `draft` or `archived`. Tests `test/local-first/listing-entry.test.mjs`, `listing-entry-browser.mjs`. Plan owner `listing-db-admin@0.10.0` | Confirmed. Private to one browser: no publication, no shared store, no submission. Its ADR-003 reopens only on validated need for shared persistence |
| G2 takeover check | `public/local-first/sme-pack-business-plan.js`: `TAKEOVER_PACK`, id `sme.takeover-checker`, version 1.2.0, `review_status` provisional. `sme-business-pack-core.js` returns `cash_to_close`, `location_exposure`, `cash_shortfall`, `operating_difference_per_month` with `missing_inputs` and `formula_status` | Confirmed. User-entered amounts only; the pack states that no market value, default, score or recommendation is implied. Buyer-context fields `buyer_budget`, `target_handover_months`, `operator_experience` exist |
| G3 pinned read-only reader | `src/domain/reference-source.ts` (`reference.source/v1`: every field `personal: false`, access flags all false, licence review date, limits, snapshot digest pin), `src/domain/reference-reader.ts` `openReferenceReader` (`list`, `describe`, `find` with `equals`, `at-least`, `at-most`), `src/domain/reference-answer.ts` (`reference.answer/v1`, `answerDigest`). Test `test/domain/reference-reader.test.ts`. Plan owner `MSME-REFERENCE-DATA-001@0.2.1` | Confirmed. Refuses unpinned, unreviewed, expired, unverified and over-bound reads. `validValue` admits no absent value, so an unknown fact cannot be a row value today (difference CD-1) |
| G4 read transports | `src/local-first/sme-reference-tools.ts`: `REFERENCE_TOOLS` — `reference.sources.list`, `reference.source.describe`, `reference.records.find`, all read-only; `SME_PACK_LIMITS` 32,768 B request, 65,536 B response, 2,000 ms. `src/local-first/sme-business-pack.ts` serves `/api` and `/mcp` by POST and `/service.json` by GET, refusing credentials, cookies and foreign origins. `scripts/reference-stdio.mjs` | Confirmed. `src/local-first/worker.ts` opens a pack only for the synthetic local demonstration, so a released build admits zero sources. Source inspection only; live behaviour was not observed in this task |
| G5 shared shell, no accounts | `public/local-first/workspace.js` (599 lines), `workspace-navigation.js`; `src/local-first/worker.ts` returns 501 `checkout_deferred` for non-read requests outside checkout, fulfilment and the stateless service routes | Confirmed. No shared catalogue view, no account and no listing-write route. The shell file cannot grow |
| G6 deploy boundaries | `docs/deploy-boundary-register.json`: `sandbox-to-mirror` (pending protected integration), `mirror-to-delivery` (closed) | Confirmed. No boundary for publishing third-party listing facts exists |
| G7 market example | An operator-supplied example of a public business-for-sale catalogue was reviewed earlier as conceptual input | Inspiration only. By operator instruction it is not named or linked. No text, layout, data, pricing, asset or code is reproduced, imported or depended on. It proves no native capability and no demand |
## PRD
### Problem, people and evidence status

A person weighing the purchase of a small operating business assembles asking terms, rent, lease exposure and declared trading figures from scattered notices and conversations, then works out the cash needed with no consistent basis. The owner or intermediary selling has no low-effort way to state those facts once, keep identity private and reach qualified interest. The impact is unmeasured. The opportunity is that both halves already exist privately (G1, G2) and only the shared, dated catalogue between them is missing.

| Persona | Job to be done | Evidence |
|---|---|---|
| Buyer: owner-operator candidate | Shortlist businesses on comparable facts; know cash to close and lease exposure before making contact | Hypothesis. The check exists (G2); no buyer study |
| Seller: owner | State sale facts once, keep trading name and contact private, receive qualified interest | Hypothesis. The private editor exists (G1); no seller study |
| Intermediary: broker or agent | List on a client's behalf with the client's authority | Hypothesis; an earlier plan names this cohort without observations |
| Operator: catalogue moderator | Review submissions against a written policy, publish, withdraw and introduce | Role defined here; capacity unmeasured |
| Agent client | Read the catalogue for a principal and cite date and source | Three read tools exist (G4); no agent trial |

| Pain / rank / status | Hook → break → fix → close | Reuse or build |
|---|---|---|
| P1 / 1 / `unvalidated`: a seller cannot state sale facts once without exposing identity | Owner decides to sell → free-text notices mix unknowns, omit rent and lease, and expose contact → structured facts from the existing editor, split into a public block and a private block, published after moderation → a dated public listing with a reference | Reuse T1 whole. Build the submission projection and the moderation procedure (T7) |
| P2 / 2 / `unvalidated`: a buyer cannot compare opportunities on the same facts | Buyer browses → fields differ, notices are stale, unknown reads as blank or zero → one catalogue, one field set, explicit unknowns, an as-of date, expired data refused → a shortlist | Reuse T3 and T4. Build the source (T2) and the view (T5) |
| P3 / 3 / `unvalidated`: a buyer cannot tell the cash needed before contact | Buyer opens one listing → sums by hand with hidden assumptions → declared facts carried into the existing check with dated evidence → cash to close and a missing-input list kept privately | Reuse T6 whole. Build one field mapping |
| P4 / 4 / `unvalidated`: first contact wastes time or exposes people | Buyer wants to enquire → the seller fields unqualified contact and the buyer broadcasts personal details → a buyer-prepared enquiry with declared budget, timing and experience, introduced by the operator with seller consent → an introduction or a decline | Reuse the buyer-context fields. Build the packet projection (T8) |

No pain is validated, so no rank rests on willingness to pay. The order follows dependency and risk: without supply (P1) nothing else can be tested, and P2 and P3 are nearest to built capability. Revisit on the first buyer or seller evidence.
### Journeys

Each line is one persona-goal journey. Stages run trigger, discover, engage, complete, return; each names the action, the touchpoint, the pain and the opportunity.

**Buyer — shortlist and check a business for sale.** Trigger: looks for a takeover, from a shared link or the workspace navigation; scattered notices become one catalogue. Discover: filters by category, area and asking ceiling in the catalogue view; stale entries become dated facts with explicit unknowns. Engage: opens one listing and runs the existing check; a manual sum becomes a dated prefill. Complete: prepares an enquiry packet on the device; personal details stay unsent until the buyer sends them. Return: reopens on a newer snapshot; sold or withdrawn rows are absent and the as-of date is current.

**Seller — list one business for sale.** Trigger: decides to sell, from an operator invitation; early disclosure to staff or a landlord becomes a public alias with no address or contact. Discover: reads the public and private labels in the editor; exposure is stated per field. Engage: enters facts in the existing editor; an unknown stays unknown. Complete: prepares a submission file; a rejection comes back with field reasons before anything is sent. Return: confirms, corrects or withdraws through the operator; a stale listing is reconfirmed or removed.
### Stories and verifiable criteria

These criteria apply to a single snapshot. The [local rehearsal](#local-rehearsal-and-moderation) exercises them with invented rows. A real seller or buyer observation needs separate evidence.

| ID / tier | Story | Given / when / then | Proposed check and constraint |
|---|---|---|---|
| MKT-01 Must | As a buyer I want to browse every published business so that I can shortlist | Given an admitted, in-date snapshot, when the catalogue view opens at 320–1280 CSS px, then every row is shown with category, area, asking amount or "Not provided" and as-of date, and the row count equals the reader's `matchedCount` | `transfer-catalogue-browser` in the local-first browser suite. Same shell; no account; the request carries no filter |
| MKT-02 Must | As a buyer I want to filter by category, area and asking ceiling so that I see only relevant rows | Given loaded rows, when a filter is applied, then the visible set equals the reader's answer for the equivalent conditions on the same snapshot | Same suite, compared with `reference.records.find`. Filtering runs on the device; an over-bound read asks the reader to narrow and never truncates silently |
| MKT-03 Must | As a buyer I want every figure labelled so that I do not mistake a declaration for a verified fact | Given a listing detail, when it renders, then each fact shows its basis and date, unknown shows "Not provided", and no ratio, valuation, score, ranking or recommendation appears | Same suite plus a text assertion. Basis uses the existing provenance vocabulary; MVP rows are `self_reported` only |
| MKT-04 Must | As a buyer I want to check one listing privately so that I know the cash needed | Given a listing detail, when the buyer starts the check, then the takeover worksheet holds the mapped facts, each with dated `self_reported` evidence and the snapshot digest, unknown inputs stay unknown, and no request leaves the device | Extend `test/shared/sme-business-pack.test.ts` and the SME browser suite. Existing evaluator only; DEC-02 protection still applies |
| MKT-05 Must | As a seller I want to prepare a submission from my saved listing so that I list once | Given a saved private listing, when a submission is prepared, then one file holds the public block, the attestation and a separately marked private block, an incomplete or invalid listing is refused with field reasons, and no request is sent | Extend `test/local-first/listing-entry.test.mjs` and its browser drill. The listing contract is unchanged |
| MKT-06 Must | As the operator I want only approved public facts published so that nothing private leaks | Given a submission and a policy version, when a decision is recorded, then only `publish` rows enter the next snapshot, the snapshot carries zero keys from the private block, and synthetic rows never share a snapshot with real rows | Snapshot build check plus `test/domain/reference-reader.test.ts`. Field schema is `personal: false` only |
| MKT-07 Must | As a buyer I want stale data refused so that I never act on an expired listing | Given a snapshot past its age bound or a withdrawn reference, when it is read, then the reader answers `UNKNOWN` with `snapshot-expired` or the row is absent, and the view states that the catalogue is out of date | Reader test with a fixed clock; browser suite. No cached row is presented as current |
| MKT-08 Must | As a buyer I want to prepare an enquiry without publishing my details so that first contact is safe | Given a listing and declared context, when an enquiry is prepared, then one local packet holds the reference, snapshot digest, declared budget, timing and experience and a message, the service transmits and stores nothing, and no seller contact appears in the catalogue or the packet | SME browser suite with network assertions. Prepare-only |
| MKT-09 Must | As an agent client I want the same answer on every entry point so that the way in never matters | Given one query and one snapshot, when it is read through the view, the single-request route, the protocol route and the local runner, then every answer carries the same `answerDigest` | Extend the existing parity cases. Read-only; zero inference tokens |

**Must:** MKT-01–09, the smallest dependency-closed slice. **Should:** an operator-sighted `document_reviewed` basis; offline browsing of the last verified snapshot; transfer reason, handover period and assignment status as optional listing facts, using the takeover check's existing vocabularies. **Could:** buyer-side and seller-side rule packs from `AGENTIC-COMMERCE-PLAYBOOK-001@0.1.3`; location context from the existing geo adapter. **Won't (this increment):** accounts and sign-in; a server-side enquiry inbox; fees, deposits, escrow or any payment; photos and attachments; valuation, benchmarks or price verdicts; importing or scraping third-party notices; in-product messaging; confidentiality agreements and document rooms; paid placement or ranking; a second jurisdiction; automatic publication.

**ROI.** `(impact × reach) / (build hours + monthly TCO + token cost)`. Build is estimated at three 90-minute slices; monthly TCO target and token cost are zero; impact and reach are unmeasured, so no score is computed and the tiers rest on the dependency order above. Compute it after E1.
### Success metrics and time-to-value

| Metric | Baseline | Target | Timeline |
|---|---|---|---|
| Published real listings with consent | 0 | ≥5 (proposed) | 30 days from first authorized contact |
| Buyer task completion: browse → detail → check → enquiry | Unmeasured | ≥3 of 5 observed buyers in ≤5 minutes (proposed) | First pilot window |
| Private keys in a public snapshot | Not applicable | 0 in every build | Every release |
| Readiness rung (local / delivered) | `spec-complete` / `undocumented` | `dev-proven` / `runtime-ready` | After M2 / after M5 |
| Time-to-value, buyer | Estimated 4 steps and 3 minutes: open, browse, open a listing, read cash to close | ≤4 steps and ≤5 minutes | Validate on a clean browser before baseline |
| Time-to-value, seller | Estimated 6 steps and 10 minutes to a sent submission | ≤6 steps and ≤15 minutes; publication ≤2 working days after a complete submission | Same window; publication time is an operating target |
| Token cost and monthly TCO | 0 tokens, no model in the path; TCO unknown | 0 tokens; $0 inside the included allocation, by receipt | Before any provider effect |
| ROI score | Not computed: impact and reach are unmeasured | Computed from E1 | After E1 |
### Hypotheses for the learning owner

The first-dollar record owns the Hypothesis Register. These rows are proposals: register them before any observation, and do not move a threshold after data is seen.

| H-id / type | Falsifiable statement | Drives | Rank and reason |
|---|---|---|---|
| H1 obligation | A qualified review finds no blocking condition to publishing consented, seller-declared, non-personal facts and to introducing parties | P1, R1 | 1: gates every contact with real people; costs no build |
| H2 problem (supply) | At least 5 of 15 contacted Singapore owners or intermediaries send a complete, consented submission within 14 days | P1, S1 | 2: highest impact and uncertainty; the delivered editor is enough to test it |
| H3 value (buyer) | At least 3 of 5 observed buyers finish the task in ≤5 minutes and name a question the check changed | P2, P3 | 3: needs a catalogue to observe |
| H4 feasibility | The reader serves 100 rows with unknowns inside 65,536 B after the owner extension in CD-1 | T2, T3 | Parallel: local, no external contact |
| H5 payer and price | At least 2 submitting sellers accept one priced assisted-preparation offer and at least 1 pays | S1 | 4: needs H2 |
| H6 growth | At least 30% of listings draw one qualified enquiry within 30 days | P4, S2 | 5: needs published supply |
### Market, obligations and open questions

**Market (C02).** Segment: small operating businesses in Singapore offered for sale or assignment, and the individuals weighing a takeover. Top-down size = businesses offered for transfer in a year × the share reachable × observed price per listing. Bottom-up size = reachable qualified sellers × observed submission rate × collected price, capped by operator review capacity. Every input is unknown; no population, TAM, SAM, SOM or growth figure is claimed, and the two methods are not yet reconciled.

**Obligations (C11).** Unreviewed and blocking for real contact: personal-data duties for seller contact and buyer enquiries, including consent, purpose, retention, access and marketing-message rules; whether mediating introductions or lease assignments is a regulated activity; liability for unverified financial declarations; catalogue terms of use; the operator's contracting entity. Review owner: the operator with qualified counsel. This document gives no legal or financial advice.

| Open question | Owner | Blocks |
|---|---|---|
| OQ1 Does this draft replace `0.4.3` at the protected locator, or take a separate locator? | Product owner | Admission |
| OQ2 Which intake channel does the operator publish for submissions and enquiries? | Operator | E1, MKT-05, MKT-08 |
| OQ3 Will the reader's owner accept a first-party source and the optional-value extension (CD-1)? | Owner of `MSME-REFERENCE-DATA-001` | T2, T3 |
| OQ4 Which freshness parameters apply: snapshot age bound and reconfirmation window? | Operator | MKT-07 |
| OQ5 May free text beyond the title be published, and under which moderation rule? | Operator with counsel | Public block |
## TAD
### Overview and journey mapping

**From a private listing draft to a dated public answer and a private takeover check**: editor → submission file → moderation decision → pinned snapshot → reader → catalogue view or agent read → takeover worksheet → enquiry packet. TAD consumes PRD `0.5.0`. One document and one shell stay mounted (ADR-01).

| Journey stage | Workflow | Data flow | Orchestration / harness | Topology nodes | Component |
|---|---|---|---|---|---|
| Buyer Discover | N/A: single-actor read | Pinned snapshot → dated answer → view | N/A: no model in the path | Catalogue view, request router, catalogue reader, pinned catalogue pack | T2–T5 |
| Buyer Engage | N/A: single-actor local task | Dated answer → takeover worksheet | N/A: no model | Catalogue view, takeover evaluator | T6 |
| Buyer Complete | Publication and introduction (D2) | Worksheet → enquiry packet | N/A: no model | Catalogue view, intake channel | T8 |
| Seller Engage and Complete | Publication and introduction (D2) | Draft → submission file | N/A: no model | Listing editor and draft store, intake channel | T1 |
| Operator review | Publication and introduction (D2) | Submission → decision → snapshot | N/A: no model | Moderation records, pinned catalogue pack | T7 |

All five flow types are classified for MKT-01–09. Journey, workflow, data flow and topology apply and are drawn as D1, D2, D3 and D5. Orchestration and harness flow is not applicable: the slice calls no model, so no D4 is drawn. D6 covers lanes and boundaries.
### Division of work and reuse record

One owner per capability. Decisions use `reuse`, `extend-owner`, `retain-local` or `defer`. Inventory join: T1–T9 are the only component IDs; no parallel ownership register exists.

| ID / capability / criteria | Source export and current consumers | Decision and smallest delta | Boundary and deliberate difference | Acceptance and removal |
|---|---|---|---|---|
| T1 listing facts and submission / MKT-05 | `drafts.js` `LISTING_FIELDS`, `validListing`; consumers `app.js`, `workspace-graph.js`, `workspace.js` | `extend-owner`: one pure projection from a saved listing to a submission (public block, attestation, private block). No field added | Browser-safe, pure. The source link and country never enter the public block | Listing tests; nothing removed |
| T2 catalogue source and snapshot / MKT-06 | `reference.source/v1` descriptor and `reference.snapshot/v1` body (G3); one synthetic source today | `reuse` the contract; add one first-party source under jurisdiction `SG` and a deterministic snapshot build. Whether an existing script canonicalizes a snapshot is unverified: inspect before adding one | Data only; public rows only | Digest and key-set check per build |
| T3 catalogue reader / MKT-02, 07, 09 | `openReferenceReader`; consumer `sme-reference-tools.ts` | `extend-owner` (CD-1): optional values for unknown facts, owned by the reader's plan owner. Admit the pack in a released build with a configured review-age bound | Domain, runs at the edge and in the local runner | Reader tests; existing refusals unchanged |
| T4 read transports / MKT-09 | `REFERENCE_TOOLS`, `/api`, `/mcp`, `/service.json`, local runner | `reuse`: zero new tool identities | Transport only; no calculation | Parity cases |
| T5 catalogue view / MKT-01–03 | Shared table and row components already pinned by the workspace | New lazy module mounted by the existing navigation; justified by the 599-line shell file. No second table, router or store | View; reads through T4 | Browser suite; nothing removed |
| T6 takeover carry-over / MKT-04 | `invokeSmePackTool`, `applySmePatch`, `TAKEOVER_PACK` | `extend-owner`: one mapping from a public row to a typed input patch with dated evidence. Unit conversion between minor-unit facts and worksheet money is defined and tested at the owner | Domain; arithmetic stays in the existing evaluator | SME tests |
| T7 moderation and publication / MKT-06, 07 | Protected release path and `docs/deploy-boundary-register.json` | New written policy and one register entry; no new controller | Operator procedure; private records stay off the source host | Release receipts; rollback drill |
| T8 enquiry packet / MKT-08 | Buyer-context fields in `TAKEOVER_PACK`; worksheet serializer | `extend-owner`: one local export projection | Browser-safe; prepare-only; no network | SME browser suite |
| T9 freshness status / MKT-07 | Existing status and environment owner | `reuse`: show catalogue as-of and expired state | View | Browser suite |

**CD-1, contract difference.** The listing contract keeps unknown as an explicit absent value. The reader requires a value for every declared field. A catalogue that turned unknown into zero would break MKT-03. The smallest delta is an owner extension that lets a field be declared optional and keeps the row key-set strict; until it is accepted, the catalogue cannot publish a listing with an unknown fact. **Dependency order:** portable contracts → domain owners (T1, T3, T6) → transports (T4) → views (T5, T8). No sibling-checkout import. **Compatibility cases:** accepted and refused rows, key order, decimal and integer encoding, digests, bounds, expiry, duplicate keys, cancellation.
### Catalogue, submission and enquiry contracts

| Record | Contents | Never contains |
|---|---|---|
| Public row (proposed source `SG/business-transfer-listings`, key `ref`) | Opaque reference; seller-chosen public title up to 120 characters; category; broad area; currency; asking amount, monthly revenue, monthly profit or loss and monthly rent in whole minor units; established year; lease end; premises area; staff count; facts-as-of date; moderation date; basis code | Trading or legal name unless the seller chose it as the title; address; contact; registration identifier; source link; documents; private notes |
| Submission file (proposed `commerce.listing-submission/v1`) | Public block; attestation of authority to offer the business, consent to publish the public block, and the facts-as-of date; private block with contact and optional identifying details | It never enters the source host or a snapshot; the operator holds it privately |
| Moderation record (operator-private) | Reference, submission digest, policy version, decision (`publish`, `return`, `decline`, `withdraw`), reason code, date | Not published; the public row carries only the moderation date |
| Enquiry packet (proposed `commerce.transfer-enquiry/v1`) | Reference; snapshot digest and as-of date; declared budget, timing and experience from the existing buyer-context fields; a message up to 280 characters; the buyer's reply channel | Seller contact; worksheet figures unless the buyer adds them |

Limits reuse existing bounds: a snapshot and an answer each fit 65,536 B, so the MVP ceiling is 100 rows, matching the existing 100-record draft ceiling. Proposed reason codes: `incomplete-required-fact`, `personal-data-in-public-block`, `attestation-missing`, `unsupported-claim`, `duplicate-listing`, `stale-facts`, `seller-withdrew`, `out-of-jurisdiction`. Listing text is rendered as text and treated as data by any agent client, never as instructions.

**Value-moving flow: not applicable in this slice.** No fee, deposit, escrow or settlement occurs; the catalogue moves information and the parties transact elsewhere. Reviewer: Commerce product function. A priced stream reuses the first-dollar owner's flow under its own decision. **Policy evidence:** moderation inputs are versioned (policy version, submission digest); a decision carries a reason code; a missing attestation blocks publication. A passed moderation proves consent and completeness as declared. It proves neither the truth of a figure nor legal compliance.
### Workflow: publication and introduction

**Trigger:** a seller sends a submission, or a buyer sends an enquiry. **Actors:** seller, operator, protected release path, edge runtime, buyer.

**Happy path:** (1) the seller prepares and sends a submission; (2) the operator applies the policy and records `publish`; (3) the operator builds a snapshot candidate holding public rows only; (4) the release path integrates and deploys the exact revision on operator instruction; (5) a buyer reads the catalogue and receives a dated answer; (6) the buyer sends an enquiry packet; (7) the operator introduces the parties with the seller's consent.

**Alternate paths:** the operator records `return` with field reasons and the seller corrects and resends; the seller withdraws and the row is absent from the next snapshot; the seller declines an introduction and the buyer is told without any contact disclosed.

**Error paths:** a private key in a candidate fails the build and nothing is published; a snapshot past its age bound is refused and the view shows the out-of-date state; a wrong or disputed row is removed by rollback to the prior digest; a duplicate reference fails reader verification.

**Postconditions:** the served snapshot digest equals the released candidate; every public row maps to one `publish` decision; withdrawn references are absent; private blocks exist only with the operator.

**Diagram D2** · Class: User workflow · Notation: sequenceDiagram · Version: 1 — 0.5.0 draft
**Caption**: Workflow flow. A listing reaches buyers only through an operator decision and the protected release path, and an enquiry reaches a seller only through the operator and with the seller's consent.

```mermaid
sequenceDiagram
  participant S as Seller device
  participant O as Operator workspace
  participant R as Protected release path
  participant E as Edge runtime
  participant B as Buyer device
  S->>O: Submission file, sent by the seller
  O-->>S: Return or decline with reason codes
  O->>R: Snapshot candidate, public rows only
  R->>E: Exact revision, on operator instruction
  B->>E: Catalogue read
  E-->>B: Dated answer with digest
  B->>O: Enquiry packet, sent by the buyer
  O-->>S: Introduction, with seller consent
```
### Journey and data flow diagrams

**Diagram D1** · Class: Journey stage map · Notation: flowchart LR · Version: 1 — 0.5.0 draft
**Caption**: User journey flow. Buyer and seller each move through the five stages named in the PRD journeys, which are this diagram's inventory.

```mermaid
flowchart LR
  subgraph buyer_path["Buyer journey"]
    b_trigger["Trigger<br/>Actor · buyer"]
    b_discover["Discover<br/>Consumer · catalogue view"]
    b_engage["Engage<br/>Executor · takeover check"]
    b_complete["Complete<br/>Producer · enquiry packet"]
    b_return["Return<br/>Consumer · catalogue view"]
  end
  subgraph seller_path["Seller journey"]
    s_trigger["Trigger<br/>Actor · seller"]
    s_discover["Discover<br/>Consumer · submission guidance"]
    s_engage["Engage<br/>Producer · listing editor"]
    s_complete["Complete<br/>Producer · submission file"]
    s_return["Return<br/>Consumer · operator message"]
  end
  b_trigger -->|"read-only"| b_discover
  b_discover -->|"sync request"| b_engage
  b_engage -->|"batch · buyer export"| b_complete
  b_complete -->|"read-only · newer snapshot"| b_return
  s_trigger -->|"read-only"| s_discover
  s_discover -->|"sync request"| s_engage
  s_engage -->|"batch · seller export"| s_complete
  s_complete -->|"batch · reconfirm or withdraw"| s_return
```

**Diagram D3** · Class: Data flow · Notation: flowchart LR · Version: 1 — 0.5.0 draft
**Caption**: Data flow. Private facts leave a device only as a file its owner sends; only public rows are pinned and served; the same dated answer feeds the view, the agent read and the private check.

```mermaid
flowchart LR
  draft["Private listing draft<br/>Store · browser database"]
  submission["Submission file<br/>Producer · local file"]
  decision["Moderation decision<br/>Router · operator record"]
  snapshot["Pinned snapshot<br/>Store · static asset"]
  answer["Dated answer<br/>Producer · read service"]
  view["Catalogue view<br/>Consumer · lazy module"]
  agent_read["Agent read<br/>Consumer · protocol client"]
  worksheet["Takeover worksheet<br/>Store · tab memory"]
  packet["Enquiry packet<br/>Producer · local file"]
  draft -->|"batch · seller export"| submission
  submission -->|"batch · seller-sent file"| decision
  decision -->|"batch · publish rows only"| snapshot
  snapshot -->|"read-only · digest and age check"| answer
  answer -->|"sync request"| view
  answer -->|"read-only · same digest"| agent_read
  view -->|"sync request · dated evidence patch"| worksheet
  worksheet -->|"batch · buyer export"| packet
```

| Stage | Component | Input format | Output format | Persistence | Error handling |
|---|---|---|---|---|---|
| Private listing draft | T1 | Editor fields | Listing block, schema version 1 | Browser database on the device; owner-controlled | Field reasons; nothing saved when invalid |
| Submission file | T1 | Saved listing | `commerce.listing-submission/v1` | Local file | Refused when incomplete |
| Moderation decision | T7 | Submission file | Decision with reason code | Operator-private record; retention set by OQ2 and counsel | `return` or `decline` |
| Pinned snapshot | T2 | `publish` rows | `reference.snapshot/v1` plus digest pin | Static asset at the released revision | Build fails on a private key |
| Dated answer | T3, T4 | Query | `reference.answer/v1` | None; stateless | `UNKNOWN` with a reason |
| Catalogue view | T5 | Answer | Rendered rows | Tab memory | Out-of-date state |
| Agent read | T4 | Tool call | Same answer | None | Same refusal |
| Takeover worksheet | T6 | Public row | Typed input patch with evidence | Tab memory; explicit export only | Whole patch refused |
| Enquiry packet | T8 | Worksheet context | `commerce.transfer-enquiry/v1` | Local file | Refused when the reference is unknown |
### Topology and lanes

**Diagram D5** · Class: Runtime topology · Notation: flowchart TB · Version: 3 — 0.5.0 draft
**Caption**: Topology. Private facts stay on participant devices and in the operator's workspace; the edge holds public rows only. Version note: adds the catalogue view, the pinned pack, the released reader and the operator workspace to the `0.4.3` topology; nothing is removed.

```mermaid
flowchart TB
  subgraph device_zone["Participant device · local residency"]
    shell["Shell document<br/>Router · cached page"]
    browse["Catalogue view<br/>Consumer · lazy module"]
    editor["Listing editor and draft store<br/>Store · browser database · local"]
    checker["Takeover evaluator<br/>Executor · local function"]
  end
  subgraph edge_zone["Edge runtime · delivery lane · provider region"]
    router["Request router<br/>Gateway · edge function"]
    reader["Catalogue reader<br/>Router · read service"]
    pack["Pinned catalogue pack<br/>Store · static asset · public rows only"]
  end
  subgraph operator_zone["Operator workspace · private · operator-controlled residency"]
    intake["Intake channel<br/>Consumer · mailbox"]
    records["Moderation records<br/>Store · private file · operator-controlled"]
  end
  subgraph agent_zone["Agent client · external"]
    agent["Agent client<br/>Consumer · protocol client"]
  end
  shell -->|"sync request · lazy mount"| browse
  browse -->|"sync request · stateless read"| router
  agent -->|"sync request · read-only tools"| router
  router -->|"sync request · in-process"| reader
  reader -->|"read-only · digest and age check"| pack
  browse -->|"sync request · local patch"| checker
  editor -->|"batch · seller-sent file"| intake
  browse -->|"batch · buyer-sent packet"| intake
  intake -->|"batch · manual review"| records
  records -->|"batch · protected release"| pack
```

| Node | Role | Type | Lane | Connects to | Connection type | Data residency |
|---|---|---|---|---|---|---|
| Shell document | Router | Cached page | Delivery | Catalogue view | Sync, lazy mount | Device |
| Catalogue view | Consumer | Lazy module (T5) | Delivery | Request router; takeover evaluator; intake channel | Sync stateless read; sync local patch; batch buyer-sent packet | Device, tab memory |
| Listing editor and draft store | Store | Browser database (T1) | Delivery | Intake channel | Batch, seller-sent file | Device, local |
| Takeover evaluator | Executor | Local function (T6) | Delivery | None | None | Device, tab memory |
| Request router | Gateway | Edge function | Delivery | Catalogue reader | Sync, in-process | Provider region; stateless |
| Catalogue reader | Router | Read service (T3, T4) | Delivery | Pinned catalogue pack | Read-only, digest and age check | Provider region; stateless |
| Pinned catalogue pack | Store | Static asset (T2) | Delivery | None | None | Provider region; public rows only |
| Intake channel | Consumer | Mailbox | Authoring | Moderation records | Batch, manual review | Operator-controlled |
| Moderation records | Store | Private file (T7) | Authoring | Pinned catalogue pack | Batch, protected release | Operator-controlled; private |
| Agent client | Consumer | Protocol client | Delivery | Request router | Sync, read-only tools | External |

**Diagram D6** · Class: Lane & deploy boundary · Notation: flowchart LR · Version: 1 — 0.5.0 draft
**Caption**: Lane topology and deploy boundary. A catalogue candidate moves authoring → mirror → delivery through two closed gates, and each lane rolls back to its predecessor.

```mermaid
flowchart LR
  subgraph lane_authoring["Authoring lane · source host and operator device"]
    candidate["Catalogue candidate<br/>Producer · exact revision"]
  end
  subgraph lane_mirror["Mirror lane · non-public edge profile"]
    mirror["Mirror catalogue<br/>Consumer · reader check"]
  end
  subgraph lane_delivery["Delivery lane · public edge route"]
    live["Public catalogue<br/>Consumer · buyers and agents"]
  end
  gate_a["Boundary sandbox-to-mirror<br/>Gateway · closed"]
  gate_b["Boundary mirror-to-delivery and catalogue-publication<br/>Gateway · closed"]
  candidate -->|"batch · integration receipt"| gate_a
  gate_a -->|"batch · on operator instruction"| mirror
  mirror -->|"batch · mirror readback"| gate_b
  gate_b -->|"batch · on operator instruction"| live
  live -.->|"batch · rollback to prior digest"| mirror
  mirror -.->|"batch · rollback to prior revision"| candidate
```

Solid edges are runtime calls or promotions; dotted edges are rollback paths.

| Boundary | From lane | To lane | Evidence Reference | Operator instruction | Rollback statement | State |
|---|---|---|---|---|---|---|
| `sandbox-to-mirror` (existing) | Authoring | Mirror | None for this increment; required: protected integration receipt for the exact candidate | none | Revert to the prior protected revision; reader check on the mirror | `closed` |
| `mirror-to-delivery` (existing) | Mirror | Delivery | None for this increment; required: mirror readback of digest, row count and key set | none | Redeploy the prior revision; live digest equals the prior pin | `closed` |
| `catalogue-publication` (registered) | Mirror | Delivery | None; required: every row maps to a `publish` decision with attestation, and the H1 review is recorded | none | Remove the row or roll back to the prior digest; private records untouched | `closed` |

| Diagram | Class | Notation | Surface | Projects | Nodes | Edges | Clusters | Version |
|---|---|---|---|---|---|---|---|---|
| D1 | Journey stage map | flowchart LR | flowchart / fenced block | yes | 10 | 8 | 2 | 1 |
| D2 | User workflow | sequenceDiagram | none; rendered as source | no | 0 | 0 | 0 | 1 |
| D3 | Data flow | flowchart LR | flowchart / fenced block | yes | 9 | 8 | 0 | 1 |
| D5 | Runtime topology | flowchart TB | flowchart / fenced block | yes | 10 | 10 | 4 | 3 |
| D6 | Lane & deploy boundary | flowchart LR | flowchart / fenced block | yes | 5 | 6 | 3 | 1 |
### Ecosystem and invocation

| Participant / job | Value exchange / payer | Native owner | Interface / authority | Evidence / gap | Cost, privacy and exit |
|---|---|---|---|---|---|
| Buyer / shortlist and check | Comparable dated facts for attention; pays nothing in the MVP | T5, T6 | View and local check; no effect authority | None; H3 | $0; no personal data held by the service; leaves by closing the tab |
| Seller or intermediary / list once | Qualified interest for declared facts; candidate payer of S1 | T1, T7 | Submission file; consent and attestation | None; H2 | $0 listing; private block held by the operator; withdrawal on request |
| Operator / moderate and introduce | Supply and trust for review time | T7 | Policy, release path, intake channel | None; capacity unmeasured | Review minutes; retention per counsel; halt by closing the gate |
| Agent client / read and cite | Dated answers for citations | T4 | Three read tools; discovery grants no mutation | Source checks only | 0 tokens; no credentials |
| Edge provider / serve public rows | Included allocation | Existing delivery owner | Static asset and stateless read | No current quota receipt | $0 by receipt only; exit: data is portable JSON |
| Counsel / assure obligations | Review for a fee outside the $0 product scope | C11 owner | Written review | None; H1 | Operator's decision; blocks contact, not local work |

**Developer path:** discover through `/service.json` and the tool list → rehearse with the local runner and the synthetic pack → invoke the three reads without credentials → no events → reconcile by `answerDigest` and `snapshotDigest` → support through the product owner → retirement by a versioned source revision. **External seams:** no paid dependency, no key, no licence change; inspiration provenance is G7. Discovery and read routes cost zero tokens. No tool identity, federation contract or status surface changes.

| Surface | Existing identity and owner | Mode | Unsupported reason or boundary |
|---|---|---|---|
| Human UI | Catalogue view at `#transfers` and saved-draft submission at `#transfers?list` | Read; prepare-only for enquiry and submission | Offline browsing unsupported in the MVP |
| HTTP | `/services/sme-business-pack/api` and `/service.json` | Read-only | No write route |
| MCP | `/services/sme-business-pack/mcp`; `reference.sources.list`, `reference.source.describe`, `reference.records.find` | Read-only; zero tokens | No listing-write or enquiry tool |
| Local runner | `scripts/reference-stdio.mjs` | Read-only | Needs the pack supplied locally |
| WebMCP | Existing planning tools in the active SME view | Unsupported for catalogue reads | Reference tools are not registered there; revisit after MKT-09 |
| `/`, `#`, `@` | Existing Invocation Register in `src/invocation/catalog.ts` | No new alias | Deferred until an owner declares and checks one |
### Quality attributes

| Attribute | Scenario | Pattern | Validation |
|---|---|---|---|
| Performance | 100 rows answered inside 65,536 B and the 2,000 ms service deadline | Bounded read; filtering on the device | Reader test with a 100-row fixture |
| Scalability | More than 100 rows or 65,536 B | Refuse with `result-over-bound`; paging or storage needs a successor ADR | Over-bound fixture |
| Security | Private data in a public row; markup or instructions in seller text; forged submission; stale-listing misuse | `personal: false` schema, strict keys, text rendering, attestation and moderation, existing content security policy, credential refusal on read routes | Negative fixtures; browser assertions |
| Observability | Which catalogue is live and how old | Digest, as-of and release identity in every answer; no telemetry | Readback at each release |
| Token cost | Any catalogue request | No model in the path | Zero by construction; source check |
| Offline behaviour | Connectivity lost | Editor, check and exports keep working; browsing states that the catalogue is unavailable and shows no unverified rows | Offline browser cases |
| TCO | Twelve months of the selected model | Static asset and stateless read inside the included allocation | Quota receipt before any provider effect; see ADR-03 |
| Device reach | 320, 360, 390, 768 and 1280 CSS px; 200% text; keyboard and touch | Existing responsive shell and shared components | Existing shell suites extended to the view |
### Native design adoption and bounds

| Concern | Reused owner | Acceptance and gap |
|---|---|---|
| Identity and illustration | Existing document and assets | No new brand, illustration or font; no listing photos |
| Tokens and typography | Pinned shared profile, toolbar and panel | Existing digests; contrast and text zoom checked in the view |
| Table and rows | Shared table and one-value-per-row components | One table; no local grid or renderer |
| Settings | Existing navigation and view state | No new preference store; filters live in tab memory |
| Status and evidence | Existing status owner | Catalogue as-of and expired state shown apart from runtime readiness |

**Implementation bounds, after authorization:** three 90-minute slices; at most 12 existing paths plus two new modules (view; submission and packet projection); at most 60 kB added browser source; zero new dependencies; every file under 600 lines and every chunk under 500,000 B; zero always-load bytes added, since the view loads lazily; zero serving tokens; $0 external spend. **Loop bounds:** three correction cycles per slice, stopping after two without a blocker reduction.
## ADR-03 — Publish the catalogue as a pinned snapshot read by the existing reader

**Status**: Proposed · **Date**: 2026-11-30

**Context.** Buyers and agents need one public, dated, verifiable catalogue. Constraints: K1 $0 with fail-closed costs; K2 one owner per capability; K3 no personal data at the edge; K4 no account system; K5 stale data fails closed; K6 the file and chunk caps.

**Decision.** Publish public rows as a first-party source in the existing descriptor and snapshot contract, serve them through the existing reader and its three read tools, and update the catalogue by releasing an exact revision. The view reads the whole catalogue through the stateless read route and filters on the device.

| Alternative | Constraint gate | Argument | Relation |
|---|---|---|---|
| A: pinned snapshot + existing reader | pass | Reuses digest, expiry, review-age and bound refusals; agents get it with no new tool; rollback is a redeploy | Selected. Needs CD-1 and one stateless POST read from the view |
| B: static JSON asset with a view-only renderer (FOSS) | `fail-K2` | Smallest code and works offline, but adds a second reader whose expiry rule can disagree with the agent path | Rejected; revisit as a browser build of the same reader if offline browsing is evidenced |
| C: storage-backed catalogue with operator write routes | `fail-K4`, K1 unproven | Updates without a release, but needs operator authentication, a new binding and quota proof | Deferred; trigger: updates more often than weekly release capacity |
| D: self-managed FOSS marketplace engine with a relational database | `fail-K1`, `fail-K2` | Full multi-vendor features, but needs an always-on host and duplicates listing, table and release owners | Rejected for this increment |

A outranks B on K2 and K5 and is outranked by B on offline reach; that incomparability is recorded, and K2 decides because a hard constraint is not traded. **Reuse compatibility:** direct owner reuse with one owner extension (CD-1); no extraction, since one new consumer does not justify a shared package. **Consequences.** Positive: one verification path for people and agents, and a full audit trail per catalogue change. Negative: every catalogue change is a release; browsing needs a network; the row ceiling is 100. Neutral: catalogue content cadence is tied to release capacity. **Recovery:** redeploy the prior revision. **Revisit:** CD-1 refused, more than 100 rows, or measured offline need.

| Dimension | A: managed edge, static pack | D: self-managed FOSS engine | C: managed storage on the same edge | Delta / 12 months |
|---|---|---|---|---|
| Infra cost | $0 target inside the included allocation; receipt required | Unknown; above $0 for an always-on host | $0 target; unverified | Not computed: inputs unknown |
| Egress cost | None expected for a small static asset; unverified | Unknown | Unknown | Not computed |
| Token cost | 0 | 0 | 0 | 0 |
| Ops burden | Low to medium: manual moderation, one release per change | High | Medium | — |
| Vendor risk | Medium: one edge provider; data portable | Low | Medium | — |
## ADR-04 — Accountless submission and enquiry by owner-sent files

**Status**: Proposed · **Date**: 2026-11-30

**Context.** A seller must reach the operator and a buyer must reach a seller, while the service holds no accounts (G5) and must hold no personal data at the edge (K3). **Decision.** Each party prepares a file on their own device and sends it personally to an operator-published intake channel. The operator moderates, publishes and introduces. The service transmits and stores nothing.

| Alternative | Constraint gate | Argument | Relation |
|---|---|---|---|
| A: owner-sent files, operator-mediated | pass | No server state, no personal data at the edge, no abuse surface; tests supply and demand with the delivered editor | Selected |
| B: server intake route with durable storage and notification | `fail-K3`, `fail-K4` | Less friction, but stores personal data and needs rate limiting, abuse handling, retention and a notification provider | Deferred; trigger: enquiry volume above the operator's stated weekly capacity |
| C: self-hosted FOSS form or inbox service | `fail-K1` unless an existing host is admitted | Open source, but adds a host, an inbox store and the same personal-data duties | Rejected for this increment |
| D: publish seller contact in the catalogue | `fail-K3` | Zero mediation, but exposes sellers and breaks P1 | Rejected |

**Rationale.** The riskiest unknown is supply (H2), and A tests it with no build. **TCO:** every option has zero token cost. A adds no infrastructure and a low-to-medium operator burden; B and C add storage, notification and abuse-handling costs that are unknown and unverified against the $0 bound. **Consequences.** Positive: the smallest privacy surface. Negative: manual effort, slower response, and no delivery confirmation inside the product. **Recovery:** stop publishing the intake channel; nothing is stored to unwind. **Revisit:** the capacity trigger above, with a personal-data review first.
## ADR-05 — Order of first-dollar streams

**Status**: Proposed · **Date**: 2026-11-30

**Decision.** Test S1 first. Constraints: a segment reachable now; no new provider effect without a decision; delivery by one operator. S1 and S2 pass; S3 fails "a segment exists now"; S4 fails "delivery by one operator" and the H1 review. S1 and S2 are incomparable on willingness to pay, which is unknown for both. S1 is tested first because each paying seller also adds supply, which is H2. No winner is asserted on demand.
## MVP

**Projects**: PRD Must MKT-01–09 · TAD T1–T9 · ADR-01, ADR-03, ADR-04 at `COMMERCE-CONTROL-PLANE-001@0.5.0`. The [rehearsal checks](#local-rehearsal-and-moderation) cover the local rungs below.

| Layer / component | File or module | Local rung | Delivered rung | Gap / priority | Exit VCC |
|---|---|---|---|---|---|
| T1 submission projection | `transfer-records.js` and saved listing editor | `dev-proven` | `undocumented` | Operator intake channel pending | MKT-05 |
| T2 catalogue source and snapshot | `config/transfer-rehearsal.json` and rehearsal builder | `dev-proven` | `undocumented` | Consented real supply pending | MKT-06 |
| T3 reader with optional values | Reference source and reader | `dev-proven` | `undocumented` | Real review-age policy pending | MKT-02, MKT-07 |
| T4 read transports | Existing service API, MCP and stdio | `dev-proven` | `undocumented` | Same digest on all three local transports | MKT-09 |
| T5 catalogue view | `transfer-catalogue.js` and shared table | `dev-proven` | `undocumented` | Buyer trial pending | MKT-01–03 |
| T6 takeover carry-over | Transfer projection into the native takeover calculator | `dev-proven` | `undocumented` | Private worksheet and dated check download | MKT-04 |
| T7 moderation and publication | Rehearsal policy, decision builder and boundary register | `dev-proven` | `undocumented` | H1 and real publication closed | MKT-06, MKT-07 |
| T8 enquiry packet | Buyer-context projection | `dev-proven` | `undocumented` | Real introductions pending | MKT-08 |

T9 reuses the status owner and has the same rungs, with exit MKT-07. Rungs recorded for G1–G3 stay with those owners and do not transfer here.

| Beat | Buyer demonstration (MKT-01–04, 08, 09) | Seller and operator demonstration (MKT-05–07) |
|---|---|---|
| Hook | "What would I need in cash to take this one over?" — 20 s | "I want to list without telling the street." — 20 s |
| Probe | Browse, filter by area and asking ceiling, open one listing — 40 s | Open a saved listing, leave revenue unknown, read the public and private labels — 40 s |
| Reveal | VCC MKT-04: the worksheet shows the declared facts with dated evidence and computes cash to close — 60 s | VCC MKT-06: the built snapshot holds the public row and no private key — 50 s |
| Domain action | Prepare an enquiry packet; show that no request left the device — 40 s | Record `publish`, then read the row through an agent tool with the same digest — 40 s |
| Close | Expire the snapshot clock; the view refuses stale rows — 20 s | Withdraw the listing; the next snapshot omits it — 30 s |
| Total | 180 s | 180 s |

**Domain-object rubric.** The domain object is a dated, consented business-for-sale listing and a buyer's private takeover check against it. All four criteria are unassessed: no evaluator has observed the experience. Highest contiguous level: none. Blocker for the first level: T2 and T5. **Min-viable scope:** MKT-01–09 with synthetic rows locally, then real rows only through the `catalogue-publication` boundary.
### Roadmap

**Owner and join:** one product roadmap at `COMMERCE-CONTROL-PLANE-001@0.5.0`; the `0.4.3` steps R0–R5 remain history under their own revision.

| Phase / outcome | Pain evidence / rank | Reuse / new delta / owner | Prerequisite / exit VCC | Bounds / wait condition | Stop, recovery / next check |
|---|---|---|---|---|---|
| M0 specification | Hypotheses only | This draft / Product | Operator request / authoring checks pass | One file under 600 lines and 128,000 B; zero runtime delta | Keep the draft if admission is refused; OQ1 |
| M1 obligations and policy | H1 / gates all contact | Written review and moderation policy v1 / Operator | M0 / review recorded, policy versioned | No build; external wait on counsel: recheck on the written review | A blocking condition stops M3 and M5 and narrows scope |
| M2 mechanism slice with synthetic rows | P2, P3, H4 / near-built | T2–T6, T8, T9 / Product | M0 and OQ3; not M1, since no real person or fact is involved / MKT-01–04, 07–09 pass locally | Three 90-minute slices; caps above | Stop on CD-1 refusal; revert optional fields |
| M3 supply test | P1, H2 / riskiest | Delivered editor, no build / Operator | M1 and a recorded decision to contact / ≥5 of 15 complete, consented submissions in 14 days | External wait: recheck on each reply; no ETA | 0 of 15 stops M4 and M5; fewer than 5 narrows the fields |
| M4 submission and publication drill | P1 / depends on M3 signal | T1, T7 / Product | M2 and at least 2 submissions in M3 / MKT-05, 06 pass; rollback drilled | One 90-minute slice | Revert the projection; private drafts unaffected |
| M5 first real catalogue | P1, P2 | Release path / Operator | M1, M4 and the three boundary rows / live digest and row count read back | Quota receipt first; wait on operator instruction | Roll back to the prior digest |
| M6 learning | H3, H5, H6 | Learning owner / GTM function | M5 / thresholds in the experiment rows | 30-day window | Stop or pivot per the GTM thresholds |

M2 does not outrank M3. They are disjoint: M3 waits on people, M2 is local work with synthetic rows, and M2's output is the artifact M6 needs. **Reuse rollout:** owner checks → CD-1 export → pack admission → transports → view; rollback restores the prior pins. **Deferred ideas:** every Won't item above, with owner Product and revisit on the trigger named in ADR-03 or ADR-04. **Milestones:** documentation (M0), local proof (M2, M4), source release and deployment (M5), first collection (S1, separate evidence) and repeat demand (H6) each need their own evidence.
## GTM

**Projects**: the MVP slice · pains P1–P4 · no willingness-to-pay evidence at `COMMERCE-CONTROL-PLANE-001@0.5.0`.

| Stream | Segment exists now | Distance to first dollar | Mechanism | Demand | Collected revenue |
|---|---|---|---|---|---|
| S1 assisted listing preparation for a seller, fixed fee | Hypothesis; unreached | 1 | Not evidenced here; the first-dollar owner holds the checkout record | no | none |
| S2 assisted takeover review for a buyer, fixed fee | Hypothesis; unreached | 2 | Same | no | none |
| S3 featured or recurring listing plan | no | 3 | no | no | none |
| S4 fee on a completed transfer | no | Won't (this increment) | no | no | none |

Free listing and free browsing stay the core. Price comes from observed willingness to pay, not from this plan.

| E-id / H | Method | Metric · denominator · window | Pass / fail | Bounds | Consent and authorizing role |
|---|---|---|---|---|---|
| E1 / H2 | Invite owners and intermediaries to fill the delivered editor and send a submission | Complete consented submissions · 15 contacted · 14 days | Pass ≥5; fail 0; otherwise inconclusive | $0; no build; operator time | Explicit consent per submission; operator decision to contact |
| E2 / H3 | Observed buyer task on the published or synthetic catalogue | Completed tasks in ≤5 minutes · 5 buyers · first pilot window | Pass ≥3; fail ≤1 | $0; 0 tokens | Consent to observation; no recording kept without it |
| E3 / H5 | One priced assisted-preparation offer to E1 submitters | Acceptances and payments · submitters offered · 14 days | Pass ≥2 accept and ≥1 pays; fail 0 accept | $0 spend; any priced offer needs its own decision | Operator decision; payment evidence in the first-dollar owner |
| E4 / H6 | Count qualified enquiries per published listing | Listings with ≥1 enquiry · published listings · 30 days | Pass ≥30%; fail 0% | Operator time | Enquirer consent to forwarding |

All thresholds are proposed and are registered before the first observation. A sample this small leaves wide uncertainty; a pass supports a next test, not a demand claim. **Learn loop:** completed submissions, completed buyer tasks, paid conversion and review minutes → a successor Context in the learning owner. **Execution-integrity VCCs:** each experiment is registered before observation and each claim cites its record; checks are named when the records exist. **Ecosystem dependency:** the seller and operator rows above with P1. **Reuse outcome measurement:** time from saved listing to sent submission, and repeated or failed actions, for the same seller journey before and after T1; savings are unmeasured. **Roadmap join:** M3 and M6.

**Economics.** Contribution = collected fee − payment fees − operator minutes × labour rate − allocated serving − refunds. Price, conversion, labour rate, acquisition cost and retention are unknown. Recognized revenue and collected cash are recorded separately; no first dollar is claimed. Bootstrap at $0; no funding ask. **Operations (C10).** The operator reviews submissions inside a stated weekly capacity and queues the rest; a wrong, disputed or withdrawn listing is removed in the next snapshot or by rollback; a takedown request is handled within the publication target; private records are retained only as counsel advises. Projections (deck, plan, model) are deferred until an audience decision needs them.
## C01–C16 coverage

| As of · stage | Customer / payer · offer / channel | Last outcome · evidence | Delivery owner · next business outcome | Riskiest H-id · threshold / window | Cash / time bound · source | Next decision · trigger |
|---|---|---|---|---|---|---|
| 2026-11-30 · discover | Sellers and buyers of small Singapore businesses · free catalogue, S1 candidate · direct invitation | Specification drafted · no experiment run | Operator · first consented submission | H1, then H2 · ≥5 of 15 in 14 days | $0; three 90-minute slices · this document | Admit or revise · OQ1 and the H1 review |

**Join**: `COMMERCE-CONTROL-PLANE-001@0.5.0` · **As of**: 2026-11-30 · **Owner**: Commerce product function

| Domain | Decision | Source section | Evidence / gap | Owner | Next check / trigger |
|---|---|---|---|---|---|
| C01 purpose, customer, pain | covered | PRD | Hypotheses; no interviews | Product | E1, E2 |
| C02 market and timing | covered | PRD market | Two methods stated; inputs unknown, unreconciled | Product | E1 reach |
| C03 offer and alternatives | covered | ADR-03–05, GTM | Manual and do-nothing alternatives implied by P1–P4; price unknown | Product | E3 |
| C04 product and experience | covered | PRD | Synthetic browser and offline drill passed | UX | M2 |
| C05 architecture and data | covered | TAD | Owners, contracts, four flows drawn, one reasoned not applicable | Architecture | CD-1 decision |
| C06 quality, security, AI | covered | Quality attributes | Threat cases named; no model in the path | Security | M2 negative fixtures |
| C07 decisions | covered | ADR-03–05 | Proposed, not accepted | Architecture | Admission |
| C08 smallest slice | covered | MVP | Synthetic mechanism checked | Product | M3 |
| C09 acquisition to retention | covered | GTM | Channel and retention unmeasured | GTM | M3, M6 |
| C10 operations | covered | GTM operations | Capacity unmeasured | Operator | M3 |
| C11 obligations | covered | PRD obligations | Review not done; blocks real contact | Operator with counsel | M1 |
| C12 financial viability | covered | GTM economics | Formula only; inputs unknown | Finance | E3 |
| C13 capital and milestones | covered | Roadmap | $0 bootstrap; no ask | Product | Quota or capacity failure |
| C14 ADLC execution | covered | Handoff | Not started; no receipts | ADLC owner | Lane admission |
| C15 audience projections | deferred | GTM | No audience decision; depends on E1–E3 | Product | A named audience request |
| C16 learning and next increment | covered | GTM, Roadmap | Thresholds proposed; none observed | Product | M6 |

**Coverage**: 16/16 dispositioned; 15/16 covered; 1 deferred; 0 not applicable. Covered means the specification addresses the domain, not that it is validated. **Local / delivered readiness**: `dev-proven` on synthetic rows / `undocumented`.
## Planning record
### 2026-11-30

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `COMMERCE-CONTROL-PLANE-001@0.5.0` | C: source `8b004e0…`, grounding G1–G7, protected `0.4.3` · I: buyers compare real Singapore businesses for sale on dated facts and sellers list once · D: Specify the catalogue, submission, moderation and enquiry increment by extending existing owners; add no account, store or payment flow. | R: Commerce product function · A: The product function specifies the transfer catalogue increment · O: one joined draft at `0.5.0` with MKT-01–09 and ADR-03–05 · check: diagram projection check plus size, metadata and term checks | 2026-11-30 |
## ADLC seam and handoff

START admitted the local draft for the implementation candidate at the existing locator. The operator explicitly advanced the synthetic M4 seller drill. M1, real M3–M6, and every provider effect retain their separate decisions.

| Verb | This artifact hands over | Execution returns | State |
|---|---|---|---|
| START | This draft as the plan; write scope `docs/prd-tad-adr-mvp-gtm-agentic-commerce-os.md` first, then the T1–T9 paths per slice | Lane identity, worktree, base revision | Admitted on base `8b004e0` |
| RELEASE | Exact lane head, MKT checks | Integration receipt, protected revision | Candidate for protected review |
| DEPLOY | Exact protected revision, operator instruction, the three boundary rows | Deployment receipt, live digest, rollback predecessor | Blocked; every boundary `closed` |

**Human gates for this scope**, each with evidence and rollback: (1) admit this draft at the protected locator (OQ1) — evidence: the authoring checks; rollback: keep `0.4.3`. (2) Accept the H1 review — evidence: the written review; rollback: no contact. (3) Contact real sellers — an irreversible external commitment; evidence: M1; rollback: none, so it needs a recorded decision. (4) Open `catalogue-publication` — evidence: the boundary row; rollback: the prior digest. (5) Create any priced offer — evidence: E1 result; rollback: withdraw the offer. Local work in M2 needs none of these.

Author-identified, not an Evaluator verdict. `missing-economics-metric` (minor): buyer and seller time-to-value are estimates (`"Estimated"`), the ROI score is uncomputed, and the 12-month TCO is unknown per deployment model; remedy by the M2 clean-browser drill, the E1 reach, and a quota receipt before M5. `unimplemented-guideline` (major): H1–H6 are registered in the [learning owner](prd-tad-adr-mvp-gtm-20260909T1320Z-solopreneur-mvp-gtm.md#business-transfer-pilot-hypothesis-register). The independent alignment gate remains open before baseline. Rule anchors are the owning sections `time-to-value`, `validation-checklist`, `solo-dev-ai-native-orientation` and `monetization`; ordinals are not asserted. No coverage ratio over artifact-bearing rules and no comparison with a prior finding set are computed. Guideline load was the parent index plus the templates, planning-record, verification, readiness, economics, selection, maturity, process-flow, diagram and learning modules; its token cost was not measured.
## Local rehearsal and moderation

Run `npm run dev -- --transfer-demo` and open the printed loopback link. Three invented businesses exercise unknown and zero amounts, a loss, assets, declared operating and lease terms, and dated evidence checks. The catalogue uses one comparison matrix with fact keys, types and units in rows and each business in a value column. Table, multi-dimensional table and Kanban use those same facts, with up to four businesses per page. Use **Private takeover and enquiry** to choose a business while keeping the matrix in place. In **Admin → Manage catalogue**, **Manage** lets you change field visibility for shoppers on this browser, and **View** previews the Shopper view in place. The ordinary workspace offers a buyer entry from the storefront and a seller entry from Listing facts in the editor. Real inventory starts empty.
For a seller rehearsal, save an active SG listing with a broad region, category, currency and facts date. In **Prepare a business listing submission**, choose the draft, enter a public alias and private reply channel, review the displayed facts, mark the data as invented, add optional listing facts, then affirm authority and consent. Older exports remain valid; exports with extra seller fields use submission v2. Download the file to a private folder outside Git.
**Moderator policy `transfer-rehearsal/v1`.** Inspect the alias, category and area for personal details, street addresses and unsupported claims. Return unclear entries with a field reason. Keep one current disposition per opaque reference. Only `publish` with `approved-public-facts` admits a row. A withdrawal uses `seller-withdrew`. An optional decision `checks` object may record registration, lease-document, landlord-consent and financial review outcomes. Checks belong to the operator; seller claims, date of moderation and evidence-review date are distinct. Keep the submission and decision files private. For this drill only, facts must be reconfirmed within 30 days and the snapshot expires after seven days. OQ2, OQ4 and OQ5 remain open for real publication.
In the private folder, build a single reviewed decision using the exact downloaded bytes. Pick an invented reference and a date on or after the facts date. Requires `jq` and `shasum`.
```sh
file=business-submission.json
digest=$(shasum -a 256 "$file" | cut -d' ' -f1)
jq -n --rawfile text "$file" --arg digest "$digest" --arg date "$(date -u +%F)" '{asOf:$date, revision:"rehearsal-2", records:[{submissionText:$text,decision:{ref:"EX-201",policy:"transfer-rehearsal/v1",submissionDigest:$digest,date:$date,disposition:"publish",reason:"approved-public-facts"}}]}' > decisions.json
```
From the repo, `node scripts/dev.ts --transfer-snapshot /absolute/path/decisions.json` writes only the pinned public pack to stdout. `npm run dev -- --transfer-demo /absolute/path/decisions.json` opens a local catalogue from the same decisions. Change the disposition and reason to withdraw, bump the revision and rebuild. Retain the prior pack for a local rollback. Each buyer download stays on the device until its owner shares it, including the optional intended use and current industry. Derived comparisons describe arithmetic on stated figures and are available only with the inputs required by each formula. The private takeover worksheet supplies the native cash requirement model.
Run `node --test test/domain/transfer-catalogue.test.mjs` for the 100-row and refusal bounds, deterministic moderation and withdrawal, currency units and transport parity. With the built-in demo running, `node test/local-first/transfer-catalogue-browser.mjs <loopback-root-url>` exercises MKT-01–09 with the shared table, five widths, 200% text, offline exports, private reply channels and the displayed answer digest.
## Evidence and references

**Authoring checks, authoring surface, 2026-11-30.** Results sit in the handoff that accompanies this draft. Named checks: `check-diagram-canvas-render.mjs` on this file; a line and byte count against 600 lines and 128,000 B; a metadata parse; term and path scans.

Guideline owner: [Gateway reference for PRD, TAD & ADR Guidelines 3.5.1](https://github.com/huijoohwee/agentic-gateway/blob/cdb000925729a729732206a32de36e6bc7db011c/references/README.md#guidelineprd-tad-adr-mvp-gtm) and [Core Templates 1.6.0](https://github.com/huijoohwee/huijoohwee.github.io/blob/45b9384c3b3f8994d0ad4325efc1b9b39ab37c38/guidelines/prd-tad-adr-mvp-gtm-templates.md); content digests are in frontmatter. Product owners consulted at the source revision in frontmatter: `docs/prd-tad-adr-mvp-gtm-edge-commerce-agent.md`, `docs/prd-tad-adr-mvp-gtm-commerce-workspaces.md`, `docs/prd-tad-adr-mvp-gtm-agentic-msme-mcp.md`, `docs/prd-tad-adr-mvp-gtm-agentic-commerce-playbook.md`, `docs/production-runtime.md`, `docs/deploy-boundary-register.json`. Each keeps its own revision and scope; none is upgraded by this draft.
