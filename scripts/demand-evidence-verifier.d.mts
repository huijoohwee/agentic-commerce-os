import type { KeyObject } from 'node:crypto'

export function paymentAttestationMessage(
  verifierId: string,
  receipt: Record<string, unknown>,
  context: Record<string, unknown>,
  payment: Record<string, unknown>,
): Buffer

export function createDemandEvidenceVerifier(options: Readonly<{
  verifierId: string
  publicKey: KeyObject | string | Buffer
  readPaymentAttestation: (receipt: unknown, context: unknown) => Record<string, unknown>
  readDemandEvidence: () => Record<string, unknown>
}>): (receipt: unknown, context: unknown) => Readonly<{
  verified: boolean
  verifier: string
  receipt: string
}>
