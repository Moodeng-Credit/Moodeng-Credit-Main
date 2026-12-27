// Paid services: how each one is read. A service's own status page says whether it is up, and its own account call says
// what credit is left. Every reader answers with what it found and never throws; what it means is in serviceRules.ts.
//
// Only calls that read. No key, price or amount is in here: this repo is public.
// Vercel and Alchemy need an access key of their own for the bill (vault: VERCEL_BILLING_TOKEN, ALCHEMY_USAGE_KEY). While
// one is missing, that service shows its status alone. Cannot be read at all: Supabase (no billing call), Openfort (a dashboard login only) and Google Cloud (prepaid, no balance call). For those the page shows
// the payment day and what one of us typed.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { callBaseRpc } from './baseRpc.ts';
import { fetchDeepSeekBalance } from './billingAlerts.ts';
import { getBitrefillApiKey } from './bitrefill.ts';
import { parseCreditState } from './geminiCredit.ts';
import { getGiftawayBalance, getGiftawayConfig } from './giftaway.ts';
import { getSendPulseBalance, getSendPulsePlan } from './sendpulse.ts';
import {
   bangkokDay,
   fromAlchemy,
   fromAlchemyAlerts,
   fromGoogle,
   fromIncidentPage,
   fromMeta,
   fromPage,
   fromStatusPage,
   fromStatusPart,
   fromVercelCharges,
   type Reading,
   vercelPeriod
} from './serviceRules.ts';

/** What service_watch_facts() answers: our own side of it. */
export type Facts = {
   unisms_key?: string | null;
   texts_7d?: number;
   gemini_month_usd?: number;
   gemini_last_at?: string | null;
   gemini_credit?: string | null;
   openfort_low_at?: string | null;
   gas_wallet?: string | null;
   alchemy_key?: string | null;
   vercel_token?: string | null;
   vercel_team?: string | null;
   db_bytes?: number;
};
type Ctx = {
   svc: SupabaseClient;
   facts: Facts;
   now: number;
   /** False = the open page asked, which it does every minute. */ scheduled: boolean;
};
type Reader = (ctx: Ctx) => Promise<Reading>;

const TIMEOUT_MS = 12_000;
/** One Instant Wallet top-up from our own gas wallet (selfGas.ts). */
const GAS_TOP_UP_ETH = 0.00003;

const get = (url: string, headers: Record<string, string> = {}) =>
   fetch(url, { headers: { 'User-Agent': 'service-watch', ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
const number = (v: unknown): number | undefined => {
   const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
   return Number.isFinite(n) ? n : undefined;
};

const statusPage =
   (host: string): Reader =>
   async () =>
      fromStatusPage(await (await get(`https://${host}/api/v2/status.json`)).json());
/** For a service with many networks: only the one we use counts. */
const statusPart =
   (host: string, part: string): Reader =>
   async () =>
      fromStatusPart(await (await get(`https://${host}/api/v2/summary.json`)).json(), part);
const incidentPage =
   (host: string): Reader =>
   async () =>
      fromIncidentPage(await (await get(`https://${host}/api/v1/summary`)).json());
const webPage =
   (url: string): Reader =>
   async () =>
      fromPage(await (await get(url)).text());
const meta =
   (...parts: string[]): Reader =>
   async () =>
      fromMeta(await (await get('https://metastatus.com/data/orgs.json')).json(), parts);

/** An account call: its answer is also a sign of life. Refused = our key, not an outage. */
const account = async (url: string, headers: Record<string, string>, read: (body: unknown) => Reading): Promise<Reading> => {
   const res = await get(url, headers);
   if (res.status === 401 || res.status === 403) {
      await res.body?.cancel();
      return { unread: 'our key is not allowed to see it' };
   }
   if (!res.ok) {
      await res.body?.cancel();
      return {
         unread: `it answered with an error (${res.status})`,
         ...(res.status >= 500 ? { status: 'trouble' as const, statusWords: 'Does not answer' } : {})
      };
   }
   const got = read(await res.json());
   return got.balance === undefined && got.used === undefined ? { ...got, unread: 'the answer has no amount in it' } : got;
};

const website: Reader = async () => {
   try {
      const res = await get('https://moodeng.app/');
      await res.body?.cancel();
      return res.ok
         ? { status: 'up', statusWords: 'Opens' }
         : { status: 'down', statusWords: `The website answers with an error (${res.status})` };
   } catch {
      return { status: 'down', statusWords: 'The website does not open' };
   }
};

const supabase: Reader = async ({ facts }) => {
   const gb = (facts.db_bytes ?? 0) / 1024 ** 3;
   return facts.db_bytes ? { usedWords: `The database is ${gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.round(gb * 1024)} MB`}` } : {};
};

const didit: Reader = async () => {
   const key = Deno.env.get('DIDIT_API_KEY')?.trim();
   if (!key) return { unread: 'its key is missing' };
   const base = (Deno.env.get('DIDIT_API_BASE')?.trim() || 'https://verification.didit.me/v3').replace(/\/$/, '');
   return await account(`${base}/billing/balance/`, { 'x-api-key': key }, (body) => {
      const b = body as Record<string, unknown> | null;
      return { balance: number(b?.balance) ?? number(b?.available_balance) ?? number(b?.credit_balance) };
   });
};

const unisms: Reader = async ({ facts }) => {
   const key = facts.unisms_key?.trim();
   if (!key) return { unread: 'its key is missing' };
   const perDay = facts.texts_7d ? facts.texts_7d / 7 : undefined;
   return await account('https://unismsapi.com/api/account', { Authorization: `Basic ${btoa(`${key}:`)}` }, (body) => {
      const b = body as { sms_credits?: unknown; data?: { sms_credits?: unknown }; account?: { sms_credits?: unknown } } | null;
      return { balance: number(b?.sms_credits) ?? number(b?.data?.sms_credits) ?? number(b?.account?.sms_credits), perDay };
   });
};

const sendpulse: Reader = async ({ now }) => {
   const [balance, plan] = await Promise.all([getSendPulseBalance(), getSendPulsePlan()]);
   const reading: Reading = {};
   if (balance !== null) reading.balance = balance;
   else reading.unread = 'it did not answer';
   if (balance !== null || plan) Object.assign(reading, { status: 'up', statusWords: 'Answers us' });
   if (plan) {
      if (plan.contacts !== null && plan.maxContacts !== null && plan.maxContacts > 0) {
         reading.used = plan.contacts;
         reading.usedLimit = plan.maxContacts;
         reading.usedWords = `${plan.contacts} contacts, the plan holds ${plan.maxContacts}`;
      }
      reading.over = plan.over || plan.expired || (reading.used ?? 0) > (reading.usedLimit ?? Infinity);
      if (plan.expired) reading.usedWords = 'The plan has ended';
      const ends = plan.endsAt ? Date.parse(plan.endsAt) : NaN;
      if (Number.isFinite(ends) && ends >= now - 86_400_000) reading.nextOn = bangkokDay(ends);
   }
   return reading;
};

const gemini: Reader = async ({ facts }) => {
   const reading: Reading = fromGoogle(await (await get('https://status.cloud.google.com/incidents.json')).json());
   if (parseCreditState(facts.gemini_credit)?.state === 'empty')
      return { ...reading, over: true, usedWords: 'The credit has run out, the AI reads nothing' };
   // Our own count of the tokens. A few calls are not counted, so the real bill is somewhat higher.
   if (typeof facts.gemini_month_usd === 'number') {
      reading.used = facts.gemini_month_usd;
      reading.usedWords = `At least $${facts.gemini_month_usd.toFixed(2)} used this month, by our own count`;
   }
   return reading;
};

const alchemy: Reader = async ({ facts }) => {
   const key = facts.alchemy_key?.trim();
   return key ? await account('https://admin-api.alchemy.com/v1/usage/summary', { Authorization: `Bearer ${key}` }, fromAlchemy) : {};
};

/** The alert that tells our `webhook` function about a repayment within seconds. The answer also holds its signing key: never log it. */
const repayAlert: Reader = async ({ svc }) => {
   const [id, token] = await Promise.all([
      svc.from('telegram_bot_settings').select('value').eq('key', 'alchemy_webhook_id').maybeSingle(),
      svc.rpc('read_chain_secret', { secret_name: 'ALCHEMY_NOTIFY_TOKEN' })
   ]);
   if (id.error || token.error || !id.data?.value || !token.data) return {};
   const res = await get('https://dashboard.alchemy.com/api/team-webhooks', { 'X-Alchemy-Token': String(token.data) });
   if (res.ok) return fromAlchemyAlerts(await res.json(), String(id.data.value).trim());
   await res.body?.cancel();
   return {};
};

/** Two calls that only read: the billing month, then its charges. Vercel limits how often we may ask, so the page's own looks keep the last answer. */
const vercel: Reader = async ({ facts, now, scheduled }) => {
   const token = facts.vercel_token?.trim();
   const team = facts.vercel_team?.trim();
   if (!token || !team) return {};
   if (!scheduled) return { keep: true };
   const headers = { Authorization: `Bearer ${token}` };
   const about = await get(`https://api.vercel.com/v2/teams/${encodeURIComponent(team)}`, headers);
   const period = about.ok ? vercelPeriod(await about.json()) : null;
   if (!about.ok) await about.body?.cancel();
   if (!period)
      return { keep: true, unread: about.ok ? 'it did not say its billing month' : `it answered with an error (${about.status})` };
   const range = new URLSearchParams({
      teamId: team,
      from: new Date(period.start).toISOString(),
      to: new Date(Math.min(now, period.end)).toISOString()
   });
   const charges = await get(`https://api.vercel.com/v1/billing/charges?${range}`, headers);
   const nextOn = bangkokDay(period.end);
   if (!charges.ok) {
      await charges.body?.cancel();
      return { keep: true, nextOn, unread: `it answered with an error (${charges.status})` };
   }
   return { ...fromVercelCharges(await charges.text()), nextOn };
};

const openfort: Reader = async ({ facts }) => {
   const reading = await webPage('https://status.openfort.io/')({} as Ctx);
   const told = number(facts.openfort_low_at);
   if (told) reading.usedWords = `Its last "low gas" warning was on ${bangkokDay(told)}`;
   return reading;
};

const gasWallet: Reader = async ({ facts }) => {
   const address = facts.gas_wallet?.trim();
   if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) return { unread: 'its address is not saved' };
   const wei = await callBaseRpc('https://mainnet.base.org', 'eth_getBalance', [address, 'latest'], TIMEOUT_MS);
   const eth = Number(BigInt(String(wei))) / 1e18;
   return {
      status: 'up',
      statusWords: 'Working',
      balance: eth,
      usedWords: `Enough for ${Math.floor(eth / GAS_TOP_UP_ETH)} wallet top-ups`
   };
};

const bitrefill: Reader = async ({ svc }) => {
   const key = await getBitrefillApiKey(svc);
   if (!key) return { unread: 'its key is missing' };
   const got = await account('https://api.bitrefill.com/v2/accounts/balance', { Authorization: `Bearer ${key}` }, (body) => {
      const d = ((body as { data?: unknown } | null)?.data ?? body) as { balance?: unknown; currency?: unknown; decimals?: unknown } | null;
      const raw = number(d?.balance);
      // 1250 with two decimals is $12.50.
      return { balance: raw === undefined ? undefined : raw / 10 ** (number(d?.decimals) ?? 0) };
   });
   return got.unread ? got : { ...got, status: 'up', statusWords: 'Answers us' };
};

const giftaway: Reader = async ({ svc }) => {
   const config = await getGiftawayConfig(svc);
   if (!config) return { unread: 'its key is missing' };
   const balance = await getGiftawayBalance(config);
   return balance === null ? { unread: 'it did not answer' } : { balance, status: 'up', statusWords: 'Answers us' };
};

const apify: Reader = async ({ svc }) => {
   const { data: token } = await svc.rpc('apify_token');
   if (!token) return { unread: 'its key is missing' };
   return await account('https://api.apify.com/v2/users/me/limits', { Authorization: `Bearer ${token}` }, (body) => {
      const d = (body as { data?: { limits?: Record<string, unknown>; current?: Record<string, unknown> } } | null)?.data;
      const used = number(d?.current?.monthlyUsageUsd);
      const limit = number(d?.limits?.maxMonthlyUsageUsd);
      return used === undefined
         ? {}
         : {
              used,
              usedLimit: limit,
              usedWords: `$${used.toFixed(2)}${limit ? ` of $${limit}` : ''} used this month`,
              over: limit ? used >= limit : false
           };
   });
};

const resend: Reader = async () => {
   const key = Deno.env.get('RESEND_API_KEY')?.trim();
   if (!key) return {};
   const res = await get('https://api.resend.com/usage', { Authorization: `Bearer ${key}` });
   // A key that may only send mail cannot see this. The page then shows the status alone.
   const day = res.ok ? ((await res.json()) as { emails?: { daily?: { used?: unknown; limit?: unknown } } })?.emails?.daily : null;
   if (!res.ok) await res.body?.cancel();
   const used = number(day?.used);
   const limit = number(day?.limit);
   return used === undefined || !limit
      ? {}
      : { used, usedLimit: limit, usedWords: `${used} of ${limit} emails sent today`, over: used >= limit };
};

const deepseek: Reader = async () => {
   const got = await fetchDeepSeekBalance();
   return got ? { balance: got.amount, status: 'up', statusWords: 'Answers us' } : { unread: 'it did not answer' };
};

/** The registry's own record of the name: the day it runs out. */
const domain: Reader = async () => {
   const body = (await (await get('https://pubapi.registry.google/rdap/domain/moodeng.app')).json()) as {
      events?: Array<{ eventAction?: string; eventDate?: string }>;
   };
   const ends = Date.parse(body.events?.find((e) => e.eventAction === 'expiration')?.eventDate ?? '');
   return Number.isFinite(ends) ? { status: 'up', statusWords: 'Registered', nextOn: bangkokDay(ends) } : {};
};

/** Every service we can look at. A key here without a row in company_services is simply not read. */
export const READERS: Record<string, Reader[]> = {
   website: [website],
   supabase: [statusPage('status.supabase.com'), supabase],
   vercel: [statusPage('www.vercel-status.com'), vercel],
   gemini: [gemini],
   sendpulse: [sendpulse],
   unisms: [webPage('https://unismsapi.com/status'), unisms],
   didit: [statusPage('status.didit.me'), didit],
   alchemy: [statusPart('status.alchemy.com', 'Base'), alchemy, repayAlert],
   openfort: [openfort],
   'gas-wallet': [gasWallet],
   base: [statusPage('status.base.org')],
   bitrefill: [bitrefill],
   giftaway: [giftaway],
   apify: [statusPage('status.apify.com'), apify],
   resend: [statusPage('resend-status.com'), resend],
   deepseek: [deepseek],
   domain: [domain],
   meta: [meta('messenger', 'whatsapp-business-api', 'graph-api')],
   'meta-ads': [meta('ads-manager')],
   posthog: [incidentPage('www.posthogstatus.com')],
   calcom: [statusPage('status.cal.com')],
   zoom: [statusPage('www.zoomstatus.com')],
   discord: [statusPage('discordstatus.com')],
   github: [statusPage('www.githubstatus.com')],
   coinbase: [statusPage('status.coinbase.com')]
};

/** One look at one service: all its sources together. A source that fails leaves its part unknown. Never throws. */
export const readService = async (key: string, ctx: Ctx): Promise<Reading> => {
   const parts = await Promise.all(
      (READERS[key] ?? []).map((reader) =>
         reader(ctx).catch((err): Reading => {
            console.warn(`service-watch: ${key} not read`, err instanceof Error ? err.message : err);
            return {};
         })
      )
   );
   // Later sources add to the first; an empty field never wipes what another one found.
   return parts.reduce<Reading>(
      (all, part) => ({ ...all, ...Object.fromEntries(Object.entries(part).filter(([, v]) => v !== undefined)) }),
      {}
   );
};
