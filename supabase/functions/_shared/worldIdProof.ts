// What verify-worldid believes about a World ID proof. The proof object is sent by the browser, so nothing
// in it counts until the Developer Portal has checked it. Pure, no imports.

// Credentials that count as a verified borrower: Orb (Proof of Human) and a passport added in
// World App. Anything else World ID can prove (selfie check, mnc, ...) is weaker and rejected.
type Credential = 'orb' | 'passport'
const ACCEPTED_SCHEMA_IDS: Record<string, Credential> = { '1': 'orb', '9303': 'passport' }
const ACCEPTED_IDENTIFIERS: Record<string, Credential> = { proof_of_human: 'orb', orb: 'orb', passport: 'passport' }

const own = (map: Record<string, Credential>, key: string): Credential | undefined =>
  Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined

export type CredentialCheck =
  | { ok: true; credential: Credential | 'unknown'; nullifier?: string; item?: Record<string, unknown> }
  | { ok: false; identifiers: string[] }

export const checkCredential = (proof: Record<string, unknown>): CredentialCheck => {
  const responses = Array.isArray(proof.responses)
    ? (proof.responses.filter((item) => item && typeof item === 'object') as Record<string, unknown>[])
    : []
  // No per-credential responses to inspect (unexpected for World ID 4): let the Developer Portal decide.
  if (responses.length === 0) return { ok: true, credential: 'unknown' }

  // World ID 3.0 items have no issuer_schema_id, so one found there was added by the sender.
  const legacy = proof.protocol_version === '3.0'
  for (const item of responses) {
    const schemaId = legacy ? undefined : (item.issuer_schema_id ?? undefined)
    const credential =
      schemaId !== undefined
        ? // World ID sends a number. Anything else is not read as one, and never falls back to the name.
          typeof schemaId === 'number'
          ? own(ACCEPTED_SCHEMA_IDS, String(schemaId))
          : undefined
        : typeof item.identifier === 'string'
          ? own(ACCEPTED_IDENTIFIERS, item.identifier)
          : undefined
    if (credential) {
      return { ok: true, credential, item, nullifier: typeof item.nullifier === 'string' ? item.nullifier : undefined }
    }
  }

  return { ok: false, identifiers: responses.map((item) => String(item.identifier ?? item.issuer_schema_id ?? 'unknown')) }
}

const TEST_ENVIRONMENTS = ['staging', 'sandbox']

/** True only on positive evidence: we run on production and the value says staging or sandbox. Missing or unknown = false. */
export const isTestEnvironment = (expected: string, value: unknown): boolean =>
  expected === 'production' && typeof value === 'string' && TEST_ENVIRONMENTS.includes(value.trim().toLowerCase())

/**
 * What goes to the portal. Its "success" means at least one proof was good, so when several are sent only the
 * one we are about to accept goes. A real result has one and is forwarded unchanged.
 */
export const proofToVerify = (
  proof: Record<string, unknown>,
  item: Record<string, unknown> | undefined,
  expected: string
): Record<string, unknown> => ({
  ...proof,
  ...(expected === 'production' ? { environment: 'production' } : {}),
  ...(item && Array.isArray(proof.responses) && proof.responses.length > 1 ? { responses: [item] } : {}),
})

/**
 * A nullifier is a number, but it is kept as text: 0xAB, 0xab and 0x00ab are the same person.
 * `store` is what we save (a normal value stays as it came), `same` is every spelling to look for.
 */
export const nullifierForms = (raw: string): { store: string; same: string[] } => {
  let value: bigint
  try {
    value = BigInt(raw)
  } catch {
    return { store: raw, same: [raw] }
  }
  if (value < 0n) return { store: raw, same: [raw] }
  const hex = value.toString(16)
  const short = `0x${hex}`
  const full = `0x${hex.padStart(64, '0')}`
  return { store: raw === short || raw === full ? raw : full, same: [...new Set([raw, short, full])] }
}
