// What verify-worldid believes about a World ID proof. The proof object is sent by the browser, so nothing
// in it counts until the Developer Portal has checked it. Pure, no imports.

// Credentials that count as a verified borrower: Orb (Proof of Human) and a passport added in
// World App. Anything else World ID can prove (selfie check, mnc, ...) is weaker and rejected.
type Credential = 'orb' | 'passport'
const ACCEPTED_SCHEMA_IDS = new Map<unknown, Credential>([[1, 'orb'], [9303, 'passport']])

// IDKit always writes a nullifier this way. Without 0x the same digits could be read as another number.
const NULLIFIER = /^0x[0-9a-f]{1,64}$/i

export type CredentialCheck =
  | { ok: true; credential: Credential; nullifier: string; item: Record<string, unknown> }
  | { ok: false; reason: 'proof' | 'credential'; identifiers: string[] }

/**
 * Only what our app asks for: a World ID 4.0 proof, for our action, of an Orb or a passport. A 3.0 proof is
 * refused because the same person has another nullifier there, so it would pass as a second person.
 * `credential` = a real kind of proof we don't take; `proof` = not a proof our app could have asked for.
 */
export const checkCredential = (proof: Record<string, unknown>, action: string): CredentialCheck => {
  const responses = Array.isArray(proof.responses)
    ? (proof.responses.filter((item) => item && typeof item === 'object') as Record<string, unknown>[])
    : []
  const identifiers = responses.map((item) => String(item.identifier ?? item.issuer_schema_id ?? 'unknown').slice(0, 40))
  if (proof.protocol_version !== '4.0' || proof.action !== action || responses.length === 0) {
    return { ok: false, reason: 'proof', identifiers }
  }

  // The number is what the portal checks (World ID sends a number, not text); the name is only a label.
  const item = responses.find((one) => ACCEPTED_SCHEMA_IDS.has(one.issuer_schema_id))
  const credential = item && ACCEPTED_SCHEMA_IDS.get(item.issuer_schema_id)
  if (!item || !credential) return { ok: false, reason: 'credential', identifiers }

  // A session proof has `session_nullifier`; a `nullifier` next to it was added by the sender.
  const nullifier = item.nullifier
  if ('session_nullifier' in item || typeof nullifier !== 'string' || !NULLIFIER.test(nullifier)) {
    return { ok: false, reason: 'proof', identifiers }
  }
  return { ok: true, credential, nullifier, item }
}

/** True when the portal's answer names another nullifier than ours. Missing or in another format = false. */
export const portalNamesAnother = (nullifier: string, answer: Record<string, unknown>): boolean =>
  [answer, ...(Array.isArray(answer.results) ? answer.results : [])]
    .map((part) => (part as Record<string, unknown> | null)?.nullifier)
    .some((value) => typeof value === 'string' && NULLIFIER.test(value) && BigInt(value) !== BigInt(nullifier))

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
  item: Record<string, unknown>,
  expected: string
): Record<string, unknown> => ({
  ...proof,
  ...(expected === 'production' ? { environment: 'production' } : {}),
  ...(Array.isArray(proof.responses) && proof.responses.length > 1 ? { responses: [item] } : {}),
})

/**
 * A nullifier is a number, but it is kept as text: 0xAB, 0xab and 0x00ab are the same person.
 * `store` is always the one full spelling, so the UNIQUE column settles two requests at the same moment.
 * `same` is every spelling to look for, because older rows were saved as they came.
 */
export const nullifierForms = (raw: string): { store: string; same: string[] } => {
  const hex = BigInt(raw).toString(16)
  const store = `0x${hex.padStart(64, '0')}`
  return { store, same: [...new Set([raw, `0x${hex}`, store])] }
}
