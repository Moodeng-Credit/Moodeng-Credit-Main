// "The Page sent them something": Meta's echoes on our own app's webhook (sendpulse-events?meta=1).
//
// WHY. Two things were read from SendPulse's chat log and have no other source once SendPulse is gone:
//   - did someone on the team type to this person in the Page inbox? The booking bot and the proof-of-income
//     bot step aside when they did (2026-11-15: the bot talked over George while he booked someone by hand);
//   - was this person answered in the last half hour? Then the "we're offline" auto-reply stays quiet.
// Meta tells every subscribed app when the Page sends a message, whoever sent it (message_echoes):
//   { sender: { id: <Page> }, recipient: { id: <PSID> }, timestamp, message: { is_echo: true, app_id, mid } }
// app_id is the app that sent it: ours for our own sends, another (Meta's own inbox) when a person typed it.
// Another BOT on the Page (SendPulse, while it is still connected) also sends under its own app id, and that is
// not a person either: such ids go in telegram_bot_settings.messenger_bot_app_ids (comma-separated), and the
// log line lists every other app id seen, so a new one is easy to spot.
// It only arrives once the Page subscription includes `message_echoes` (admin-messenger, action
// menu_subscribe). Until the first one arrives nothing here runs, and "did the team type?" stays "can't tell".
//
// AN ECHO IS NOT A MESSAGE FROM A PERSON. parseMetaWebhook, metaMessages and metaPostbacks all skip echoes;
// this file is the only one that reads them. It keeps two times per person and never the text.
//
// WHICH PAPERS A TYPED MESSAGE ASKED FOR (2026-12-30). An ask typed by hand is an ask like any other, and nothing counted
// it. So the text of a typed message is looked at here, in memory, by fixed words (askWords.ts), and only the names of the
// papers are kept, with the time and Meta's message id (public.typed_ask_note). The text itself is still never saved and
// never logged. No text in the echo = nothing is noted.
//
// HOW A POST IS TRUSTED. Like a read mark (metaReads.ts): kept only when the post carries Meta's signature and
// the app secret is in the vault to check it. A forged echo could otherwise silence the bots for anyone.

import { papersNamed } from './askWords.ts';
import { isMetaPsid } from './metaInbound.ts';
import { META_APP_ID, META_PAGE_ID } from './metaMessenger.ts';

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);

/** The newest message the Page sent one person in a webhook post. Times are milliseconds. */
export type MetaEcho = {
   lane: 'messaging' | 'standby';
   /** Who it was sent to. */
   psid: string;
   at: number;
   /** Not sent by our own app or another bot: a person typed it (Page inbox, Business Suite). */
   typed: boolean;
   /** The app that sent it, when it is not our own (null: Meta gave none). For the log, never saved. */
   otherApp: string | null;
};

const MAX_ECHOES = 50;
const toMs = (v: unknown): number | null => {
   const n = Number(v);
   if (!Number.isFinite(n) || n <= 0) return null;
   return n < 100_000_000_000 ? Math.round(n * 1000) : Math.round(n);
};

/**
 * The echoes in one webhook post, both lanes: per person, the newest one, and separately the newest typed one
 * (so a typed message is not hidden by a bot message sent right after it). Pure.
 */
export const parseMetaEchoes = (body: unknown, now = Date.now(), botAppIds: string[] = []): MetaEcho[] => {
   const bots = new Set([META_APP_ID, ...botAppIds]);
   const newest = new Map<string, MetaEcho>();
   const root = obj(body);
   if (root?.object !== 'page') return [];
   for (const rawEntry of Array.isArray(root.entry) ? root.entry : []) {
      const entry = obj(rawEntry);
      if (!entry || (str(entry.id) && str(entry.id) !== META_PAGE_ID)) continue;
      for (const lane of ['messaging', 'standby'] as const) {
         for (const rawEvent of Array.isArray(entry[lane]) ? (entry[lane] as unknown[]) : []) {
            const ev = obj(rawEvent);
            const message = obj(ev?.message);
            const psid = str(obj(ev?.recipient)?.id);
            // Only the Page's own messages: is_echo, sent BY the Page TO a person.
            if (!ev || !message || message.is_echo !== true || str(obj(ev.sender)?.id) !== META_PAGE_ID || !isMetaPsid(psid) || psid === META_PAGE_ID) continue;
            const at = Math.min(toMs(ev.timestamp) ?? now, now);
            const appId = str(message.app_id);
            const typed = !appId || !bots.has(appId);
            const key = `${psid}:${typed ? 'typed' : 'app'}`;
            const known = newest.get(key);
            if (known ? at > known.at : newest.size < MAX_ECHOES) newest.set(key, { lane, psid, at, typed, otherApp: appId === META_APP_ID ? null : appId });
         }
      }
   }
   return [...newest.values()];
};

/** Papers a person of the team asked for in one typed message. The text is not in here, so nothing after this can keep or log it. */
export type TypedAsk = { psid: string; at: number; mid: string; papers: string[] };

/**
 * Every typed message in the post that asks for a paper: all of them, not only the newest per person. Meta may repeat an echo,
 * so one without a message id is left out: it could be counted twice. Pure.
 */
export const typedAsksIn = (body: unknown, now = Date.now(), botAppIds: string[] = []): TypedAsk[] => {
   const asks = new Map<string, TypedAsk>();
   const root = obj(body);
   for (const entry of root?.object === 'page' && Array.isArray(root.entry) ? root.entry.map(obj) : []) {
      for (const lane of ['messaging', 'standby'] as const) {
         for (const event of Array.isArray(entry?.[lane]) ? (entry[lane] as unknown[]) : []) {
            // The same reading of one echo as above decides who it went to, when, and if a person typed it.
            const [echo] = parseMetaEchoes({ object: 'page', entry: [{ id: entry?.id, [lane]: [event] }] }, now, botAppIds);
            const message = obj(obj(event)?.message);
            const mid = str(message?.mid);
            if (!echo?.typed || !mid || typeof message?.text !== 'string' || asks.size >= MAX_ECHOES) continue;
            const papers = papersNamed(message.text);
            if (papers.length) asks.set(mid, { psid: echo.psid, at: echo.at, mid, papers });
         }
      }
   }
   return [...asks.values()];
};

export type EchoSaveResult = 'saved' | 'unknown';

export type MetaEchoesDeps = {
   /** The post's signature against the app secret: 'none' when the secret is not in the vault. */
   signature: () => Promise<'ok' | 'bad' | 'none'>;
   /** public.messenger_echo_seen */
   save: (echo: MetaEcho) => Promise<EchoSaveResult>;
   /** public.typed_ask_note */
   noteAsk?: (ask: TypedAsk) => Promise<void>;
   /** telegram_bot_settings.messenger_bot_app_ids: other bots on the Page, whose sends are not "the team typed". */
   botAppIds?: () => Promise<string[]>;
};

/** The setting as stored: app ids, comma- or space-separated, plain or JSON-quoted. Pure. */
export const botAppIdsFrom = (value: unknown): string[] =>
   String(value ?? '')
      .replace(/["\[\]]/g, ' ')
      .split(/[\s,]+/)
      .filter((id) => /^\d{5,25}$/.test(id));

export type MetaEchoesOutcome = {
   echoes: number;
   signature: 'ok' | 'bad' | 'none' | 'not_checked';
   saved: number;
   unknown: number;
   typed: number;
   /** Typed messages that asked for a paper, and were noted. */
   asks: number;
   /** App ids, other than our own, that sent something in this post (for the log). */
   otherApps: string[];
   notes: string[];
};

/** Keep the echoes in one webhook post. Never throws for one bad echo: it is noted and the rest go on. */
export const runMetaEchoes = async (body: unknown, deps: MetaEchoesDeps): Promise<MetaEchoesOutcome> => {
   const outcome: MetaEchoesOutcome = { echoes: 0, signature: 'not_checked', saved: 0, unknown: 0, typed: 0, asks: 0, otherApps: [], notes: [] };
   // Cheap first look: most posts carry no echo, and then no setting is read.
   if (!parseMetaEchoes(body).length) return outcome;
   const now = Date.now();
   const bots = deps.botAppIds ? await deps.botAppIds().catch(() => []) : [];
   const echoes = parseMetaEchoes(body, now, bots);
   outcome.otherApps = [...new Set(echoes.map((e) => e.otherApp).filter((id): id is string => Boolean(id)))];
   outcome.echoes = echoes.length;
   outcome.signature = await deps.signature();
   if (outcome.signature !== 'ok') {
      outcome.notes.push(outcome.signature === 'bad' ? 'signature mismatch: nothing saved' : 'post is unsigned for us (no META_APP_SECRET in the vault): nothing saved');
      return outcome;
   }
   for (const echo of echoes) {
      try {
         outcome[await deps.save(echo)]++;
         if (echo.typed) outcome.typed++;
      } catch (err) {
         outcome.notes.push(`${echo.lane} echo to=${echo.psid.slice(0, 4)}…: failed (${err instanceof Error ? err.message : String(err)})`);
      }
   }
   for (const ask of deps.noteAsk ? typedAsksIn(body, now, bots) : []) {
      try {
         await deps.noteAsk?.(ask);
         outcome.asks++;
      } catch {
         outcome.notes.push(`a typed ask was not noted (papers=${ask.papers.length})`);
      }
   }
   return outcome;
};
