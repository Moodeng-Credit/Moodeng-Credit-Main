type Factor = { factor_type?: string; status?: string };

/**
 * They set up an authenticator app but this session has not passed it. No verified app, or anything
 * unreadable = false. Only the authenticator counts: it is the only one the code screen can clear.
 * Call it after auth.getUser(token) accepted the token, so its contents can be believed.
 */
export const needsAuthenticatorCode = (token: string, factors: Factor[] | null | undefined): boolean => {
   if (!(factors ?? []).some((f) => f.factor_type === 'totp' && f.status === 'verified')) return false;
   try {
      return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal === 'aal1';
   } catch {
      return false;
   }
};
