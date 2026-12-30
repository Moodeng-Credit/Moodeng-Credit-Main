import { assertEquals } from 'jsr:@std/assert@1';

import { botAppIdsFrom, type MetaEcho, parseMetaEchoes, runMetaEchoes, typedAsksIn, type TypedAsk } from './metaEchoes.ts';
import { parseMetaWebhook } from './metaInbound.ts';
import { metaPostbacks } from './metaMenu.ts';
import { META_APP_ID } from './metaMessenger.ts';

// What the Page itself sent, as Meta tells our app (message_echoes). Every id here is made up.
const PAGE = '1148756028310286';
const ANA = '36409497456289244';
const BEN = '22222222222222222';
const INBOX_APP = '263902037430900'; // any app that is not ours: a person typing in Meta's own inbox
const T = 1766200000000;
const now = T + 60_000;

const echo = (to: string, at: number, appId: string | number | null = META_APP_ID, extra: Record<string, unknown> = {}) => ({
   sender: { id: PAGE },
   recipient: { id: to },
   timestamp: at,
   message: { is_echo: true, mid: `m_${to}_${at}`, text: 'never read', ...(appId === null ? {} : { app_id: appId }), ...extra }
});
const page = (lane: 'messaging' | 'standby', events: unknown[], id = PAGE) => ({ object: 'page', entry: [{ id, time: 1, [lane]: events }] });

Deno.test('an echo from our own app is a send; from any other app (or none) a person typed it', () => {
   assertEquals(parseMetaEchoes(page('messaging', [echo(ANA, T)]), now), [{ lane: 'messaging', psid: ANA, at: T, typed: false, otherApp: null }]);
   assertEquals(parseMetaEchoes(page('standby', [echo(ANA, T, INBOX_APP)]), now), [{ lane: 'standby', psid: ANA, at: T, typed: true, otherApp: INBOX_APP }]);
   assertEquals(parseMetaEchoes(page('messaging', [echo(ANA, T, null)]), now)[0].typed, true);
   // Meta sends app_id as a number.
   assertEquals(parseMetaEchoes(page('messaging', [echo(ANA, T, Number(META_APP_ID))]), now)[0].typed, false);
});

Deno.test('per person: the newest send and the newest typed one are both kept, older ones dropped', () => {
   const echoes = parseMetaEchoes(page('messaging', [echo(ANA, T, INBOX_APP), echo(ANA, T + 5000), echo(ANA, T + 1000, INBOX_APP), echo(BEN, T + 2000), echo(ANA, T + 3000)]), now);
   const key = (e: MetaEcho) => `${e.psid === ANA ? 'ana' : 'ben'}:${e.typed ? 'typed' : 'app'}:${e.at - T}`;
   assertEquals(echoes.map(key).sort(), ['ana:app:5000', 'ana:typed:1000', 'ben:app:2000']);
});

Deno.test('not echoes: what a person wrote, another Page, the Page writing to itself, a time in the future', () => {
   const fromPerson = { sender: { id: ANA }, recipient: { id: PAGE }, timestamp: T, message: { mid: 'm_1', text: 'hello' } };
   assertEquals(parseMetaEchoes(page('messaging', [fromPerson]), now), []);
   // is_echo must be Meta's true, sent BY the Page.
   assertEquals(parseMetaEchoes(page('messaging', [{ ...echo(ANA, T), sender: { id: ANA } }]), now), []);
   assertEquals(parseMetaEchoes(page('messaging', [echo(ANA, T, META_APP_ID, { is_echo: 'true' })]), now), []);
   assertEquals(parseMetaEchoes(page('messaging', [echo(ANA, T)], '999'), now), []);
   assertEquals(parseMetaEchoes(page('messaging', [echo(PAGE, T)]), now), []);
   assertEquals(parseMetaEchoes({ object: 'instagram', entry: [] }, now), []);
   assertEquals(parseMetaEchoes(page('messaging', [echo(ANA, now + 999_999)]), now)[0].at, now);
});

Deno.test('an echo is never a message from a person or a tap: the other readers skip it', () => {
   const body = page('messaging', [echo(ANA, T, INBOX_APP, { text: 'MDNG-0A1B2C' })]);
   assertEquals(parseMetaWebhook(body).length, 0);
   assertEquals(metaPostbacks(body).length, 0);
});

const saver = () => {
   const saved: MetaEcho[] = [];
   return { saved, save: (e: MetaEcho) => (saved.push(e), Promise.resolve(e.psid === BEN ? ('unknown' as const) : ('saved' as const))) };
};

Deno.test('kept only from a post that carries Meta\'s signature', async () => {
   const body = page('messaging', [echo(ANA, T, INBOX_APP), echo(BEN, T)]);
   for (const signature of ['bad', 'none'] as const) {
      const s = saver();
      const outcome = await runMetaEchoes(body, { signature: () => Promise.resolve(signature), save: s.save });
      assertEquals([outcome.echoes, outcome.signature, outcome.saved, s.saved.length, outcome.notes.length], [2, signature, 0, 0, 1]);
   }
   const s = saver();
   const outcome = await runMetaEchoes(body, { signature: () => Promise.resolve('ok'), save: s.save });
   assertEquals([outcome.saved, outcome.unknown, outcome.typed, s.saved.length], [1, 1, 1, 2]);
});

Deno.test('a post with no echo checks nothing; one failing save does not stop the rest', async () => {
   let asked = 0;
   const quiet = await runMetaEchoes(page('messaging', [{ sender: { id: ANA }, recipient: { id: PAGE }, timestamp: T, message: { mid: 'm_1', text: 'hi' } }]), {
      signature: () => (asked++, Promise.resolve('ok')),
      save: () => Promise.resolve('saved')
   });
   assertEquals([quiet.echoes, quiet.signature, asked], [0, 'not_checked', 0]);
   const outcome = await runMetaEchoes(page('messaging', [echo(ANA, T), echo(BEN, T)]), {
      signature: () => Promise.resolve('ok'),
      save: (e) => (e.psid === ANA ? Promise.reject(new Error('database is down')) : Promise.resolve('saved'))
   });
   assertEquals([outcome.saved, outcome.notes.length], [1, 1]);
});

Deno.test('another bot on the Page (its app id is in the setting) is not a person typing', async () => {
   const OTHER_BOT = '555555555555555';
   const body = page('messaging', [echo(ANA, T, OTHER_BOT), echo(BEN, T, INBOX_APP)]);
   // Not listed: counted as typed, and its id is in the outcome so the log shows it.
   const unlisted = await runMetaEchoes(body, { signature: () => Promise.resolve('ok'), save: () => Promise.resolve('saved') });
   assertEquals([unlisted.typed, unlisted.otherApps.sort()], [2, [INBOX_APP, OTHER_BOT].sort()]);
   // Listed: only the inbox one is "the team typed".
   const seen: MetaEcho[] = [];
   const listed = await runMetaEchoes(body, {
      signature: () => Promise.resolve('ok'),
      save: (e) => (seen.push(e), Promise.resolve('saved')),
      botAppIds: () => Promise.resolve([OTHER_BOT])
   });
   assertEquals([listed.typed, seen.find((e) => e.psid === ANA)?.typed, seen.find((e) => e.psid === BEN)?.typed], [1, false, true]);
   // The setting cannot be read: nothing is lost, the careful side (typed) is taken.
   const unreadable = await runMetaEchoes(body, { signature: () => Promise.resolve('ok'), save: () => Promise.resolve('saved'), botAppIds: () => Promise.reject(new Error('down')) });
   assertEquals(unreadable.typed, 2);
});

Deno.test('the bot-apps setting: ids only, however they were typed in', () => {
   assertEquals(botAppIdsFrom('555555555555555, 666666666666666'), ['555555555555555', '666666666666666']);
   assertEquals(botAppIdsFrom('"555555555555555"'), ['555555555555555']);
   assertEquals(botAppIdsFrom('["555555555555555","666666666666666"]'), ['555555555555555', '666666666666666']);
   assertEquals([botAppIdsFrom(null), botAppIdsFrom(''), botAppIdsFrom('sendpulse')], [[], [], []]);
});

const ASK = 'Hi Ana, paki-send po ang payslip mo';
/** One post through the whole path, and everything that was printed meanwhile. */
const run = async (events: unknown[], over: { noteAsk?: (a: TypedAsk) => Promise<void>; signature?: 'ok' | 'bad'; bots?: string[]; lane?: 'messaging' | 'standby' } = {}) => {
   const asks: TypedAsk[] = [];
   const printed: string[] = [];
   const real = { log: console.log, warn: console.warn, error: console.error, info: console.info };
   for (const k of ['log', 'warn', 'error', 'info'] as const) console[k] = (...a: unknown[]) => void printed.push(a.map(String).join(' '));
   try {
      const outcome = await runMetaEchoes(page(over.lane ?? 'standby', events), {
         signature: () => Promise.resolve(over.signature ?? 'ok'),
         save: () => Promise.resolve('saved'),
         noteAsk: over.noteAsk ?? ((a) => (asks.push(a), Promise.resolve())),
         botAppIds: () => Promise.resolve(over.bots ?? [])
      });
      return { asks, outcome, said: printed.join('\n') + JSON.stringify(outcome) };
   } finally {
      Object.assign(console, real);
   }
};

Deno.test('a person typed an ask for a paper: noted once, with the papers and never the text', async () => {
   const { asks, outcome, said } = await run([echo(ANA, T, INBOX_APP, { text: ASK })]);
   assertEquals(asks, [{ psid: ANA, at: T, mid: `m_${ANA}_${T}`, papers: ['papers_payslips'] }]);
   assertEquals([outcome.asks, outcome.typed, outcome.saved], [1, 1, 1]);
   assertEquals([said.includes('paki-send'), said.includes('payslip')], [false, false]);
});

Deno.test('no ask is noted: no paper named, no text, our own app, another bot, no message id, a post we can not trust', async () => {
   const none = async (events: unknown[], over = {}) => assertEquals((await run(events, over)).asks, []);
   await none([echo(ANA, T, INBOX_APP, { text: 'Thanks for sending your payslip' })]);
   await none([echo(ANA, T, INBOX_APP, { text: undefined, attachments: [{ type: 'image' }] })]);
   await none([echo(ANA, T, META_APP_ID, { text: ASK })]);
   await none([echo(ANA, T, '555555555555555', { text: ASK })], { bots: ['555555555555555'] });
   await none([echo(ANA, T, INBOX_APP, { text: ASK, mid: undefined })]);
   await none([echo(ANA, T, INBOX_APP, { text: ASK })], { signature: 'bad' });
   await none([{ sender: { id: ANA }, recipient: { id: PAGE }, timestamp: T, message: { mid: 'm_1', text: ASK } }]);
});

Deno.test('several typed messages in one post are each noted; the same message twice is one', async () => {
   const first = echo(ANA, T, INBOX_APP, { text: ASK });
   const { asks } = await run([first, first, echo(ANA, T + 9000, INBOX_APP, { text: 'and pasend din ng GCash history' }), echo(BEN, T, INBOX_APP, { text: ASK })]);
   assertEquals(asks.map((a) => [a.psid, a.papers]), [
      [ANA, ['papers_payslips']],
      [ANA, ['papers_history']],
      [BEN, ['papers_payslips']]
   ]);
   // Both lanes of one post.
   const both = { object: 'page', entry: [{ id: PAGE, messaging: [first], standby: [first] }] };
   assertEquals(typedAsksIn(both, now).length, 1);
});

Deno.test('the note fails: the two times are still kept, and the log says only how many papers', async () => {
   const { outcome, said } = await run([echo(ANA, T, INBOX_APP, { text: ASK })], { noteAsk: (a) => Promise.reject(new Error(`bad row ${a.papers} ${ASK}`)) });
   assertEquals([outcome.saved, outcome.asks, outcome.notes], [1, 0, ['a typed ask was not noted (papers=1)']]);
   assertEquals(said.includes('payslip'), false);
});
