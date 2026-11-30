// The data privacy consent at the start of an application (migration 20261201100000). The server decides who is
// asked (switch privacy_consent off | test | on, notice version privacy_notice_version); an anonymous start keeps a
// random token in this browser so its tick becomes the account's after sign-in. Off, unknown or any failure = not
// asked: today's flow, exactly.
import { useCallback, useContext } from 'react';

import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type ConsentWhere = 'signup' | 'screen' | 'screen_code' | 'partner' | 'prescreen' | 'statement' | 'loan_request';
export type ConsentState = { on: boolean; version: string; needed: boolean };
export type ConsentAccept = { ok: true } | { ok: false; reason: string };

const TOKEN_KEY = 'moodeng_privacy_token';

/** This browser's anonymous-start token (null = none yet; `create` makes one). Storage blocked = none. */
export const privacyToken = (create = false): string | null => {
   try {
      const have = window.localStorage.getItem(TOKEN_KEY);
      if (have && /^[0-9a-f-]{36}$/i.test(have)) return have;
      if (!create || typeof crypto?.randomUUID !== 'function') return null;
      const made = crypto.randomUUID();
      window.localStorage.setItem(TOKEN_KEY, made);
      return made;
   } catch {
      return null;
   }
};

/** Pure: the server's state. Anything odd = not asked. */
export const readConsentState = (raw: unknown): ConsentState => {
   const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
   const version = typeof o.version === 'string' ? o.version : '';
   return { on: o.on === true, version, needed: o.ok === true && o.on === true && o.needed === true && version.length > 0 };
};

export async function fetchConsentState(token: string | null): Promise<ConsentState> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('privacy_consent_state' as never, { p_token: token } as never);
      return error ? readConsentState(null) : readConsentState(data);
   } catch {
      return readConsentState(null);
   }
}

export async function acceptConsent(version: string, where: ConsentWhere, locale: string): Promise<ConsentAccept> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc(
         'privacy_consent_accept' as never,
         { p_version: version, p_where: where, p_token: privacyToken(true), p_locale: locale } as never
      );
      if (error) return { ok: false, reason: 'error' };
      const o = (data ?? {}) as Record<string, unknown>;
      return o.ok === true ? { ok: true } : { ok: false, reason: typeof o.reason === 'string' ? o.reason : 'error' };
   } catch {
      return { ok: false, reason: 'error' };
   }
}

export const PRIVACY_KEY = ['privacy-consent'] as const;

/**
 * Is the consent card due here? `needed` is true only once the server has said so; while the read is on its way
 * (or fails, or the switch is off) the screen shows exactly what it shows today. Safe without a query client or a
 * store (static renders): then it reads nothing and nothing is due.
 */
const idleClient = new QueryClient();
export function usePrivacyConsent(enabled = true): { needed: boolean; on: boolean; version: string; done: () => void } {
   const client = useContext(QueryClientContext);
   // (no client configured: the read throws inside fetchConsentState and nothing is due)
   const on = enabled && Boolean(client);
   const { data } = useQuery(
      {
         queryKey: [...PRIVACY_KEY, privacyToken() ?? ''],
         queryFn: () => fetchConsentState(privacyToken()),
         enabled: on,
         retry: false,
         // Read again on every mount: signing in changes the answer (the browser's anonymous tick becomes the account's).
         staleTime: 0,
         refetchOnWindowFocus: false
      },
      client ?? idleClient
   );
   const done = useCallback(() => {
      const qc = client ?? idleClient;
      qc.setQueriesData<ConsentState>({ queryKey: PRIVACY_KEY }, (old) => (old ? { ...old, needed: false } : old));
      void qc.invalidateQueries({ queryKey: PRIVACY_KEY });
   }, [client]);
   return { needed: on && Boolean(data?.needed), on: on && Boolean(data?.on), version: data?.version ?? '', done };
}
