export type Factor = { factor_type?: string; status?: string };

/** The answer (403) for staff who still have to enter their code. */
export const MFA_REQUIRED = {
   error: 'Enter your authenticator code first: sign out, sign in again, then retry.',
   code: 'mfa_required'
} as const;

/**
 * They set up an authenticator app but this session has not passed it. No verified app = false. With one, only a
 * session that says aal2 passes, as in the database checks. Only the authenticator counts: it is the only one the
 * code screen can clear.
 * Call it after auth.getUser(token) accepted the token, so its contents can be believed.
 */
export const needsAuthenticatorCode = (token: string, factors: Factor[] | null | undefined): boolean => {
   if (!(factors ?? []).some((f) => f.factor_type === 'totp' && f.status === 'verified')) return false;
   try {
      return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal !== 'aal2';
   } catch {
      return true;
   }
};
