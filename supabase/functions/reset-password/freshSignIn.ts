// A password reset must follow a code or link the person just used. GoTrue marks those sessions 'otp' (typed code,
// token_hash link), 'recovery' or 'magiclink' (PKCE link), with the time it was used; a refresh keeps that time.
const CODE_METHODS = new Set(['otp', 'recovery', 'magiclink'])
export const FRESH_SIGN_IN_SECONDS = 60 * 60

// Reads the claims only: call it after getUser has accepted the token.
export function isFreshCodeSignIn(jwt: string, nowSeconds = Date.now() / 1000): boolean {
  try {
    const payload = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return Array.isArray(payload.amr) && payload.amr.some((entry: { method?: string; timestamp?: number }) =>
      CODE_METHODS.has(entry?.method ?? '') &&
      typeof entry?.timestamp === 'number' &&
      nowSeconds - entry.timestamp < FRESH_SIGN_IN_SECONDS)
  } catch {
    return false
  }
}
