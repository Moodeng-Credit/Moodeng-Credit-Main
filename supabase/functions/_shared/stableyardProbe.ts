// Is Stableyard answering again? A look that moves no money and changes nothing. (The owner, 2027-01-02: "maybe check if
// stableyard works again for the offramp", "lets try stableyard again".)
//
// Stableyard was taken out on 2026-12-11: bank payouts were refused or refunded, and quotes stuck. Its two app secrets
// are still stored. Before anything is built on it again, this asks their server three read-only questions with those
// secrets: do they still take our login and what is enabled for us, which banks they pay out to in the Philippines, and
// which networks they take deposits on. Nothing is created: no account, no payment, no quote that holds money.
//
// What this can NOT tell: whether a payout really arrives. The failures of December were at the payout itself ("The ID
// number does not match the payout provider's document rules"). Only a real, small cash-out shows that.
const BASE = 'https://prod-api.stableyard.fi';

export type Ask = (path: string) => Promise<{ status: number; body: unknown }>;

/** Keys whose value is never shown, whatever Stableyard sends back. */
const SECRET_KEY = /secret|token|password|api.?key|signature|credential|webhook/i;

/**
 * Their answer, safe to print: secrets out by key name, long strings cut, deep things flattened to a count. Pure.
 */
export const redact = (value: unknown, depth = 0): unknown => {
   if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
   if (typeof value === 'string') return value.length > 80 ? `${value.slice(0, 77)}…` : value;
   if (Array.isArray(value)) return depth >= 3 ? `[${value.length} items]` : value.slice(0, 12).map((v) => redact(v, depth + 1));
   if (typeof value === 'object') {
      if (depth >= 3) return '{…}';
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 40))
         out[k] = SECRET_KEY.test(k) ? '[hidden]' : redact(v, depth + 1);
      return out;
   }
   return null;
};

/** The names in a list answer, whatever it is wrapped in. Pure. */
export const namesIn = (body: unknown, wrap: string): string[] => {
   const list = Array.isArray(body)
      ? body
      : Array.isArray((body as Record<string, unknown> | null)?.[wrap])
        ? ((body as Record<string, unknown>)[wrap] as unknown[])
        : [];
   return list
      .map((row) => {
         const r = row as Record<string, unknown> | null;
         return String(r?.name ?? r?.bankName ?? r?.displayName ?? r?.code ?? r?.bankCode ?? r?.chainId ?? '').trim();
      })
      .filter(Boolean);
};

/** Stableyard's own words for a refusal: { error: { code, message } }. Pure. */
export const whyNot = (status: number, body: unknown): string | null => {
   if (status >= 200 && status < 300) return null;
   if (status === 0) return 'Stableyard did not answer.';
   const e = (body as { error?: { code?: unknown; message?: unknown } | string } | null)?.error;
   const text = typeof e === 'string' ? e : [e?.code, e?.message].filter((v) => typeof v === 'string' && v).join(': ');
   return `${status}${text ? ` ${String(text).slice(0, 200)}` : ''}`;
};

export type Probe =
   | { configured: false }
   | {
        configured: true;
        /** Do they take our login, and what do they say is switched on for us. */
        login: { ok: boolean; why: string | null; config: unknown };
        /** The banks and e-wallets they pay out to in the Philippines. */
        banks: { ok: boolean; why: string | null; count: number; some: string[] };
        /** The networks they take deposits on. */
        networks: { ok: boolean; why: string | null; count: number; some: string[] };
     };

/** The three questions, in the shape the team reads. `ask` = how their server is reached (a test gives its own). */
export const probeWith = async (ask: Ask): Promise<Probe> => {
   const [config, banks, networks] = await Promise.all([
      ask('/v2/partners/config'),
      ask('/v2/payments/external-bank/banks?country=PH'),
      ask('/v2/deposit-networks')
   ]);
   const bankNames = namesIn(banks.body, 'banks');
   const netNames = namesIn(networks.body, 'networks');
   return {
      configured: true,
      login: { ok: whyNot(config.status, config.body) === null, why: whyNot(config.status, config.body), config: redact(config.body) },
      banks: {
         ok: whyNot(banks.status, banks.body) === null,
         why: whyNot(banks.status, banks.body),
         count: bankNames.length,
         some: bankNames.slice(0, 10)
      },
      networks: {
         ok: whyNot(networks.status, networks.body) === null,
         why: whyNot(networks.status, networks.body),
         count: netNames.length,
         some: netNames.slice(0, 10)
      }
   };
};

/** The same, with the stored app secrets. Reads only. Never throws. */
export const stableyardProbe = async (): Promise<Probe> => {
   const id = Deno.env.get('STABLEYARD_APP_ID')?.trim();
   const secret = Deno.env.get('STABLEYARD_APP_SECRET')?.trim();
   if (!id || !secret) return { configured: false };
   const auth = `Basic ${btoa(`${id}:${secret}`)}`;
   return probeWith(async (path) => {
      try {
         const res = await fetch(`${BASE}${path}`, {
            headers: { Authorization: auth, Accept: 'application/json' },
            signal: AbortSignal.timeout(15_000)
         });
         return { status: res.status, body: await res.json().catch(() => null) };
      } catch {
         return { status: 0, body: null };
      }
   });
};
