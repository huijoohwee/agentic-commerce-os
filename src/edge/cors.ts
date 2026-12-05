import { originAllowed } from '../shared/auth'

const ALLOWED_CORS_HEADERS = [
  'authorization',
  'content-type',
  'idempotency-key',
  'mcp-protocol-version',
  'mcp-session-id',
  'payment-signature',
  'x-a2a-extensions',
  'x-authoring-claim-id',
  'x-authoring-fence-revision',
  'x-authoring-lease-epoch',
  'x-authoring-semantic-scope',
  'x-human-confirmation-csrf',
  'x-payment',
].join(', ')

const EXPOSED_CORS_HEADERS = [
  'payment-required',
  'payment-response',
  'x-a2a-extensions',
  'x-payment-response',
  'x-request-id',
].join(', ')

export function preflightResponse(
  request: Request,
  allowedOriginsJson: string,
  requestId: string,
): Response {
  const origin = request.headers.get('origin') ?? ''
  const response = new Response(null, { status: 204 })
  if (origin && originAllowed(request, allowedOriginsJson)) {
    response.headers.set('access-control-allow-origin', origin)
    response.headers.set('access-control-allow-credentials', 'true')
    response.headers.set('vary', 'origin')
    response.headers.set('access-control-allow-methods', 'GET, POST, DELETE, OPTIONS')
    response.headers.set('access-control-allow-headers', ALLOWED_CORS_HEADERS)
    response.headers.set('access-control-expose-headers', EXPOSED_CORS_HEADERS)
    response.headers.set('access-control-max-age', '600')
  }
  return finalizeCorsResponse(response, requestId, request, allowedOriginsJson)
}

export function finalizeCorsResponse(
  response: Response,
  requestId: string,
  request: Request,
  allowedOriginsJson: string,
): Response {
  const headers = new Headers(response.headers)
  headers.set('x-request-id', requestId)
  headers.set('x-content-type-options', 'nosniff')
  const origin = request.headers.get('origin')
  if (origin && originAllowed(request, allowedOriginsJson)) {
    headers.set('access-control-allow-origin', origin)
    headers.set('access-control-allow-credentials', 'true')
    headers.set('access-control-expose-headers', EXPOSED_CORS_HEADERS)
    headers.append('vary', 'origin')
  }
  return new Response(response.body, { status: response.status, headers })
}
