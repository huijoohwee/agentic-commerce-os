---
title: "Agentic Commerce Playbook: headless rule packs for buyer-side and seller-side agents"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "0.1.3"
revision: "0.1.3"
date: "2026-11-30"
lang: "en-US"
frontmatter_contract: "required"
owner: "Commerce product function"
continuity_id: "AGENTIC-COMMERCE-PLAYBOOK-001"
prd_revision: "0.1.3"
tad_revision: "0.1.3"
adr_revision: "0.1.3"
mvp_revision: "0.1.3"
gtm_revision: "0.1.3"
local_rung: "dev-proven"
delivered_rung: "undocumented"
lifecycle_status: "proposed"
demand_status: "unvalidated"
lane: "authoring"
universal_scope: true
worktree_id: "device-0232231d4a19--msme-reference-reads"
agent_id: "cursor-agent"
guideline_revision: "3.5.1"
source_docs:
  - "guideline/prd-tad-adr-mvp-gtm"
  - "huijoohwee.github.io@1325c9635b841be8f63d628ad9fffc1d731cf6cb:guidelines/prd-tad-adr-mvp-gtm-templates.md"
  - "huijoohwee.github.io@1325c9635b841be8f63d628ad9fffc1d731cf6cb:guidelines/prd-tad-adr-mvp-gtm-verification.md"
  - "huijoohwee.github.io@1325c9635b841be8f63d628ad9fffc1d731cf6cb:guidelines/prd-tad-adr-mvp-gtm-diagram-guidelines.companion.md"
  - "huijoohwee.github.io@1325c9635b841be8f63d628ad9fffc1d731cf6cb:guidelines/codebase-neutrality-guidelines.md"
  - "agentic-commerce-os@86de1437ed5e074242e985b8bff3de662926a25e:config/capability-token-map.json"
  - "agentic-commerce-os@86de1437ed5e074242e985b8bff3de662926a25e:src/edge/mcp.ts"
  - "agentic-commerce-os@86de1437ed5e074242e985b8bff3de662926a25e:src/edge/client/webmcp-tools.ts"
  - "agentic-commerce-os@86de1437ed5e074242e985b8bff3de662926a25e:src/edge/client/storefront-actions.ts"
  - "agentic-commerce-os@86de1437ed5e074242e985b8bff3de662926a25e:src/edge/client/merchant.client.js"
  - "agentic-commerce-os@86de1437ed5e074242e985b8bff3de662926a25e:src/core/theme-deployment-store.ts"
  - "agentic-commerce-os@86de1437ed5e074242e985b8bff3de662926a25e:public/local-first/sme-business-pack-core.js"
  - "agentic-gateway@e20105ee7fb501526298409f43a0cff020872c2b:resolver.mjs"
  - "agentic-os@99f7fe39b17915f56e9a191a8edec514a2c8fd5c:catalog/fleet-ownership.json"
  - "COMMERCE-CONTROL-PLANE-001@0.4.3"
  - "AGENTIC-TRADING-PLAYBOOK-001@0.1.0"
  - "MSME-REFERENCE-DATA-001@0.1.0"
---

# Agentic Commerce Playbook: headless rule packs for buyer-side and seller-side agents

A seller who lets software agents help buyers and help staff needs one written answer to three questions: what may an agent do, what must a person approve, and what is recorded. Today that answer is spread across code. This artifact specifies a playbook: a versioned document of rules, supplied by the seller, that a small pure evaluator applies to every agent-initiated operation.

This artifact is one joined record at `AGENTIC-COMMERCE-PLAYBOOK-001@0.1.3`. The `dev-proven` rung covers the record-only MVP and three sector fixtures. Seller demand is still unvalidated. Product, repository, protocol and vendor names appear only in the reference implementation. Reference answers from published sources are specified in one stated companion, `MSME-REFERENCE-DATA-001@0.1.0`. The split exists because this file is at its line limit and the companion serves a different consumer.

## Scope and join

- **Playbook.** A playbook is data. It names the operations each side may use, the rules that gate them, who approves, and when work halts. It contains no code, no secrets, no personal data and no default business values.
- **Headless.** The contract defines a pack and an evaluator. It defines no user interface, no model, no prompt, no agent runtime and no transport. Each of those is a consumer.
- **Unopinionated.** The contract fixes the shape of a rule and the meaning of its result. It does not choose the seller's limits. A value the seller has not set is null, and null never passes.
- **Original.** The design derives from the owners' existing contracts named in the reference-implementation sections. No external reference design is named, copied or added as a dependency.
- **Conflict rule.** Where a statement here disagrees with an owner's published contract, the owner governs and this artifact is revised.
- **0.** A targeted read on 2026-11-30 found 3 of 17 contract items ready, 9 partial and 5 missing in one product. Buyer pain, willingness to pay and market size are unknown.
- **1.** The four `Must` conditions CPB-V1 to CPB-V4 hold on the product's protected branch, each with its own Evidence Reference, with no change to any existing guard's result.
- **Not in scope.** Payment or settlement by an agent, a hosted rule service, sector-specific rules, the content of reference answers, and any production delivery.

## Decision record (ranked next outcome)

| Rank | Next outcome | Riskiest uncertainty | Cheapest sufficient test | Threshold / window | Stop / revisit | Bounds |
|---|---|---|---|---|---|---|
| 1 | Every existing agent-reachable operation is assigned one operation class, and none in class `apply` is reachable by an agent | An effectful operation may be reachable with a credential an agent can hold | List the operations from the existing capability map and classify each from its handler | 100% classified; zero unresolved `apply` paths, or each one recorded as an owner decision. One slice. | If more than three operations cannot be classified from code, stop and ask the operation's owner | 90 active minutes; no code change; $0 |
| 2 | A pack loads, and the evaluator returns one decision record per operation in record-only mode | Eight rule kinds may not describe the guards that already exist | Express the existing guards as rules in one fixture pack and compare results on existing test cases | The evaluator agrees with every existing guard on its own tests; zero existing results change. One slice. | If a guard needs a ninth kind, stop and record an ADR before adding it | 90 active minutes; no new dependency; fixtures only |
| 3 | Three fixture packs from different sectors evaluate with no code change | The kinds may hide a goods-only assumption | Write packs for three sectors and run the same evaluator | Zero sector names in evaluator code; all three packs load and evaluate. One slice. | If one sector needs code, generalize the kind or move the rule to the seller's own system | Same bounds |

## PRD

### Problem statement

A seller adopting agents has two unlike risks. On the buyer side an agent may state a price or a term it never read, or act on an item it was never shown. On the seller side an agent may change something a person did not approve. Sellers answer both with guards written into code, one at a time. The result cannot be read, compared between sellers, or changed without a developer. A small seller has no developer. The opportunity is one readable document per seller, one evaluator for every operation, and one record per decision.

### Personas and journey stage

| Persona | Job to be done | Journey stage addressed |
|---|---|---|
| Pack author (the seller or their delegate) | State what agents may do and what the limits are | Write the pack |
| Approver | Decide on a staged change knowing which rules it passed | Review a proposal |
| Buyer-side integrator | Connect a buyer assistant without reading guard code | Discover operations |
| Seller-side integrator | Connect a staff assistant that can only propose | Discover operations |
| Maintainer | Add an operation without adding a new kind of guard | Classify and bind |

### Pain-point-to-feature mapping

No user research exists. Each pain is inferred from one product's code and documents and is marked `unvalidated`.

| Pain | Hook | Break | Fix | Close | Reuse or build |
|---|---|---|---|---|---|
| CPB-P1 Rules live in code and cannot be read by the seller (`unvalidated`) | "What exactly may the agent do?" | Limits are constants in handlers | CPB-F1 | One pack states every limit with its source | Reuse the existing pack-registry pattern; new pack schema |
| CPB-P2 Each guard has its own result shape (`unvalidated`) | "Did this pass, and why not?" | Refusal codes differ per handler | CPB-F2, CPB-F3 | One record per decision with rule states | Reuse the sibling product's four outcomes; new evaluator |
| CPB-P3 It is unclear which operations an agent can reach with effect (`unvalidated`) | "Can an agent publish?" | No single list of operations by effect | CPB-F4 | Every operation has one class | Reuse the existing capability map |
| CPB-P4 Guards assume one kind of seller (`unvalidated`) | "Does this work for bookings?" | No cross-sector test | CPB-F5 | Three sector packs pass unchanged code | Reuse existing test runner; new fixtures |
| CPB-P5 An approval is not tied to what was reviewed (`unvalidated`) | "Is this what I approved?" | Approval and rules are checked at different times | CPB-F6 | Rules are re-evaluated at apply for the exact digest | Extend the existing staged-proposal path |

### User stories, acceptance criteria and VCCs

| ID | Priority | Story | Acceptance | VCC |
|---|---|---|---|---|
| CPB-F1 | Must | As a pack author I want one validated pack so that my limits are stated once | Given a pack, when it is loaded, then unknown keys, unknown rule kinds and oversized packs are refused, and every parameter is a value with a source or null | **CPB-V1** Verify a valid pack loads and each malformed fixture is refused with a reason by the `pack-contract` check exiting 0, with no default value present in the loader |
| CPB-F2 | Must | As an approver I want every rule to return a state so that a missing value is visible | Given an operation and a pack, when rules are evaluated, then each applicable rule returns PASS, FAIL or UNKNOWN and the outcome is HALT, FAIL, REVIEW or PASS in that precedence | **CPB-V2** Verify each of the eight kinds has a passing, failing and unknown case and that a null parameter never yields PASS by the `evaluator-kinds` check exiting 0, with zero I/O and zero model calls in the evaluator |
| CPB-F3 | Must | As an approver I want one record per decision so that a review does not depend on memory | Given an evaluation, when it completes, then one record carries the operation digest, pack revision, rule states and reason codes and is appended, never edited | **CPB-V3** Verify a repeated evaluation of identical inputs yields an identical record digest by the `decision-record` check exiting 0, with no existing receipt format changed |
| CPB-F4 | Must | As a maintainer I want every operation classified so that no agent path applies an effect | Given the operation list, when each is classified, then each has exactly one class and every `apply` operation is host-only or carries a recorded owner decision | **CPB-V4** Verify 100% of listed operations have one class and zero unresolved agent-reachable `apply` paths by the `operation-classes` check exiting 0, with no operation's behavior changed |
| CPB-F5 | Should | As an integrator I want the same evaluator for any sector so that adoption needs no code | Given three packs from different sectors, when each is evaluated, then all load and evaluate with identical code | **CPB-V5** Verify three sector fixtures pass and evaluator code names zero sectors by the `sector-fixtures` check exiting 0, with no kind added |
| CPB-F6 | Should | As an approver I want rules rechecked at apply so that approval binds what I saw | Given an approved proposal, when the host applies it, then rules are re-evaluated against the pack revision in force and the approval mark matches the proposal digest | **CPB-V6** Verify a proposal changed after approval, and a pack tightened after staging, are both refused at apply by the `apply-recheck` check exiting 0, with existing stale-base refusals unchanged |
| CPB-F7 | Should | As an integrator I want switched-off capabilities to be absent so that an agent is never offered what it cannot use | Given a pack with a capability off, when operations are discovered, then that capability's operations are not listed | **CPB-V7** Verify discovery omits every operation of a disabled capability by the `discovery-switches` check exiting 0, with no new discovery route |
| CPB-F8 | Could | As a seller-side integrator I want price, stock and listing changes as staged proposals so that staff assistants cover routine work | Given an owner contract for each write, when an agent proposes a change, then `bound` and `protected-field` rules gate it | Stated at the revision that admits each owner contract |

The [MVP evidence table](#mvp) binds CPB-V1 through CPB-V5 to checks that passed in protected CI. CPB-V6 and CPB-V7 remain pending.

### Success metrics

Baselines come from [Baseline observations](#baseline-observations--reference-implementation).

| Metric | Baseline | Target | Timeline |
|---|---|---|---|
| Contract items ready | 3 of 17 | 6 of 17 after Phase 3 (adds the pack and evaluator, plays, and CPB-N4); 9 of 17 after Phase 5 (adds CPB-N5, `approval` and CPB-N6) | Phases 3 and 5 |
| Listed operations with an operation class | 0 of 28 | 28 of 28 | Phase 1 |
| Decisions with a rule-state record | 0 | Every evaluated operation in record-only mode | Phase 2 |
| Sector fixtures evaluated by unchanged code | 0 | 3 | Phase 3 |
| Existing guard results changed | 0 | 0 | Every phase |
| New runtime dependencies | 0 | 0 | Every phase |
| Readiness rung (local / delivered) | spec-complete / undocumented | dev-proven / undocumented | After Phase 2 |
| Time-to-value (TTV steps) | Unmeasured | At most 3 steps from a fixture pack to a first decision record | Phase 2 |
| Time-to-value (TTV elapsed) | Unmeasured | At most 10 minutes on a prepared checkout | Phase 2 |
| Token cost / month | 0; the evaluator makes no model call | 0 | Every phase |
| Monthly TCO | 0 | 0 | Every phase |
| ROI score | Unscored | Unscored until the economics owner's template is applied | Before baseline |

### MoSCoW priority and min-viable scope

- **Must:** CPB-F1 to CPB-F4. Together they make the rules readable and every decision recorded, with no behavior change.
- **Should:** CPB-F5 to CPB-F7. Each needs either fixtures from three sectors or a change on an existing path.
- **Could:** CPB-F8; instruction packages for each side; external systems reached through capability manifests; reference reads from published sources, per the companion; remembered buyer facts with retention; one shared evaluator for several products.
- **Won't (this increment):** payment or settlement by an agent; default values; sector-specific rule kinds; an expression language inside packs; a model loop or prompt; user-interface components; a new registry; a hosted service.
- **Min-viable scope:** the four `Must` conditions in record-only mode.

### Out of scope, dependencies and open questions

- **Out of scope:** judging what an agent says in free text. The evaluator gates operations. Guidance on statements is advisory and labelled so.
- **Dependencies:** the product's existing operations and guards; the lifecycle owner's lane and check tooling; the resolver owner's manifest contract for any external system; the companion's answer contract for any reference read.
- **Ecosystem outcome:** a seller reads and edits one document instead of asking for code. Value exchanged is avoided review effort; payer evidence is absent.

| ID | Open question | Decision owner |
|---|---|---|
| CPB-Q1 | Owner decision on 2026-11-30. Human-operated hosts hold operator credentials by default. A future agent exception needs an explicit recorded decision before use. The current pack cannot grant one. | Commerce product function |
| CPB-Q2 | Who authors a live pack, where is it stored, and how is a revision activated? | Commerce product function |
| CPB-Q3 | Which approver role approves which operation, and may one person hold seller and approver roles? | Pack author |
| CPB-Q4 | Which seller-side writes beyond storefront copy are wanted first? | Commerce product function |
| CPB-Q5 | Is a seller-owned terms and disclosure record available for `source-join`? | Commerce product function |
| CPB-Q6 | Does record-only mode suffice for a first release, or must FAIL block? | Commerce product function |
| CPB-Q7 | Do this product's and the sibling product's pack contracts converge enough for one shared export? | Lifecycle governance |

## TAD

### Overview

Three parts: a pack (data), an evaluator (one pure function), and a decision record (append-only data). A host supplies facts about an operation; the evaluator returns rule states; the host acts on the outcome. Nothing else is specified.

### Playbook contract

**Operation classes.** Every operation has exactly one.

| Class | Effect | Callable by |
|---|---|---|
| `read` | None | Agent or person |
| `prepare` | Session-local, reversible, expires | Agent or person |
| `stage` | A durable proposal with no external effect | Agent or person |
| `hand-off` | Passes a prepared item to a step a person controls | Agent or person |
| `apply` | An external effect | Host only, after `approval` passes |

**Invariants.** These are part of the contract and cannot be switched off by a pack.

| ID | Invariant |
|---|---|
| CPB-N1 | An agent-callable operation is `read`, `prepare`, `stage` or `hand-off`. Only the host calls `apply`. |
| CPB-N2 | The acting principal comes from the session. An argument may name a target. It never names who is acting and never grants authority. |
| CPB-N3 | Text that did not originate in the seller's own records is returned as labelled data with a size bound. A reference answer from a published source is such text. It also carries its source and its as-of date. |
| CPB-N4 | A missing, null or stale input is UNKNOWN. UNKNOWN never becomes PASS. Outcome precedence is HALT, FAIL, REVIEW, PASS. |
| CPB-N5 | Every evaluation appends one decision record. Rules are evaluated at stage and again at apply against the pack revision in force at apply. |
| CPB-N6 | A capability a pack switches off is absent from discovery. It is not present and refusing. |

**Rule kinds.** The registry is closed. A pack selects kinds and supplies parameters; it cannot define a kind.

| Kind | Passes when | Parameters from the pack |
|---|---|---|
| `provenance` | Every identifier the operation names was returned by a read in the same session, or is already in session state | Identifier fields; reads that count |
| `prior-read` | A named read of the target happened in the session within the allowed age. The pack may name a reference read; an UNKNOWN answer does not count as a read. | Read name; maximum age |
| `bound` | A typed numeric field is within limits: a count, a quantity, an amount or a relative change | Field; minimum; maximum |
| `protected-field` | The proposal changes none of the listed fields | Field list |
| `source-join` | Every term, fee or disclosure in the payload was joined by the host from the seller's record at a stated revision. A reference answer is not the seller's record and never satisfies this kind. | Record name |
| `single-flight` | No other consequential preparation is open for the same session and target | Scope |
| `base-match` | The state the approver reviewed equals the live state at apply | None |
| `approval` | The host holds an approval mark for the exact proposal digest, set by a permitted approver role and not expired | Approver role; expiry |

**Pack shape.** One document, schema `[pack-schema]/v1`.

| Section | Content |
|---|---|
| `identity` | Pack id, revision, as-of date, author role |
| `sides` | For the buyer side and the seller side: enabled or not, and a switch per capability |
| `plays` | Named sequences of operation references that end in `hand-off` or `stage`. A play is what an instruction package teaches and what discovery lists. |
| `rules` | Rule id, kind, the operations it applies to, the phase (`stage`, `apply` or both), and parameters. Each parameter is `{value, source}` or null. A source may cite a reference answer by its digest. The value remains the author's choice. |
| `approvals` | Operation, approver role, expiry |
| `halts` | Named host facts. When one is true or unknown, `stage`, `hand-off` and `apply` return HALT. Reads continue. |
| `retention` | Remembered buyer facts: off, or a maximum age and permitted categories |

**Decision record.** Schema `[decision-schema]/v1`: operation reference and digest, operation class, pack id and revision, phase, rule states with reason codes, outcome, session digest, evaluation time. The record holds digests and never holds the session identifier, a credential or buyer text.

**Advisory guidance (not enforceable here).** An agent states a price, term or availability only from a read in the current conversation. An agent describes a staged change as staged. An agent states an official figure only from a reference read in the current conversation and gives its as-of date. These bind the agent's instructions, not the evaluator, because the evaluator does not see free text.

### Component specifications and reuse record

Paths and revisions are in [Role bindings](#role-bindings--reference-implementation).

| Component | Responsibility | Decision and smallest delta | Runtime boundary | VCC | Evidence Reference | Local / delivered rung |
|---|---|---|---|---|---|---|
| CPB-C1 Pack schema and loader | Loader validates one pack | New, one owner; closed key set; size bound from host configuration | Pure data and one pure function | CPB-V1 | `test/domain/playbook-contract.test.ts` | dev-proven / undocumented |
| CPB-C2 Evaluator | Evaluator returns rule states and an outcome | New, one owner; eight kinds; one pass over applicable rules | Pure function; no I/O | CPB-V2 | `test/domain/playbook-evaluator.test.ts` | dev-proven / undocumented |
| CPB-C3 Decision record | Record binds a decision to its inputs | New, one owner; canonical digest reused from the existing digest utility | Pure data | CPB-V3 | `test/domain/playbook-record.test.ts` | dev-proven / undocumented |
| CPB-C4 Operation classification | Table assigns one class per operation | Extend the existing capability map with one field | Pure data | CPB-V4 | `test/domain/playbook-classes.test.ts` | dev-proven / undocumented |
| CPB-C5 Fact adapters | Adapter reports an existing guard's result as a rule state | Extend each existing handler by one call; the native guard stays authoritative | In the existing handler | CPB-V2, CPB-V6 | Native storefront and theme adapter tests pass. Enforcing CPB-V6 remains deferred. | record-only locally / undocumented |
| CPB-C6 Discovery filter | Discovery omits disabled capabilities | Extend the existing discovery read | Existing route | CPB-V7 | None yet | spec-complete / undocumented |
| CPB-C7 Instruction packages | Package teaches the plays of one side | Reuse the skills-catalog owner; not specified here | Other owner | That owner's check | None yet | undocumented / undocumented |
| CPB-C8 External systems and reference sources | Manifest describes a capability and its routes | Reuse the resolver owner's manifest contract; not specified here. Reference reads are class `read` and are specified in `MSME-REFERENCE-DATA-001@0.1.0`. | Other owner; companion | That owner's check; MRD-V7 | [Synthetic prior-read](evidence/reference-reads.md#verification) | dev-proven for reference reads / undocumented |

**Dependency order.** Pack schema, then evaluator, then fact adapters in handlers, then discovery and views. The evaluator imports no handler, no resolver, no lifecycle tool and no user-interface module. Sharing is by declared export or exact pin, never by sibling source import.

**Invocation join.** No route, command or token is added in the minimum scope. CPB-C6 changes what an existing discovery read returns and adds no route.

**Compatibility cases.** A pack with one side disabled. A pack with every parameter null. An operation with no applicable rule. A rule naming an operation that does not exist. A pack revision changed between stage and apply. A handler whose native guard disagrees with the evaluator.

**Migration and recovery.** Record-only first: the native guard decides and the evaluator records. A disagreement is a finding, not a refusal. Removing the adapter call restores prior behavior exactly. No persisted data changes.

### Applicable flows

| Flow type | Applicable? | View / reason |
|---|---|---|
| User journey | yes | CPB-D1 |
| Workflow | yes | CPB-D2 |
| Data flow | yes | CPB-D3 |
| Orchestration / harness | yes | CPB-D4. The agent loop is outside this contract; the diagram shows where its calls are bounded. |
| Topology | not applicable | The evaluator runs inside existing handlers. No runtime component, connection or residency boundary is added. A lane and deploy-boundary diagram is not due before a first promotion. |

The four diagrams describe the original target architecture. The implementation table and local evidence below give the current state. Convention for all diagrams: a solid edge is a runtime call. A node whose label ends in "(planned)" is not built.

**Diagram CPB-D1** · Class: Journey stage map · Notation: flowchart LR · Version: 1 — 2026-11-30
**Caption**: A seller writes a pack once, agents then work only through classified operations, and an approver reviews a proposal together with the rules it passed.

```mermaid
flowchart LR
  A1["Write the pack<br/>Actor · pack author (planned)"] -->|"sync request"| A2["Discover operations<br/>Consumer · integrator"]
  A2 -->|"sync request"| A3["Prepare or stage<br/>Producer · agent"]
  A3 -->|"sync request"| A4["Review with rule states<br/>Actor · approver (planned)"]
  A4 -->|"sync request"| A5["Apply or stop<br/>Executor · host"]
```

**Diagram CPB-D2** · Class: User workflow · Notation: sequenceDiagram · Version: 1 — 2026-11-30
**Caption**: A seller-side agent can only stage; the evaluator runs at stage and again at apply, and only the host applies after the approver's mark.

```mermaid
sequenceDiagram
  participant AG as Seller-side agent (Producer · proposal)
  participant HO as Host (Executor · operation handler)
  participant EV as Evaluator (Observer · pure rules, planned)
  participant AP as Approver (Actor · decision)
  AG->>HO: sync request · stage proposal
  HO->>EV: sync request · facts for phase stage
  EV-->>HO: sync response · rule states and outcome
  HO-->>AP: event stream · proposal with decision record
  AP->>HO: sync request · approval mark for the digest
  HO->>EV: sync request · facts for phase apply
  EV-->>HO: sync response · rule states and outcome
  HO-->>AG: sync response · applied, refused or review
```

**Diagram CPB-D3** · Class: Data flow · Notation: flowchart LR · Version: 1 — 2026-11-30
**Caption**: The pack and the host's facts are the only inputs, and the decision record is the only output; no seller value enters from code.

```mermaid
flowchart LR
  P1["Pack<br/>Store · versioned data (planned)"] -->|"read-only"| P3["Evaluator<br/>Executor · pure (planned)"]
  P2["Operation facts<br/>Producer · existing handler"] -->|"sync request"| P3
  P3 -->|"batch"| P4["Decision record<br/>Store · append-only (planned)"]
  P4 -->|"read-only"| P5["Review and audit views<br/>Consumer · any surface"]
```

**Diagram CPB-D4** · Class: Orchestration / harness flow · Notation: flowchart LR · Version: 1 — 2026-11-30
**Caption**: Any agent runtime dispatches operations, the host executes them, the evaluator observes each one, and an UNKNOWN or HALT result falls back to a person instead of proceeding.

```mermaid
flowchart LR
  O1["Agent runtime<br/>Dispatcher · any model or client"] -->|"sync request · bounded by pack counts"| O2["Operation handler<br/>Executor · host"]
  O2 -->|"sync request"| O3["Evaluator and record<br/>Observer · pure (planned)"]
  O3 -->|"batch · cost log, 0 model tokens"| O4["Decision log<br/>Store · append-only (planned)"]
  O3 -->|"fallback · REVIEW or HALT"| O5["Approver<br/>Consumer · person"]
  O2 -->|"sync response"| O1
```

| Diagram | Node | Role · type | Status | Spec join |
|---|---|---|---|---|
| CPB-D1 | A1 Write the pack | Actor · pack author | planned | CPB-F1 |
| CPB-D1 | A2 Discover operations | Consumer · integrator | existing | CPB-F7 |
| CPB-D1 | A3 Prepare or stage | Producer · agent | existing | CPB-F4 |
| CPB-D1 | A4 Review with rule states | Actor · approver | planned | CPB-F3 |
| CPB-D1 | A5 Apply or stop | Executor · host | existing | CPB-F6 |
| CPB-D2 | AG Seller-side agent | Producer · proposal | existing role | CPB-F4 |
| CPB-D2 | HO Host | Executor · operation handler | existing | CPB-C5 |
| CPB-D2 | EV Evaluator | Observer · pure rules | planned | CPB-C2 |
| CPB-D2 | AP Approver | Actor · decision | existing role | CPB-F6 |
| CPB-D3 | P1 Pack | Store · versioned data | planned | CPB-C1 |
| CPB-D3 | P2 Operation facts | Producer · existing handler | existing | CPB-C5 |
| CPB-D3 | P3 Evaluator | Executor · pure | planned | CPB-C2 |
| CPB-D3 | P4 Decision record | Store · append-only | planned | CPB-C3 |
| CPB-D3 | P5 Review and audit views | Consumer · any surface | not specified | Out of scope |
| CPB-D4 | O1 Agent runtime | Dispatcher · any model or client | outside the contract | CPB-N1 |
| CPB-D4 | O2 Operation handler | Executor · host | existing | CPB-C5 |
| CPB-D4 | O3 Evaluator and record | Observer · pure | planned | CPB-C2, CPB-C3 |
| CPB-D4 | O4 Decision log | Store · append-only | planned | CPB-C3 |
| CPB-D4 | O5 Approver | Consumer · person | existing role | CPB-N4 |

### Failure behavior, budgets and quality attributes

| Failure | Behavior |
|---|---|
| Pack missing, malformed or over the size bound | Loader refuses; every `stage`, `hand-off` and `apply` is REVIEW; reads continue |
| Parameter null | The rule is UNKNOWN; the outcome is REVIEW |
| A fact the rule needs is missing or stale | The rule is UNKNOWN |
| A halt fact is true or unknown | HALT for `stage`, `hand-off` and `apply` |
| Rule names an unknown operation or kind | Loader refuses the pack |
| Pack revision changed between stage and apply | Apply is evaluated against the revision in force; a new FAIL refuses |
| Native guard and evaluator disagree in record-only mode | The native guard decides; the record carries a disagreement code |

**Budgets.** Model tokens: 0. Spend: 0. I/O in the evaluator: 0. One pass over the rules that apply to the operation. Pack size, rules per pack, records retained and agent operations per session are host-configured bounds, not constants in code. Latency is unmeasured, and no target is set before a first measurement. Each authored file stays under the owner's line limit and each bundle under its byte limit.

**Neutrality.** Evaluator code names no seller, sector, product, currency or transport. Every threshold comes from the pack. Validation uses fixtures from at least three sectors. A new kind needs an ADR and a fixture in each of the three.

**Determinism.** Identical pack, facts and evaluation time produce an identical record digest.

**Independence.** The evaluator is a different mechanism from the agent that proposes and from the person who approves. A solo operator may hold several roles; the verdict still comes from the evaluator.

**Privacy and security.** A pack holds no secret and no personal data. A record holds digests. Credentials stay with the host. Third-party text is labelled data (CPB-N3).

### Deployment strategy and Deploy Boundary Register

| Gate | Condition | State |
|---|---|---|
| CPB-G0 Harness | The lifecycle doctor exits 0 in the canonical checkout | Passed after Commerce #327. Native setup verified the installed predecessor and the canonical doctor exited 0. |
| CPB-G1 Lane | A lane is admitted with declared write paths and this file as its plan | Admitted on protected base `a3a7b5e` using the original local draft and declared write paths. |
| CPB-G2 Owner decisions | CPB-Q1 and CPB-Q6 are decided before any refusal is enforced | Q1 decided. Q6 remains open for any enforcement change. |
| CPB-G3 Live pack | A seller-supplied pack revision is activated (CPB-Q2) | closed |

| Boundary | From lane | To lane | Evidence Reference | Operator instruction | Rollback statement | State |
|---|---|---|---|---|---|---|
| Draft to tracked source | Authoring (untracked draft) | Authoring (admitted lane) | Native START on `a3a7b5e` | Implement the supplied playbook | Revert the admitted source change | admitted |
| Source to protected branch | Authoring | Mirror | [Authorized PR #328](https://github.com/huijoohwee/agentic-commerce-os/pull/328), [PR Integration Gate](https://github.com/huijoohwee/agentic-commerce-os/actions/runs/46339718169), [protected push Integration Gate](https://github.com/huijoohwee/agentic-commerce-os/actions/runs/46340861090) at `fbbb2b31b17d8c9d7d0f2b4d9ab6b0f25128eb99` | Integrate the record-only MVP | Revert and rerun the bound checks | Integrated, canonical Dev served the same revision |
| Protected branch to delivery | Mirror | Delivery | Pending production evidence | Production approval pending | Governed by the product's existing release contract | Closed |

Pack authoring, approval, and production promotion remain owner decisions. The local pilot exercises a sample offer and produces a decision record for the seller to review.

## ADR

### ADR CPB-A1: A playbook is data plus one pure evaluator
**Status**: Proposed · **Context**: guards are written per handler, with constants in code and a different refusal shape each. · **Decision**: one declarative pack, one pure evaluator with a closed set of eight kinds, one record. No interface, model, prompt, runtime or transport is part of the contract. · **Alternatives**: keep per-handler guards only (rejected: unreadable by the seller and not comparable); adopt an open-source general policy engine (rejected: a new runtime dependency and an expression language that a small seller cannot review); let packs carry expressions (rejected: executable content in data). · **Rationale**: the smallest thing a seller can read and a maintainer can test. · **Reuse compatibility**: follows the product's existing pack-registry pattern and the sibling product's outcome vocabulary. · **TCO**: $0; one schema to version. · **Consequences**: a rule that does not fit eight kinds stays in the seller's own system until an ADR adds a kind. · **Revisit**: when a third guard cannot be expressed.

### ADR CPB-A2: Agents propose; the host applies after approval, with a second evaluation
**Status**: Proposed · **Context**: an approval is only as good as the match between what was reviewed and what is applied. · **Decision**: agents reach `read`, `prepare`, `stage` and `hand-off`. The host alone applies, after an approval mark bound to the proposal digest, and it evaluates the rules again at apply against the pack revision then in force. A mark is set only by the approval surface, never by an agent operation or by text in a conversation. · **Alternatives**: trust the stage-time result (rejected: limits and live state can change in between); let a trusted agent apply (rejected: no revocation point). · **Rationale**: one place where authority is exercised. · **Reuse compatibility**: matches the existing staged-proposal, base-version and human-confirmation paths. · **TCO**: $0; one extra evaluation per apply. · **Consequences**: a proposal can be refused at apply after passing at stage; the record shows why. · **Revisit**: on CPB-Q1.

### ADR CPB-A3: No default business values; null means review
**Status**: Proposed · **Context**: a shipped default becomes the seller's policy without the seller choosing it. · **Decision**: every parameter is a value with a source, or null. Null is UNKNOWN and the outcome is REVIEW. Fixtures carry example values and are never loaded as defaults. · **Alternatives**: demonstration defaults (rejected: they travel to production); refuse to load a pack with nulls (rejected: a seller could not adopt in steps). · **Rationale**: an unset limit should cost a review, not a silent pass or a silent block. · **Reuse compatibility**: same rule as the sibling product's policy profiles. · **TCO**: $0. · **Consequences**: a new seller sees many REVIEW results until the pack is filled in. · **Revisit**: if H-1 fails.

### ADR CPB-A4: One owner per concern; share the evaluator only after two compatible consumers
**Status**: Proposed · **Context**: several products could use a rule pack. Instructions, capability resolution and lifecycle already have owners. · **Decision**: the product owns its pack, evaluator and record locally. Instruction packages belong to the skills-catalog owner. External systems are reached through the resolver owner's manifests. A shared evaluator export is deferred until two products hold compatible contracts and the lifecycle owner accepts it (CPB-Q7). · **Alternatives**: publish a shared package now (rejected: one consumer, no proof of fit); copy the sibling product's module (rejected: duplicate owner). · **Rationale**: extraction before a second caller fixes the wrong interface. · **Reuse compatibility**: same deferral rule the owners already apply to shared pure operations. · **TCO**: $0 now; a later extraction costs one owner release and two consumer pins. · **Consequences**: two similar evaluators may exist for a time; the outcome vocabulary and the null rule stay identical so that a merge is possible. · **Revisit**: when the sibling product's pack contract is implemented.

## MVP

**Projects** · PRD `Must` features CPB-F1 to CPB-F4 · TAD components CPB-C1 to CPB-C5 · ADR CPB-A1 to CPB-A3 at `AGENTIC-COMMERCE-PLAYBOOK-001@0.1.3`.

| Feature | VCC | Evidence Reference | Local rung | Delivered rung |
|---|---|---|---|---|
| CPB-F1 | CPB-V1 | `test/domain/playbook-contract.test.ts` | dev-proven | undocumented |
| CPB-F2 | CPB-V2 | `test/domain/playbook-evaluator.test.ts` | dev-proven | undocumented |
| CPB-F3 | CPB-V3 | `test/domain/playbook-record.test.ts` | dev-proven | undocumented |
| CPB-F4 | CPB-V4 | `test/domain/playbook-classes.test.ts` | dev-proven | undocumented |
| CPB-F5 | CPB-V5 | `sector-fixtures` in `test/domain/playbook-evaluator.test.ts` | dev-proven | undocumented |

**Demo Skeleton** — budget 600 seconds. "Stage one proposal" is the product's own domain action. No device, channel or provider is assumed.

| Beat | Bound | Content |
|---|---|---|
| Hook | 60 s | "What may an agent do in this store, and who decided?" |
| Probe | 120 s | Open one fixture pack; show one rule with a value and its source, and one rule with null |
| Reveal = CPB-V2 | 120 s | Run the evaluator kinds check; every kind shows PASS, FAIL and UNKNOWN |
| Stage one proposal | 240 s | Stage a seller-side proposal through the existing path; read its decision record; change the proposal and watch the apply-phase result differ |
| Close | 60 s | Show the null rule producing REVIEW and name the open question that would resolve it |

### Roadmap

**Owner and join** · Commerce product function · `AGENTIC-COMMERCE-PLAYBOOK-001@0.1.3`. Time figures are unmeasured estimates. Spend and model tokens are capped at zero in every phase.

| Phase / outcome | Pain evidence / rank | Reuse / new delta / owner | Prerequisite / exit VCC | Bounds / wait condition | Stop, recovery / next check |
|---|---|---|---|---|---|
| 0 Harness and lane | Preflight blocker | Lifecycle owner's documented setup; no source change | Owner instruction / doctor exits 0 | One command / waits on the owner | Stop if findings remain; report to the lifecycle owner |
| 1 Classify operations | CPB-P3 `unvalidated` / first: data only | Existing capability map / one class field / Commerce product function | Phase 0; CPB-Q1 recorded / CPB-V4 | 90 active minutes; no behavior change | Stop if an operation cannot be classified from code; ask its owner |
| 2 Pack, evaluator, record | CPB-P1, CPB-P2 `unvalidated` / second | Existing digest utility and test runner / three pure modules and one fixture pack | Phase 1 / CPB-V1, CPB-V2, CPB-V3 | 90 active minutes per module; record-only | Stop if a ninth kind is needed; write an ADR first |
| 3 Three sectors | CPB-P4 `unvalidated` / third | Evaluator unchanged / two more fixture packs | Phase 2 / CPB-V5 | 60 active minutes; fixtures only | Stop if a sector needs code; generalize or exclude |
| Next after 3 · One seller session | CPB-P1, CPB-P2 / test H-1 first | Fixture, pack loader and journal / local pilot runner / Commerce product function | CPB-V1 to CPB-V5 passed / observe H-1 and H-4 | 30 active minutes and $0 per session / waits for a solo service seller | Simplify the exercise if the seller cannot set or explain the limit |
| 4 Recheck at apply | CPB-P5 `unvalidated` / fourth | Existing staged-proposal path / one adapter call and a digest-bound mark | Phase 2; CPB-Q3 and CPB-Q6 / CPB-V6 | 90 active minutes / waits on CPB-Q3 and CPB-Q6 | Stop if an existing stale-base test changes; remove the adapter call |
| 5 Discovery by switch | Integrator need, unevidenced / fifth | Existing discovery read / filter by pack | Phase 2; CPB-Q2 / CPB-V7 | 60 active minutes | Stop if any enabled operation disappears; restore the unfiltered read |
| 6 Seller-side writes | CPB-Q4 / after owner contracts | New owner contracts for each write / `bound` and `protected-field` rules | CPB-Q4, CPB-Q5 / stated at that revision | Unknown / waits on backend owners | Keep writes absent |
| 6a Reference reads | MRD-P1 `unvalidated` / after H-1; independent of 4 to 6 | Companion `MSME-REFERENCE-DATA-001@0.1.0` / reads classified `read`, one `prior-read` fixture, evaluator unchanged / Commerce product function | MRD-G2 owner decisions / MRD-V1 to MRD-V4, then MRD-V7 | 90 active minutes per slice; synthetic fixtures; no network / waits on MRD-Q1 and MRD-Q2 | Keep reference reads absent; never add a kind for them |
| 7 Shared pieces | Second consumer / last | Skills-catalog owner, resolver owner, lifecycle owner | CPB-Q7; a second compatible consumer / each owner's check | Unknown / waits on owners | Retain local |

**Deferred ideas.** Remembered buyer facts; a visual pack editor; pack signing; a hosted pack service. Reason: no evidenced need. Owner: Commerce product function. Revisit when a seller asks.

### Planning record

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `AGENTIC-COMMERCE-PLAYBOOK-001@0.1.1` | C: 28 operations carry no operation class · I: no agent path applies an effect · D: classify each operation in the capability map; record CPB-Q1 for effectful operator paths | R: Commerce product function · A: owner classifies operations · O: CPB-V4 holds · check: operation-classes | 2026-11-30 |
| `AGENTIC-COMMERCE-PLAYBOOK-001@0.1.1` | C: guards are constants in handlers · I: one readable pack and one record per decision · D: add pack, evaluator and record as pure modules in record-only mode | R: Commerce product function · A: owner adds pure modules · O: CPB-V1 to CPB-V3 hold · check: pack-contract | 2026-11-30 |
| `AGENTIC-COMMERCE-PLAYBOOK-001@0.1.2` | Protected record-only MVP and sector fixtures. See whether a seller can set and explain a booking rule. | Commerce product function facilitates an offline session and records H-1 and H-4 observations. | 2026-11-30 |
| `AGENTIC-COMMERCE-PLAYBOOK-001@0.1.3` | C: an agent can state an official figure with no source or date · I: a reference answer is labelled third-party data and never the seller's record · D: join the companion; clarify CPB-N3, `prior-read` and `source-join`; add no kind | R: Commerce product function · A: owner reviews the join · O: MRD-V7 holds with the evaluator unchanged · check: playbook-join | 2026-11-30 |

## GTM

All hypotheses are unvalidated. The only evidenced user is the product's own operator. No buyer, payment or demand is claimed.

| ID | Hypothesis | Cheapest test | Threshold | Window | Stop / revisit |
|---|---|---|---|---|---|
| H-1 | A solo seller will fill in a pack instead of living with REVIEW results | Give one seller a fixture pack and observe which nulls they set | At least half of the nulls set in one sitting | After Phase 2 | Fewer: shorten the pack before adding kinds |
| H-2 | A decision record shortens review of a staged proposal | Time the same review with and without the record | Any measured reduction; value unknown | After Phase 4 | None: revisit what the record shows |
| H-3 | A second product adopts the contract | Name one consumer with a compatible operation list | One named consumer | Not scheduled | None: the contract stays local |
| H-4 | A seller would pay for maintained packs | Interview; no charge | An explicit signal | After H-1 | No signal: monetization stays deferred |

**Monetization.** `mechanism-proven`: not applicable, since no payment mechanism exists. `demand-validated`: unvalidated. Monetization is deferred. Recognized revenue and collected cash are $0 and unclaimed.

**Economics.** Unit economics and TCO are unknown and labelled unknown. Serving cost is 0 model tokens and $0 by design. Build cost is engineering time, bounded per slice and unmeasured.

**Venture Snapshot.**

| As of · stage | Customer / payer · offer / channel | Last outcome · evidence | Delivery owner · next business outcome | Riskiest H-id · threshold / window | Cash / time bound · source | Next decision · trigger |
|---|---|---|---|---|---|---|
| 2026-11-30 · discover | Solo service seller, payer unknown · one booking rule | Protected record-only MVP and three fixtures · [release evidence](#deployment-strategy-and-deploy-boundary-register) | Commerce product function · observe one seller set and explain a rule | H-1 · at least half of exposed nulls set in one sitting | $0 and 30 active minutes · pilot below | H-4 after H-1. Consider CPB-Q2 if the seller wants repeat use, then CPB-Q3 and CPB-Q6 if they need blocking. |

### Solo service seller pilot — reference implementation

Use a prepared checkout with Node 22.22 or later and allow up to 30 minutes. The local runner emits the exact pack and its decision record as JSON and prints a short summary.

1. Ask the seller to describe a recent booking they would have reviewed manually. Use a two-hour sample or supply a representative duration with `--requested-hours`. Run `node scripts/playbook-pilot.mjs` to see `REVIEW` with the maximum unset.
2. Ask for the maximum number of hours that would pass without extra review. Let the seller choose the value and rerun the same request with `--maximum-hours` set to their answer. Ask what the result means and what they would do next. A request above the maximum gives `FAIL` as a recorded observation.
3. After they set the limit, ask whether they would pay $1 for setup and one month of maintenance of this rule. Record yes, no, or unsure and their reason. End the interview without a charge.

**Seller session note** · Pending. Fill in locally after the session and omit customer details.

| Booking scenario | Requested hours | Seller maximum | Unset fields filled / shown | Steps and time to configured record | Local decision digest | Seller explanation and friction | Repeat use or blocking | $1 answer and reason |
|---|---|---|---|---|---|---|---|---|
| — | — | — | — / 1 | — | — | — | — | — |

Measure from the first view of the unset rule to the first record using the seller's value. Compare with H-1 and the three-step, ten-minute target. If the target is missed, simplify the pack or instructions and run another session. If repeat use is requested, resolve CPB-Q2 before activation. If blocking is requested, resolve CPB-Q3 and CPB-Q6 and rehearse CPB-V6 on one staged theme change.

**Internal rehearsal.** The two-hour request gave `REVIEW` with the maximum unset, `PASS` at a three-hour maximum, and `FAIL` at a one-hour maximum. The Commerce product owner can review H-1 and H-4 when a seller completes the session. The rehearsal is engineering evidence.

## Coverage record

**Join** · `AGENTIC-COMMERCE-PLAYBOOK-001@0.1.3` · **As of** · 2026-11-30 · **Owner** · Commerce product function · **0**: guards exist in code for 3 of 17 contract items; seller pain and demand unknown · **1**: `Must` conditions CPB-V1 to CPB-V4 hold in record-only mode, one slice each

| Domain ID | Decision | Source section@revision | Evidence / gap | Owner | Next check / trigger |
|---|---|---|---|---|---|
| C01 Purpose, customer, pain | covered | PRD@0.1.3 | Pains `unvalidated`; one evidenced user | Product | H-1 |
| C02 Market and timing | deferred | GTM@0.1.3 | No sizing | GTM | H-3 |
| C03 Offer and alternatives | covered | ADR CPB-A1@0.1.3 | Alternatives recorded | Product, ADR | Phase 2 |
| C04 Product and experience | covered | Stories, metrics, CPB-D1@0.1.3 | Seller time to first decision unmeasured | Product | Solo service seller pilot |
| C05 Architecture and data | covered | TAD@0.1.3 | Contract, components, flows | TAD | Phase 2 |
| C06 Quality, security, AI | covered | Failure table, neutrality@0.1.3 | No model call; invariants CPB-N1 to CPB-N6 | TAD | CPB-V2 |
| C07 Decisions and tradeoffs | covered | ADR CPB-A1 to CPB-A4@0.1.3 | All Proposed | ADR | Owner review |
| C08 Smallest validated slice | covered | MVP@0.1.3 | CPB-V1 to CPB-V5 passed in protected CI | MVP | Solo service seller pilot |
| C09 Acquisition–retention | deferred | GTM@0.1.3 | No channel | GTM | H-3 |
| C10 Business operations | deferred | — | No support process needed in record-only mode | TAD, GTM | Phase 4 |
| C11 Organization and obligations | covered | Role bindings@0.1.3 | One owner per concern; no entity or rights change | TAD, ADR | Phase 7 |
| C12 Financial viability | deferred | Economics@0.1.3 | Unknown; $0 scope | GTM | H-4 |
| C13 Capital and milestones | not-applicable | — | $0; no funding sought; reviewer: Commerce product function | GTM | If funding is sought |
| C14 ADLC execution | covered | Gates, handoff@0.1.3 | Record-only MVP integrated and served in canonical Dev | ADLC | Production evidence pending |
| C15 Audience projections | deferred | — | No deck or model needed for an owner decision | Venture | Audience handoff |
| C16 Learning and next increment | covered | Decision record, roadmap@0.1.3 | Ranked outcomes with stop conditions | MVP, GTM | Each phase exit |

**Coverage**: 16/16 dispositioned; 10/15 covered; 5 deferred; 1 not applicable.

## Role bindings — reference implementation

Revisions are each repository's protected `main` on 2026-11-30.

| Role | Repository | Revision | What the playbook consumes | What it must not do |
|---|---|---|---|---|
| Commerce product | `agentic-commerce-os` | `86de143` | Existing operations, guards, receipts and capability map | Duplicate a native guard |
| Lifecycle, invocation dictionaries and skills-catalog owner | `agentic-os` | `99f7fe3`; Commerce pins the same revision for `docs/adlc-runtime-rules.md` (renamed from `docs/adlc-guidelines.md`; schema unchanged) | Lanes and checks; `/`, `#`, `@` dictionaries; portable skill packaging for CPB-C7 | Add a registry or a route; ship instruction text inside the product |
| Resolver and provider-profile owner | `agentic-gateway` | `e20105e`; Commerce consumes resolver pin `cdb0009`; Gateway adopted the lifecycle fix in #54 | `{manifest, bindings}`, host facts and `discover()` for CPB-C8 | Be called by the evaluator; have endpoints embedded in a pack |
| Shared UI owner | `agentic-design-system` | the product pins `d3e2b02` | Nothing in the minimum scope; later views read records | Receive playbook-specific components |
| Planning-guideline owner | `huijoohwee.github.io` | `1325c96` | Guidelines 3.5.1 and templates | — |
| Sibling consumer | `agentic-trading-platform` | `12c5fbf` | The same four outcomes and the null rule, per `AGENTIC-TRADING-PLAYBOOK-001@0.1.0` (an untracked draft) | Have its source imported |

**Component paths.** CPB-C1 through CPB-C5 are implemented for record-only hosts. CPB-C6 remains a proposal.

| Component | Proposed path | Reused owner |
|---|---|---|
| CPB-C1 | `src/domain/playbook-pack.ts` | Pattern of `public/local-first/sme-business-pack-core.js`: one registry and one schema set reused by every adapter |
| CPB-C2 | `src/domain/playbook-evaluator.ts` | Sits beside the existing pure policies in `src/domain/` |
| CPB-C3 | `src/domain/playbook-record.ts` | `src/shared/digest.ts` |
| CPB-C4 | `config/capability-token-map.json`, one added field | `src/invocation/capability-map.ts` |
| CPB-C5 | One call in each of `src/edge/client/storefront-actions.ts`, `src/core/theme-deployment.ts` | The handlers keep their guards |
| CPB-C6 | The existing tool listing in `src/edge/mcp.ts` and the browser tool registration | `src/invocation/capability-map.ts` |
| Fixtures | `test/fixtures/playbook/[sector].json` | Three sectors: the two admitted routing categories, `flight` and `shopping`, and one services offer |

**Check bindings**

| Check id | Command | Joins |
|---|---|---|
| `pack-contract`, `evaluator-kinds`, `decision-record`, `sector-fixtures` | `npm run test:domain`, new files `test/domain/playbook-*.test.ts` | `check:implementation` |
| `operation-classes` | `node --test test/domain/playbook-classes.test.ts` | `npm run test:domain` and existing invocation checks |
| `discovery-switches` | Deferred until CPB-Q2 | Planned |
| `apply-recheck` | Deferred until CPB-Q3 and CPB-Q6. The existing theme-review test covers the native refusal with an observer. | Planned |
| File and bundle limits | `npm run check:authored-limits`, `npm run check:bundle-size` | Existing |

**Operation classes for the 28 operations in this playbook**

| Class | Existing operations |
|---|---|
| `read` | The read rows of the capability map, such as `commerce.catalog.public.list` and `commerce.catalog.merchant.read`; browser tools `commerce.catalog.search`, `commerce.merchant.catalog`, `commerce.merchant.proposals.read` |
| `prepare` | Browser tool `commerce.offer.select` |
| `stage` | Browser tool `commerce.merchant.theme.stage` |
| `hand-off` | Browser tool `commerce.checkout.initiate`; `commerce.checkout.prepare` and `commerce.checkout.confirm` over the protocol server, which return `visual_handoff_required` and `human_confirmation_required` |
| `apply` | Operator tools `commerce.agent.register`, `commerce.agent.deregister`, `commerce.vendor.transition`, `commerce.theme.deploy`, and `commerce.authoring.claim.acquire` and `commerce.authoring.claim.release`. CPB-Q1 governs their existing operator credentials. |

## Baseline observations — reference implementation

All observations were read-only, made in the canonical checkout of `agentic-commerce-os` at `86de143` on 2026-11-30, surface: authoring. They are baseline measurements, not Evidence References for any VCC. Statuses come from a targeted read of the named files, not a full audit.

| Contract item | Status | Observation |
|---|---|---|
| CPB-N1 No agent apply | Partial | No browser tool approves, publishes or settles, and the two checkout tools on the protocol server hand off. Seven operator tools apply effects with an operator credential. |
| CPB-N2 Principal from session | Partial | The buyer session exists and settlement receipts bind a buyer-principal digest (README). On the seller side `merchantId` is a form and tool input and the operator credential stays in tab memory; no seller identity system exists. |
| CPB-N3 Labelled third-party data | Partial | Browser tools carry `untrustedContentHint: true` and bounded text readers. No size-bounded labelled envelope contract was found. |
| CPB-N4 Unknown never passes | Partial | Precedent only: the business-pack evaluator keeps `unknown` statuses and readiness is fail-closed. No rule evaluator exists. |
| CPB-N5 One record, two evaluations | Partial | Admission, offer and checkout receipts exist. No rule-state record and no pack to re-evaluate against. |
| CPB-N6 Absent when off | Partial | 22 capability rows bind actions to tokens and authorization is per action. Discovery is not driven by a pack. |
| `provenance` | Ready | `selectOffer` accepts only an offer from the current catalog; `offer_selection_required` and `offer_selection_drift` refuse otherwise. |
| `prior-read` | Partial | Staging a proposal captures the live manifest digest. Not generalized. |
| `bound` | Partial | Limits are constants: 280 characters per copy field, 65,536 bytes per manifest, 20 proposals, 128-character identifiers. No seller-set value. |
| `protected-field` | Missing | None found. |
| `source-join` | Missing | A search of `src/` for terms, refund and disclosure reads found only the terminology register. |
| `single-flight` | Ready | `checkout_already_prepared` refuses an overlapping preparation. |
| `base-match` | Ready | `theme_review_stale` is returned inside the activation transaction. |
| `approval` | Partial | A person approves in the operator view and settlement needs a signed human-presence receipt. No approval mark is bound to a rule or a pack revision. |
| Pack, loader, evaluator | Missing | None. The business-pack registry is a pattern, not a rule pack. |
| Plays | Missing | None. |
| Seller-side writes beyond storefront copy | Missing | `docs/mercur-experience-parity.md` lists catalog and inventory changes, returns and promotions as needing backend contracts. |

Count: 3 ready, 9 partial, 5 missing of 17. Operations listed: 22 capability rows plus 3 buyer-side and 3 seller-side browser tools, 28 in total.

| ID | Named check | Recorded result | Date |
|---|---|---|---|
| CPB-B1 | `git rev-parse HEAD origin/main` | Both `86de1437ed5e074242e985b8bff3de662926a25e` | 2026-11-30 |
| CPB-B2 | `npm run doctor` | Exit 1; 16 findings from one cause: the installed hook runtime differs from the one the pinned lifecycle tool expects, with 2 worktree mismatches. Remote protection and the required check report ok; 20 open pull requests observed. | 2026-11-30 |
| CPB-B3 | `npm run status` | No lanes on this device. | 2026-11-30 |
| CPB-B4 | Targeted read of the files in `source_docs` | The table above. | 2026-11-30 |
| CPB-B5 | `npm run check:implementation`, `npm run check` | Not run. | — |
| CPB-B6 | `wc -l -c` on this file | Under 600 lines and under 128,000 bytes. Diagrams CPB-D1 to CPB-D4 were not rendered; no diagram tool is installed. | 2026-11-30 |

**Risk register.**

| Risk | Likelihood | Impact | Mitigation | Owner |
|---|---|---|---|---|
| A fixture value is read as a recommended limit | medium | misuse | Fixtures are never loaded as defaults; ADR CPB-A3 | Product |
| The evaluator and a native guard give two answers | medium | confusion | Record-only first; the native guard decides; disagreement is a recorded finding | TAD |
| Rule kinds multiply | medium | the pack becomes code | Closed registry; a new kind needs an ADR and three sector fixtures | TAD |
| A native guard is reimplemented | low | duplicate-owner | Adapters report the guard's result; no second implementation | TAD |
| An agent holds an operator credential | unknown | an agent applies an effect | CPB-Q1 before Phase 4; classification makes the path visible | Product |
| This join goes stale when the product's main artifact is revised | medium | broken reference | Refresh the join at the next revision | Product |
| Readiness is overclaimed | low | unproven-claim | Local checks support the MVP table. Delivery requires independent evidence | Product |

### Record-only implementation and host contract

The catalog covers 22 Edge MCP names and six buyer and merchant WebMCP names. The verified classes total 17 reads, one preparation, one stage, three hand-offs and six apply operations. Other local-first workspaces have separate tool catalogs and fall outside this inventory.

The owner classifies `commerce.intent.route` and storefront catalog search as offer reads. A routed search calls a registered discovery provider and saves an idempotent dispatch receipt. `commerce.sync.merge` computes a response from its inputs. `commerce.authoring.claim.admit` checks an existing claim without acquiring a lease or reserving a mutation. An operator credential remains necessary on its existing MCP surface.

An offline host loads one seller document with `loadPlaybook(json, operations, {maxBytes, maxRules})`. Build the operation map with `playbookOperations(readCapabilityMap(rows))` after checking the map parsed. Use the three JSON examples under `test/fixtures/playbook/` to exercise the contract. Each source names the origin of its value. A parameter set to JSON `null` gives UNKNOWN. An invalid document throws a field-specific error. A host that observes an unavailable pack can explicitly evaluate with a null pack.

The host supplies its authenticated principal, session digest, current pack, clock, facts and append sink. Facts must match the operation and session digests and their declared time window. The evaluator visits the rules once and performs no I/O. The services fixture leaves its upper bound unset and yields REVIEW. `recordDecision` produces a canonical digest of the operation reference and payload, then appends one immutable record. A host may use `createDecisionJournal(maxRecords)` for a bounded local session. A full journal reports an error and preserves prior records. The host owns durable storage and error reporting.

Pass `createRecordOnlyObserver(host, onError)` to the storefront action factory or the prepared theme activation. Each enabled adapter evaluates the host snapshot and records the native verdict. The native guard retains authority on disagreement. Ordinary hosts do not load a fixture or activate a seller policy. Live activation and blocking at apply await CPB-Q2 and CPB-Q6. Native settlement and activation receipts keep their existing formats.

**Local evidence.** Run `node --test test/domain/playbook-*.test.ts` for CPB-V1 through CPB-V5. The tests cover all eight kinds, precedence, unknown and stale facts, digest replay, journal capacity, three sectors and exact operation coverage. Storefront and Worker tests exercise the record-only adapter at the native guard boundary. The storage compatibility projection binds the revised theme handler and retains its existing SQL and bindings. The full local domain and unit runs passed 107 and 327 tests. The two theme Worker tests passed. The largest emitted dry-run chunk was 491,947 bytes.

**Recovery.** Remove the optional observer to stop recording for that host. A protected source revert restores the previous handler and its matching storage fingerprint. Each host retains its decision journal.

**Lifecycle handoff.** The source lane uses the original draft from Commerce and the protected lifecycle repair. Gateway retains ownership of manifest resolution, host facts and offline discovery. Its local resolver and Commerce’s pinned version both returned the fixture descriptor without invoking its adapter. Record seller demand, live activation, enforcement, production delivery and any agent credential exception under their respective owner decisions.
