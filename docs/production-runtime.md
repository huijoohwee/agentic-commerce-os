# Production runtime contract

## Agentic Design System static route — `DESIGN-SYSTEM-ROUTE-01@0.1.0`

`agentic-commerce-os` owns `https://airvio.co/agentic-design-system*` and proxies only
read-only requests to the dedicated Free Pages project `agentic-design-system`. The canonical
content URL is `https://airvio.co/agentic-design-system/`; the slashless URL redirects with 308.
The public snapshot holds only the files that the pinned page names, with the exact hashes in
[`config/design-system-static-release.json`](../config/design-system-static-release.json).
The edge path has no storage bindings, forwards no cookies or authorization headers, and fails
closed on invalid configuration, unsupported methods, redirecting origins, or origin errors.

Cloudflare's Workers Free daily request cap is 100,000. The Production route readback must prove
`request_limit_fail_open: false`; an absent quota-mode field is not a pass. Check Free plan and
billable usage before each Production run. The route release uses no paid plan, add-on, overage,
database, KV, R2 or telemetry. Keep the exact Pages deployment and Worker version baseline with
the deployment receipt. See [the route release plan](prd-tad-adr-mvp-gtm-design-system-route.md)
for the Dev/Production steps and rollback boundary.

See [Commerce and Graph runtime composition](commerce-graph-runtime.md) for the
canonical URLs, canvas reuse, shared verification setup, and current live gaps.

## Current local-first release profile

The operator's 2026-09-11 scope decision selects the free local-first MVP in the
[1.1.0 sprint amendment](prd-tad-adr-mvp-gtm-20260909T1320Z-solopreneur-mvp-gtm.md).
`wrangler.local-first.jsonc` serves browser-only offer drafts, JSON backup/transfer,
offline loading and explicit Graph navigation through the existing Commerce route.
Native human-operated test checkout, session-bound listing fulfillment and bounded read-only workspace tools extend this profile. Real payments and full-provider commerce remain deferred.
The profile requires no core/sandbox/provider service, human-presence signer or remote draft database; configured listing fulfillment uses its pinned authenticated device-session host.
It does not claim any of the full platform's 100 independent task verdicts or a payment result.

Run `npm run check:local-first` and `node scripts/local-first-release/artifact.mjs`.
The protected source Integration Gate includes the local-first unit and browser checks. The separate
`Local-first Production Release` workflow verifies the exact current main, builds
asset identity, and repeats the real browser checks before production approval.
Its `mirror_sha` input identifies one merged `huijoohwee/huijoohwee` main commit.
The verifier checks that the mirror manifest names the same Commerce source SHA and
tree as `candidate_sha`, and that each mirrored file matches the source allowlist
and bytes. Preparation and the protected release job repeat this check against the
same mirror commit. The mirror publisher only opens a reviewable content PR; this
Commerce workflow remains the sole Worker deployment, route, and rollback owner.
The Storage Management subtree keeps its separate source and static-release owner.
The scoped local-first owner self-review exception began with the 2026-09-11 MVP; the release verifier binds the current permitted sandbox profile and exact artifact.
Required production approval and the main-only environment branch policy remain enabled.
The local-first verifier observes the actual GitHub run and approval, requires the repository
owner to initiate and approve the first attempt, and binds a distinct profile receipt to the
exact source and artifact. Other actors, workflows, profiles and reruns are rejected.
The full Commerce verifier still requires `prevent_self_review: true`; while the environment
allows owner self-review, full-provider releases fail closed. Restore that policy before
resuming the deferred full profile. The approved MVP job verifies provider state and deploys
the local-first Worker with explicit sandbox and fulfillment bindings. Bootstrap verifies the private Worker before binding the exact route;
an existing local-first route activates on deployment. The job
retains a sealed completion only after live browser and version/route checks pass.
Fulfillment releases require rollback rehearsal before any deployment effect: the workflow defaults
the selection to true and rejects false/missing selection for a configured host. Its actual browser
listing must survive the retained reader and exact candidate restoration. Completion v3 binds
`rollbackProofDigest`; older v2 receipts remain historical evidence, not a current recovery guarantee.

`/readyz` reports `readinessScope: configured-capabilities` and fulfillment `ready`, `disabled` or
`unavailable`. It reuses the authenticated host identity probe with a 3-second bound and request
cancellation. A configured host failure returns 503 even when checkout remains sandbox-configured.
No host configuration returns disabled explicitly; this is not full commerce readiness. The same
observation is available through the read-only workspace environment tool. Neither observation
creates a session, job or model call, and it proves no completed fulfillment or payment.
The environment UI shows a degraded host separately from checkout configuration.

On 2026-10-04, the existing VM/model/host and connector were restored with retained data and limits.
Verified tunnel v3 preserves both pinned 5192 paths and replaces only the stale 5191 fallback with
HTTP 404. Native public probes returned host/session 200 and unknown-path 404. No new resource,
DNS/credential change or model job was part of that repair; before/after checks retain the API's
non-atomic configuration limitation. Protected [release 37214188137](https://github.com/huijoohwee/agentic-commerce-os/actions/runs/37214188137)
then completed for source `cb06ee94bcb484d8b62ab48de633a367bb868846`, including actual-listing rollback
and exact candidate restoration. [RR-D10](prd-tad-adr-mvp-gtm-edge-commerce-agent.md#rr-d10--production-readiness-recovery-reference-implementation)
owns the source/artifact/v3 completion identities. Availability remains device-session; device sleep
or process loss interrupts fulfillment. Full-profile independent evaluation and provider gates remain open.
An ambiguous mutation is preserved rather than replayed; an exactly observed failed
bootstrap can remove its own new route while retaining the uploaded Worker.

The local-first responses use `Cache-Control: no-store, no-transform` to preserve the
authored HTML and prevent automatic CDN script injection. Browser verification keeps
the same-origin GET-only requirement and retains request diagnostics on failure.
Before browser checks, public readiness may converge for at most 45 seconds to the
exact candidate and active Worker version. Only unavailable (404/503), transport,
or stale local-first identity observations are retried; authorization errors and
invalid successful responses fail immediately. Every HTTP status, content type,
body digest and observed identity is retained, including on failure. This bounded
read never repeats deployment or route writes.
The complete authored asset set must also match its source hashes, MIME types,
candidate headers and response-integrity policy for 15 seconds before a live
browser opens. Parallel GET observations use fresh connections, have a 60-second
deadline, and reset the stability window on an unavailable or stale asset. A
valid readiness response alone cannot admit an incomplete static module graph.
Browser responses, errors and failure-page state are retained for every context.
After a restored bootstrap, `retained_baseline` can select the exact prior deployment,
version, source and failed run IDs. Preparation verifies the authenticated failed run
and its successful owner-approval step; deployment rechecks the exact provider identity,
asset-only bindings and absent route before replacing that retained version. This input
is an expected-state assertion, not proof of provider state. A changed baseline fails closed.

### Runtime hardening candidate — 2026-10-05

The next source candidate coalesces authenticated host readiness checks into one
fresh verification, with four waiters and a 15-second deadline. Cancellation is
isolated per caller; no prior healthy result is cached. Inference still verifies
its own current artifacts. This bounds concurrent probe amplification; it does
not provide a host-wide buyer admission quota or an abuse-prevention service.
The listing CLI emits bounded, redacted operational counts to stderr (60 events
per minute, with backpressure suppression). Device-session availability and
operator recovery remain explicit; logs do not establish unattended availability.
See [durable fulfillment](durable-fulfillment.md) for settled-record retention and
stopped-host recovery, and [dependency security](production-dependency-security.md)
for the patched lockfile. These changes require a newly pinned host, protected
release and exact runtime readback; the previous deployment receipt remains historical.
The existing payment account and test price are retained. Live account/price
verification, a separately authorized live profile and buyer payment/recovery
evidence are still required before a real-money readiness claim.

All subsequent sections describe the deferred **full Commerce** runtime. Their
provider, payment and independent-evaluator conditions still apply to that profile.

## Readiness result

This repository is a fail-closed production candidate, not a currently verified
Production runtime. It implements a private commerce ingress and coordination
layer for the committed v0.3.0 baseline of
`agentic-graph-agentic-commerce-platform-prd-tad-adr-mvp-gtm.md`; it does not relocate the
authoritative graph, payment, or settlement runtime from its owning repository.
Production readiness requires the source, administration, dependency, consumer,
deployment, live-probe, and externally authorized rollback evidence listed below.

### Authenticated Production release controller

The manual Production workflow separates credentialless verification from the
protected mutation job. Both jobs are bound to one exact protected-main
candidate. The mutation job additionally requires a first-attempt-only,
run-bound GitHub approval by one non-bot `User`; the `production` environment
must expose a required-reviewer rule with `prevent_self_review: true`. The
controller records the approval observation as `observedAt`; it does not invent
an approval timestamp that GitHub's workflow-run approvals API does not return.
It rechecks clean remote `main` after approval at the final pre-mutation
boundary.

The verification job runs the locked implementation checks, validates the
static Production topology, and builds minified sandbox, core, and edge bundles
with fixed Wrangler `--dry-run` arguments. Every emitted JavaScript chunk must
be below 500,000 bytes. That job receives no Cloudflare credential. Only the
environment-protected release job receives the exact account, provider,
admission, Worker-secret, provider-evidence, and route-authority inputs needed
by the controller.

The controller supports `bootstrap`, `steady-state`, and authenticated
`recovery`. Bootstrap requires all three Worker baselines to be absent and a fresh,
authenticated device-host probe to pass. Worker-list CLI errors count as absence only
after an authenticated exact-name API read returns HTTP 404 with code 10007;
permission, network and ambiguous failures remain blocking. Steady state requires a separately
authenticated prior deployment receipt whose exact Worker versions are
still active. Recovery requires a separately authenticated preserve-required
receipt and accepts only its predecessor-or-candidate state. Core and edge are
uploaded inactive and fully read back before activation. The private sandbox relay Worker
transition is immediate and non-transactional, so the controller
records that boundary explicitly, rechecks the active three-Worker tuple before
each later activation, and returns a typed preserve-required artifact for every
ambiguous or partial transition. It never describes a forward-only recovery as
rollback.

Source support does not authorize a live release by itself. A run still needs
protected GitHub authority, operator-owned secrets and provider evidence, an
exact route-authority artifact, and a currently valid predecessor or recovery
artifact when the selected mode requires one. Without them the controller
fails before mutation; this repository does not manufacture those inputs.

Before dispatching a release, run `node scripts/production-release/run-production-release.ts preflight`
in the operator's configured environment. The existing release entrypoint validates all 18 common
configuration inputs using the same readers as execution and reports names and missing/invalid/valid
status only. All-zero account, admission revision/digest, and provider revision/receipt sentinels are
invalid; the admission and provider runtime readers enforce the same identity rule. Leading-zero
nonzero identities remain valid shapes. It exits nonzero for incomplete configuration. It performs no Git, network, deployment,
secret write, or evaluator execution. Valid shape does not authenticate a credential, provider pin,
human-presence issuer, route, approval, or deployed runtime. Mode-specific predecessor/recovery proof
still belongs to the authenticated release path. Demand validation remains a separate pending commercial
activity and does not block this technical setup check.

Dev is an entirely local four-Worker topology: the edge, core, bounded sandbox,
and `agentic-commerce-provider-dev` demo fixture run in one Wrangler session.
The fixture supplies deterministic MCP, checkout, and marketplace contracts
with a deliberately small `1/1/1` invocation catalogue. It is demo-only,
requires no remote Cloudflare resource, and is not evidence that any Staging or
Production provider is present or ready.

`npm run test:e2e:dev` exercises this topology with an empty, isolated registry
and the existing demo provider. It requires a running local Docker engine and
the pinned sandbox image. The browser prepares and visually confirms a checkout
through the actual edge/core bindings; acceptance checks the resulting settlement
receipt and one derived markup record. It does not intercept checkout responses
or establish real-payment, trusted Production human-presence, or deployment proof.
The same test runs after the browser surface checks in `npm run test:browser`
and the source Integration Gate. Both suites reuse one real four-Worker runtime,
with separate deadlines and trace directories. The paid-loop test checks the
initial empty registry and revenue to detect any earlier fixture pollution.

The pinned Wrangler removes sibling native image tags for identical images.
Full native browser runs and Dev-only runs therefore serialize per daemon and
user, including native shutdown and exact owned-container cleanup. Waiting uses
the existing 600-second startup budget and responds to interruption. The direct
standalone component configuration remains separate. The runner reuses the pinned native
identity-bound lock and retains its lock and private ownership receipt if cleanup
is uncertain. It never steals an existing lock or prunes another run's resources.

The implementation is bound to the committed PRD at source repository revision
`1acbbcc3b06534f9712f5b05b781010f749fa842`. Uncommitted later edits and the
in-flight product rename are not release inputs. New repository-owned contracts
use `commerce.*`. Exact existing external Worker and MCP names remain only where
the owning service currently requires them; this repository does not add aliases
or downstream remapping for either product name.

## Ownership boundary

| Owner | Runtime responsibility |
|---|---|
| Agentic Canvas OS | Authoritative agent definition/admission receipts plus canonical invocation grammar, catalogue, and routing document revisions for `/`, `@`, and `#` tokens |
| `agentic-graph` | Projection of that invocation catalogue through MCP; authoritative graph, Guardrail Gate, human-confirmed issuance, vendor D1, bundle commit, money ledger, same-transaction vendor split, settlement verification, and payout dispatch |
| Commerce core | Registration, deterministic selection and dispatch fences, invocation-pin verification, checkout/offer observation, derived markup, theme activation, and authoring claims |
| Commerce edge | Public Storefront Console and catalog plus session-, agent-, and operator-authorized facades over the private core |
| Release workflow | Protected exact-candidate verifier and authenticated bootstrap, steady-state, or forward-recovery controller; it emits typed deployment or preserve-required evidence |
| Sandbox Executor | Private device-host relay Worker included in the three-Worker release tuple; it has no public route or independent release authority |

The core runs six SQLite-backed Durable Object classes:

- `AgentRegistry` requires at least one verified active `flight` agent and one
  verified active `shopping` agent before source readiness passes. Multiple
  agents may share a category; their definition, allowlist, content hash,
  selection attributes, and invocation proof remain receipt-bound.
- `IntentRoute` persists one routing/dispatch decision and idempotency key per
  intent before calling the deterministically selected discovery MCP tool. It
  permits at most one declared fallback and does not automatically replay an
  unknown result.
- `CheckoutSession` persists the upstream guardrail evidence and a one-use
  confirmation challenge, observes held-offer changes on an alarm, invalidates
  stale confirmation, and records an externally signed exact-fact
  human-presence receipt before asking the owning
  `agentic-graph` service to execute. It is not the issuer or money authority.
- `RevenueLedger` idempotently records the integer, half-up markup derived after
  a settlement. Its v2 deferred outbox pins the validated applied rate before
  recovery, so later configuration changes cannot reprice a settled transaction.
  It is a platform projection, never a second authoritative money ledger, and
  an append failure does not reverse settlement.
- `ThemeDeployment` stores one current validated manifest per merchant only
  after scope and asset checks succeed; a failed build preserves the prior
  activation.
- `AuthoringClaim` holds one lease- and fence-bound writer per semantic scope and
  refuses stale, overlapping, expired, or mutation-reserved authority. Every
  operator path rechecks after slow preparation; target Durable Objects commit
  their epoch/sequence high-water mark and terminal outcome journal atomically
  with the mutation. Exact retries resume the stable operation, older
  same-lease replays are stale, and providers must validate and echo the full
  permit. Expiry never clears an unresolved provider outcome; it remains
  `reconciliation_required` until exact terminal evidence is available.

The deployed core proxies vendor and settlement runtime operations to
`agentic-graph`. This repository deliberately contains no authoritative vendor
lifecycle store, payment mutation, split projection, payout path, second vendor
database, or parallel money ledger.

This repository declares no D1 database, KV namespace, R2 bucket, or Queue. Its
core state is the six Durable Objects above. The separate Sandbox Executor
uses isolated Podman execution on the operator device. In Production its relay is a
private Service Binding and a separately proven member of the release tuple;
it has no public route. `agentic-graph` remains the sole owner of vendor D1,
authoritative bundle and money-ledger writes, same-transaction split persistence,
and payout coordination.

## Private Cloudflare topology

Production deploys three Workers in one Cloudflare account:

1. `agentic-commerce-sandbox-production` has `workers.dev` and preview URLs
   disabled. It relays bounded requests to the authenticated device host and is
   reachable only through the core Service Binding. Production and Staging declare
   no Cloudflare Container or Sandbox Durable Object.
2. `agentic-commerce-core-production` has `workers.dev` and preview URLs
   disabled. It is reachable only through Service Bindings and binds the six
   Durable Objects plus the authoritative ACOS admission, external MCP,
   commerce, marketplace, and sandbox services.
3. `agentic-commerce-edge-production` also has `workers.dev` and preview URLs
   disabled and binds the core by service name. Its configuration declares
   exactly one prefix route, `airvio.co/agentic-commerce-os*`. The edge strips
   only that exact prefix before routing the Storefront Console, scoped assets,
   catalog, session, checkout, MCP, WebMCP, liveness, and readiness paths. It
   rejects lookalike prefixes and does not expose either private Worker directly.
   Serving the prefix is not yet live-verified, so the Delivery boundary remains
   closed.

A Cloudflare Service Binding selects a service, not an immutable Worker version.
Both direct readiness contracts therefore return their sanitized
`CF_VERSION_METADATA`. Source-ready core state may remain 503 solely because
route-live state is unknown. The exact Production HTML request accepts only that
typed condition, obtains a matching core liveness identity through the Service
Binding, and emits no-store readiness/candidate/edge-version/core-version
headers. The release controller requires those IDs and tags to equal the sole
100-percent Cloudflare deployments and exact candidate. These checks
detect drift or a misrouted consumer; Cloudflare account policy must still
prevent deployment outside this controller.

The Production config contains deliberately invalid release placeholders. The
release workflow must inject the same lowercase 40-hex
`RELEASE_CANDIDATE_SHA` and candidate digest into all three Workers. A direct
Production deploy that omits either override cannot pass readiness.

## Device execution release evidence

The protected environment provides `EXECUTION_HOST_PINS_JSON` with exactly
`origin`, `bundleSha256` and `imageId`, and the separate
`EXECUTION_HOST_BEARER_TOKEN` secret. The relay validates an HTTPS origin and
immutable nonzero SHA-256 pins. It forwards neither browser nor operator tokens.
Every request carries both host pins; host contract
`commerce.local-execution-host/v2` rejects a changed bundle or image before
creating an executor. Redirects, cached probes, older host contracts and malformed
responses fail closed. Requests are bounded and execution is never retried automatically.

The controller proves the host before mutation, before later activation, and
again after live-route verification. Deployment receipt v3 binds the latest
`commerce-device-execution-host-proof/v1`, candidate, human authorization, host
origin, bundle and image. Receipt v3 does not accept historical paid-container
receipts as device-host proof. Partial activation produces a preserve-required
receipt; host or storage rollback remains unproven. Changing the host can make
an older relay unavailable until a matching authorized release completes.

Current availability is `device-session`: the Mac, Podman, host process and
connector must be running. An authenticated tunnel is transport evidence;
provider, trust, protected deployment and live checkout remain separate checks.
The independent always-on Free/FOSS host remains roadmap work.

## Invocation reuse

The runtime does not maintain a second Production invocation dictionary. In
Staging and Production, the core hydrates the complete Agentic Canvas OS
document projection from the current `agentic-graph` MCP service, verifies the
configured source revision, catalogue digest, routing schema, routing digest,
and full `142/142/136` command/semantic/binding counts, then resolves the
required `/tool.route`, `#mcp`, and `@mcp-gateway` tokens. The local Dev provider
implements the same transport and token contracts with its `1/1/1` fixture.
Registration and readiness fail when the pins for the active lane, a required
token, or a registered discovery tool differ from that lane's provider.

`config/capability-token-map.json` projects every local capability action onto
that same three-token tuple and its MCP tool. It is not a second registry and
defines no alias. Agent actions are served at `/mcp`; operator actions are served
at `/mcp/operator` under the separate operator bearer and current authoring
claim. Authenticated backend MCP retains `commerce.checkout.confirm`, but that
tool and direct agent HTTP confirmation return `human_confirmation_required`
without forwarding settlement. Only the same-origin visual
`/v1/human/checkouts/{id}/confirm` route validates its session, CSRF value,
one-use challenge, and provider-neutral Ed25519 presence receipt before
forwarding settlement. The receipt binds the shopper principal, session nonce,
checkout, amount, currency, exact HTTPS relying-party origin, stable checkout
audience, and complete changed-offer blocker set. Shopper-session and WebMCP
tools remain limited to reads and checkout preparation.

This preserves one invocation source of truth while allowing another repository
to host the commerce runtime. The current external MCP tool and path remain
provider-owned contracts; a future owning-repository rename must update the
provider and the pinned consumer together, with a new receipt.

## Release controller

Repository `deploy:production:*` package entrypoints remain credentialless local
guards; they cannot bypass the protected workflow. Production mutation is owned
by `scripts/production-release/run-production-release.ts`, invoked only from the
environment-protected job after immutable source, bundle, human-authorization,
operator-pin, prior-artifact, and route-authority checks.

The controller uploads core and edge as inactive versions, validates their exact
configuration and secret-name surfaces, deploys and proves the immediate
sandbox/container transition, then performs active-tuple compare-and-swap checks
before activating core and edge in order. Bootstrap alone may create the exact
prefix route; steady state requires the same route identity. A successful run
must read back all three version proofs, the container rollout, the exact route,
and the public prefix boundaries before it can construct a deployment receipt.
Any failure after possible mutation constructs a bounded preserve-required
receipt and leaves state for an explicitly authenticated forward recovery.

`.github/workflows/ci.yml` installs the committed lockfile, checks the external
evidence contract, and runs the bounded source-and-bundle checks for pull
requests and merge-queue candidates. On `main` it skips those checks only when
Git shows the exact tree the merged pull request already tested and GitHub
records that gate as passed within a day; any doubt runs them again. A release
never relies on that run, because the release workflows verify their own
candidate. Repository rules must require its
`Integration Gate` check and forbid direct pushes to `main`. Terminal task
verdict evaluation remains separate and fail-closed: no current verdict set is
checked in. The portable task snapshot now maps task-level evidence-contract
and implementation closure to their non-recursive checks, closing the prior
aggregate self-reference without skipping or synthesizing external evidence.

The workflow has two dispatch inputs: `mode` and the exact lowercase 40-hex
candidate at protected `main`. Prior or recovery authority is read from protected
environment variables, and mutation credentials are read only from protected
environment secrets. Workflow inputs cannot carry either. Dry-run bundle proofs
remain local evidence; the controller separately reads back remote versions,
container state, and route behavior.

`docs/do-storage-compatibility.json` binds the Wrangler migration/class
contract, complete Durable Object persistence sources, reviewed dependencies,
and normalized DDL. That manifest is implementation evidence, not rollback
authority. The controller binds the current manifest revision into its candidate
identity and exact remote version proofs; a future incompatible storage change
must still fail closed before release.

The direct-Worker `/readyz` handler remains a non-mutating diagnostic for source
and provider convergence. The public prefix is
`https://airvio.co/agentic-commerce-os`; only an authenticated protected run may
use its typed responses and headers as post-deployment proof.

## Rollback contract

No rollback command exists in the active workflow or package entrypoints.
Retaining prior version IDs is not rollback authority: Durable Object storage,
external transactions, mixed core/edge intervals, container rollouts, and late
concurrent writes make a blind reversal unsafe. Unknown or partial state emits a
preserve-required artifact; the supported recovery path moves forward only after
that artifact is independently authenticated and the observed state is still
one of its exact predecessor-or-candidate tuples.

## Required external configuration

GitHub administrators must:

1. protect `main`, require pull requests and `Integration Gate`, and prevent
   direct or bypass pushes outside the repository-owned lifecycle;
2. create the `production` environment, restrict it to protected `main`, and add
   `prevent_self_review: true` plus at least one direct configured `User`
   reviewer. The approving user ID must equal a configured reviewer ID; team-only
   authorization is unsupported until membership is independently proved; and
3. configure Cloudflare credentials, runtime secrets, provider pins, route
   authority, and prior/recovery artifacts only on the protected environment.
   They must remain unavailable to pull requests and the credentialless verify
   job, and must never be accepted as workflow-dispatch inputs.

Cloudflare operators must:

1. provision the sandbox, core, and edge services in the intended account,
   authorize the reviewed Sandbox and six-class core Durable Object migration
   chains, keep sandbox and core private, and bind them only through the declared
   Service Bindings;
2. configure distinct, non-placeholder `MCP_BEARER_TOKEN`,
   `OPERATOR_BEARER_TOKEN`, and `STOREFRONT_SESSION_SECRET` secrets on the edge
   Worker. Generate each with a cryptographically secure secret generator; do
   not record a value in repository files or workflow inputs;
3. configure distinct `DISCOVERY_PROVIDER_BEARER_TOKEN`,
   `AGENTIC_OS_ADMISSION_AUTH_SECRET`, `CHECKOUT_PROVIDER_AUTH_SECRET`, and
   `MARKETPLACE_PROVIDER_AUTH_SECRET` values on the core Worker. The discovery
   token must match the `agentic-graph` MCP runtime's corresponding bearer;
   none may enter repository files, workflow inputs, operational evidence
   digests, or receipts;
4. provision and restrict the ACOS admission, external MCP, commerce, and
   marketplace service bindings expected by the core, replace all invalid
   Production evidence placeholders with reviewed immutable ACOS/provider pins,
   and install the reviewed human-presence trust anchor only in the edge runtime;
5. reserve the declared `https://airvio.co/agentic-commerce-os*` prefix for the
   protected controller and its typed post-deployment proof; and
6. prohibit out-of-controller changes to all three commerce Workers and the
   route, and retain authenticated predecessor and preserve artifacts.

`config/production-core-services.json` is the repository-owned SSOT for the five
Production core Service Binding targets. It is bounded, exact-key, canonical
JSON; the release contract consumes it directly and `CandidateIdentity` includes
its byte digest. `wrangler.core.jsonc` must match it exactly. Duplicate keys or
bindings, extra keys, noncanonical bytes, and sequence or manifest/config drift fail
closed before release mutation.

`agentic-graph` operators must provide the live provider contracts the core calls:

- the Agentic Canvas OS document-projection MCP and invocation tool;
- readiness for the commerce and marketplace services;
- checkout prepare, confirm, and idempotency-key status endpoints with exact
  discovery, guardrail, and settlement receipts that preserve
  guardrail-before-confirmation-before-issuance ordering;
- vendor list and authenticated lifecycle transition endpoints; and
- settlement readback backed by the single authoritative ledger and
  same-transaction split projection; and
- immutable runtime-evidence receipts proving the complete checkout and
  marketplace required check sets for the bound provider versions; additional
  named passing checks may be present.

Agentic Canvas OS operators must expose the private admission endpoint used by
`ACOS_ADMISSION`, returning an exact active `agentic-os-adapter-registration/v2`
receipt for the four authoritative registration inputs.

## Exact remaining blockers

`npm run check:evidence` retains its failing exit and original error code when runtime context is
missing or invalid. Its `setup` observation reports all four named input bindings together, the
source-owned baseline's enrolled issuer count, and unsupported lifecycle tooling when an explicit
`--agentic-canvas-os-root=` is supplied. It exposes no input values, loads no trust-anchor contents,
and imports or runs no executor. These are facts about the diagnostic, not prior context loading.
An empty diagnostic blocker list does not establish trusted context
or readiness; the original context validation and independent evidence checks remain required.

Provisioning starts with actual independent evaluator public issuer metadata enrolled through
protected review of `docs/verification-baseline.json`. Its current empty issuer set cannot match any
valid trust anchor. After enrollment, that evaluator supplies an external anchor bound to the resulting
baseline digest, its issuer policy, the exact Git binary digest, and an attested artifact sink, plus
the isolated executor and signed dispatch/artifact evidence. Do not manufacture these inputs from
candidate code or reuse fixture signers as independent authority.

Task 1.1 still requires Canvas `worktree:lifecycle:check`, which current Canvas no longer exposes.
Its task contract and evaluator binding need a protected migration to an equivalent source owner
verifier of live claim, lease, fence, and runtime identity. `doctor`, `observe`, and `check:adlc`
do not prove those assertions. This diagnostic exposes the mismatch without changing the task's
requirements, enrolling an issuer, or creating an independent evaluator.

The current lane cannot truthfully claim Production delivery because:

- the terminal evidence gate still lacks all 100 independently issued verdicts,
  so source integration does not imply runtime or Production readiness;
- no external evaluator currently supplies the pinned dispatch trust anchor,
  isolated check executor, signed performer artifacts, or attested exclusive
  stable artifact sink required before an evidence command may launch
  candidate-controlled code;
- the production Merge Agent is fail-closed with all subprocess observation,
  candidate check execution, and automatic mutation disabled until an external
  default-deny runner can protect operator authority and host files;
- protected-main source integration does not establish the separate Production
  environment reviewer configuration or candidate-bound release approval;
- no current committed receipt proves that the commerce Production Workers,
  configured providers, or declared delivery path exist and match this exact
  candidate;
- no authenticated bootstrap receipt proves an active sandbox/core/edge tuple,
  container rollout, exact remote migration identity, or prefix route;
- the three edge Worker secrets, four core authentication secrets, reviewed ACOS
  and provider pins, Production Durable Object migrations, and exact HTTPS
  prefix proof are not applied or verified;
- the operator-owned x402 payee and the owning `agentic-graph` money-path
  deployment evidence are not observed;
- a new registry is empty, while readiness requires at least one verified active
  `flight` agent and one verified active `shopping` agent with live MCP discovery
  tools;
- the `agentic-canvas-os` and `agentic-graph` source candidates expose the private
  admission, checkout, status, vendor, and settlement evidence contracts, but
  reviewed immutable provider revisions, deployed evidence pins, and matching
  delivery VCC receipts remain absent; and
- no authorized external transition has sealed the exact candidate, remote
  Worker identities, storage compatibility, live versions, and route response.

Until all conditions close, the source candidate can be production-release
capable while the correct Delivery status remains **blocked / fail-closed**, not
deployed. The public surface and authenticated controller exist in source and
configuration; serving them on the declared Cloudflare prefix remains unproved.
The delivered rung remains undocumented until the owning `agentic-graph` money
path and this control plane both have separate protected deployment and
live-readback receipts.
