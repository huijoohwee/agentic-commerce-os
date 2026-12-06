# Protocol interoperability boundary

Commerce OS uses Gateway as the protocol adapter owner. Gateway's version-pinned UCP and ACP modules build offline request descriptors and project native responses. Commerce OS remains the owner of its existing catalog, offer, checkout, browser confirmation, and settlement boundaries.

## Ownership and mapping

1. Configure a merchant identity and an explicit mapping from that merchant's native item identifiers to Commerce's existing offers before routing any item.
2. Preserve the Gateway descriptor's protocol version and immutable spec pin, native resource ID and status, canonical JSON value digest, and loss report as provenance. These fields help reconcile the merchant interaction; they do not validate merchant ownership, prove response authenticity, update a Commerce order, or grant payment authority.
3. Route a mapped offer through the existing Commerce actions and checkout preparation contract. Keep backend MCP and agent HTTP confirmation blocked with `human_confirmation_required`.
4. A handoff URL may reach a visual checkout only when the browser binds it to the configured merchant origin, shows the destination, and requires an explicit human click. Only Commerce's existing same-origin visual confirmation and signed exact-fact presence receipt can reach the settlement provider.
5. Keep pricing and order state with their current providers. RevenueLedger remains derived markup; it is not a second payment or settlement ledger.

Gateway currently builds UCP descriptors only from caller-supplied profile bytes and the profile-declared REST endpoint. ACP descriptors require an explicit merchant HTTPS endpoint and the released `2026-04-17` API version. Neither adapter sends a request, supplies credentials, completes checkout, or confirms payment. A canonical JSON value digest binds the projection to parsed response data. It does not bind raw wire bytes, act as a signature, or prove ownership.

## Runtime status

The Commerce checkout and public MCP schemas do not change. Commerce now pins its existing Gateway dependency to published revision `8196c3edc84e742aa03e3a91a12540c8a80eb2e0`, which contains the UCP/ACP modules; no provider-specific tool, route, state machine, database, or payment method is added. No Commerce route calls these modules yet, so checkout behavior remains unchanged.

A runtime consumer still needs a merchant-specific mapping and must preserve the existing checkout receipt and confirmation fences. This keeps the two repository owners independent and pins Commerce to a published Gateway commit rather than an unpublished lane branch.

## Boundaries for later protocols

Implement each future protocol in its own Gateway adapter behind the same offline descriptor and projection boundary. Do not fold x402 resource payments, AP2 authorization evidence, A2A tasks, or Beckn asynchronous callbacks into checkout status. A concrete merchant use case, released source pin, owner, loss policy, and `$0` runtime plan are required before adding another adapter or Commerce action.
