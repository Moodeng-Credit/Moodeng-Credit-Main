import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { stampCardsCounted } from './adminCards.ts';
import {
   autoCard,
   buttonsAsLinks,
   discordHeadline,
   discordKeyName,
   type DiscordPayload,
   linkLineButton,
   needsToExist,
   postDiscord,
   readPostPlan,
   stampColor,
   withSilentFlag
} from './discord.ts';
import { type FakeSvc, fakeSvc } from './fakeSvc.test-helper.ts';
import { markMessengerVerified } from './messengerStuckAlert.ts';
import { factFields, type TeamCard, toDiscord } from './teamCard.ts';
import { postLoanFundedToTeam, withPaymentLink } from './teamLoanFeed.ts';

// Everyone here is invented.
const ADMIN = 'https://moodeng.app/admin?q=tala&user=1';
const SHEET = 'https://moodeng.app/admin/calls/1';

Deno.test('headline, channel name, silent flag', () => {
   assertEquals(discordHeadline({ content: 'x', embeds: [{ title: ' Loan funded ' }] }), 'Loan funded');
   assertEquals(discordHeadline({ content: '\n✅ Tala confirmed\nJoin: x' }), '✅ Tala confirmed');
   assertEquals(discordHeadline({ embeds: [{ description: 'no title' }] }), '');
   assertEquals(['DISCORD_KYC_WEBHOOK_URL', 'DISCORD_NEW_USERS_WEBHOOK_URL', 'DISCORD_WEBHOOK_URL'].map(discordKeyName), ['KYC', 'NEW_USERS', 'DISCORD_WEBHOOK_URL']);
   assertEquals([withSilentFlag(), withSilentFlag(4), withSilentFlag(4100)], [4096, 4100, 4100]);
});

Deno.test('the rules only count when they are on', () => {
   const always = { send: true, silent: false };
   for (const answer of [null, 'x', {}, { on: false, send: false, silent: true }, { code: 'PGRST202' }]) assertEquals(readPostPlan(answer), always);
   assertEquals(readPostPlan({ on: true, send: true, silent: true }), { send: true, silent: true });
   assertEquals(readPostPlan({ on: true, send: false }), { send: false, silent: false });
   assertEquals(needsToExist(autoCard({ content: `Hi\n${ADMIN}` }), false), false);
   assertEquals(needsToExist({ content: 'Hi' }, true), true);
});

Deno.test('plain text: title, description, colour, links as buttons', () => {
   const card = autoCard({ content: `✅ Tala confirmed they'll attend\nFri 9:00\n📋 Call sheet: <${SHEET}>\nJoin: https://us02web.zoom.us/j/1\n👤 Open in admin: <${ADMIN}>` });
   assertEquals(card.content, undefined);
   assertEquals(card.embeds, [{ title: "✅ Tala confirmed they'll attend", description: 'Fri 9:00', url: SHEET, color: 0x57f287 }]);
   assertEquals(card.components![0].components.map((b) => [b.label, b.url]), [
      ['📋 Call sheet', SHEET],
      ['Join', 'https://us02web.zoom.us/j/1'],
      ['👤 Open in admin', ADMIN]
   ]);
});

Deno.test('plain text: one line, and what is left alone', () => {
   assertEquals(autoCard({ content: 'Hello' }), { embeds: [{ title: 'Hello', color: 0x5865f2 }] });
   const embed: DiscordPayload = { content: 'a', embeds: [{ title: 'b' }] };
   assertEquals(autoCard(embed), embed);
   assertEquals(autoCard({ content: ' ' }), { content: ' ' });
});

Deno.test('plain text: a long first line goes on in the description, a link in it stays tappable', () => {
   const words = `⚠️ ${'payment '.repeat(60)}0xabc`;
   const [card] = autoCard({ content: `${words}\nmore` }).embeds!;
   assert(card.title!.length <= 200 && card.title!.endsWith('payment…'));
   assertEquals(`${card.title!.slice(0, -1)} ${card.description!.slice(1)}`, `${words}\nmore`);
   assertEquals(autoCard({ content: 'See https://example.com/a now' }).embeds![0].description, 'See https://example.com/a now');
   const emoji = autoCard({ content: '🦛'.repeat(150) }).embeds![0];
   assert(!/[\uD800-\uDBFF]…$/.test(emoji.title!));
});

Deno.test('plain text over the limit is cut, its buttons stay and fit as links too', () => {
   const card = autoCard({ content: `Title\n${'x'.repeat(5000)}\n${ADMIN}` });
   assertEquals(card.embeds![0].description!.length, 4000);
   assertEquals(card.components![0].components.length, 1);
   const long = `https://moodeng.app/admin?q=${'y'.repeat(400)}`;
   const plain = buttonsAsLinks({ ...card, components: autoCard({ content: `T\n${long}` }).components });
   assert(plain.embeds![0].description!.length <= 4096 && plain.embeds![0].description!.endsWith(`(${long})**`));
});

Deno.test('link lines: only our own site is "admin", an unknown site is named, the sixth stays text', () => {
   assertEquals(linkLineButton('👤 Open in admin: <https://bad.example/admin>'), null);
   assertEquals(linkLineButton('Join: https://bad.example/x')?.text, 'Join (bad.example)');
   assertEquals(linkLineButton('<https://moodeng.app.bad.example/admin>')?.text, 'Open moodeng.app.bad.example');
   assertEquals(linkLineButton('see https://moodeng.app/admin'), null);
   assertEquals(linkLineButton(`https://moodeng.app/${'a'.repeat(600)}`), null);
   assertEquals(autoCard({ content: 'Hi\nhttps://bad.example/admin' }).embeds![0].url, undefined);
   const six = autoCard({ content: ['T', ...[1, 2, 3, 4, 5, 6].map((n) => `https://moodeng.app/${n}`)].join('\n') });
   assertEquals([six.components![0].components.length, six.embeds![0].description], [5, 'https://moodeng.app/6']);
});

Deno.test('colours', () => {
   assertEquals(['🟢 a', '🟡 a', '⏰ a', '🚨 a', '🛑 a', '🔴 a', '🤝 a'].map(stampColor), [0x57f287, 0xf39c12, 0xf39c12, 0xe74c3c, 0xe74c3c, 0xe74c3c, 0x5865f2]);
});

// ---- Posting -------------------------------------------------------------------------------------

type Call = { url: string; method: string; body: Record<string, unknown> };
const HOOK = 'https://discord.com/api/webhooks/123/token';
/** Runs `work` with every request caught. `plan`: what the rules answer ('down' = no answer). */
const run = async (work: () => Promise<unknown>, plan?: unknown, edit = 200) => {
   const env: Record<string, string> = {
      DISCORD_REQUESTS_WEBHOOK_URL: HOOK,
      TELEGRAM_API_TOKEN: 'test',
      ...(plan === undefined ? {} : { SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'test-key' })
   };
   const before = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', ...Object.keys(env)].map((k) => [k, Deno.env.get(k)] as const);
   for (const [k] of before) Deno.env.delete(k);
   for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
   const real = globalThis.fetch;
   const calls: Call[] = [];
   globalThis.fetch = ((url: string, init: RequestInit) => {
      calls.push({ url: String(url), method: String(init.method), body: JSON.parse(String(init.body)) });
      if (String(url).includes('/rpc/')) return plan === 'down' ? Promise.reject(new Error('down')) : Promise.resolve(new Response(JSON.stringify(plan)));
      if (init.method === 'PATCH') return Promise.resolve(new Response('{}', { status: edit }));
      return Promise.resolve(new Response(JSON.stringify({ id: '9', ok: true, result: { message_id: 1 } })));
   }) as typeof fetch;
   try {
      return { result: await work(), calls };
   } finally {
      globalThis.fetch = real;
      for (const [k, v] of before) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
   }
};
const PREFER = { prefer: ['DISCORD_REQUESTS_WEBHOOK_URL'] };

Deno.test('a post asks the rules first: silent, not posted, or no answer', async () => {
   const post = () => postDiscord({ content: '📅 Digest\nline' }, PREFER);
   const silent = await run(post, { on: true, send: true, silent: true });
   assertEquals(silent.calls[0].url, 'https://db.example/rest/v1/rpc/team_post_plan');
   assertEquals(silent.calls[0].body, { p_chat_id: 'discord:REQUESTS', p_text: '📅 Digest', p_has_action_buttons: false });
   assertEquals([silent.calls[1].body.flags, silent.result], [4096, true]);

   const dropped = await run(post, { on: true, send: false, silent: false });
   // Held by a rule = handled: true, so a caller that tries again on false does not.
   assertEquals([dropped.calls.length, dropped.result], [1, true]);

   for (const plan of ['down', { on: false, send: false, silent: true }]) {
      const as = await run(post, plan);
      assertEquals([as.calls.length, as.result, 'flags' in as.calls[1].body], [2, true, false]);
   }
});

Deno.test('a remembered post always goes out, in its own form', async () => {
   const svc = fakeSvc({ admin_message_refs: [] });
   const { calls } = await run(() => postDiscord({ content: 'Card\nline' }, { ...PREFER, ref: { svc, kind: 'loan', refId: 'L1' } }), { on: true, send: false, silent: true });
   assertEquals(calls[0].body.p_has_action_buttons, true);
   assertEquals([calls[1].body.content, calls[1].body.embeds, calls[1].body.flags], ['Card\nline', undefined, 4096]);
   assertEquals(svc.rows.admin_message_refs[0].original_payload, { content: 'Card\nline' });
});

// ---- One post per event --------------------------------------------------------------------------

const TX = `0x${'a'.repeat(64)}`;
const LINK = `🔗 [See the payment](https://basescan.org/tx/${TX})`;
const ref = (title: string, over = {}) => ({
   kind: 'loan',
   ref_id: 'l1',
   channel: 'discord',
   webhook_key: 'DISCORD_REQUESTS_WEBHOOK_URL',
   message_id: '777',
   original_text: null,
   original_payload: { embeds: [{ title, description: 'Tala asks $20' }] },
   ...over
});
const scene = (refs: Record<string, unknown>[], repayment = 'Unpaid') =>
   fakeSvc({
      loans: [
         {
            id: 'l1', tracking_id: 'T-1', borrower_user_id: 'u1', lender_user_id: 'u2', loan_amount: 20, total_repayment_amount: 22, repaid_amount: 0,
            due_date: '2026-11-20T00:00:00.000Z', due_timezone: 'Asia/Manila', hash: [TX], is_test: false, loan_status: 'Lent', repayment_status: repayment, funded_at: '2026-11-01T00:00:00.000Z'
         }
      ],
      users: [{ id: 'u1', username: 'tala', telegram_username: null, messenger_psid: null }, { id: 'u2', username: 'hiraya', telegram_username: null, messenger_psid: null }],
      telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '-100' }],
      loan_notifications: [],
      admin_message_refs: refs
   });
const funded = async (svc: FakeSvc, edit = 200) => {
   const { calls } = await run(() => postLoanFundedToTeam(svc, 'l1'), undefined, edit);
   const discord = calls.filter((c) => c.url.startsWith(HOOK));
   return { discord, methods: discord.map((c) => c.method), telegram: calls.filter((c) => c.url.includes('telegram')).map((c) => String(c.body.text)) };
};

Deno.test('funded: the request card says so, with the payment, and there is no second post', async () => {
   const svc = scene([ref('💸 New loan request'), ref('x', { channel: 'telegram', message_id: '5', webhook_key: null })]);
   const { discord, methods, telegram } = await funded(svc);
   assertEquals(methods, ['PATCH']);
   const [embed] = discord[0].body.embeds as Array<{ title: string; description: string }>;
   assertEquals([embed.title, embed.description], ['✅ FUNDED by @hiraya · 💸 New loan request', `Tala asks $20\n${LINK}`]);
   // Saved with the card, without the stamp: REPAID later starts from the original.
   assertEquals(svc.rows.admin_message_refs[0].original_payload, { embeds: [{ title: '💸 New loan request', description: `Tala asks $20\n${LINK}` }] });
   assertEquals(telegram.length, 1);
   assert(telegram[0].includes('was funded 20.00 USDC by hiraya'));
});

Deno.test('funded: no card, a failed edit, only a payment warning, or paid already = the post as before', async () => {
   assertEquals((await funded(scene([]))).methods, ['POST']);
   assertEquals((await funded(scene([ref('💸 New loan request')]), 404)).methods, ['PATCH', 'POST']);
   assertEquals((await funded(scene([ref('⚠️ T-1: check who paid')]))).methods, ['POST']);
   assertEquals((await funded(scene([ref('💸 New loan request')], 'Partial'))).methods, ['POST']);
   for (const refs of [[], [ref('💸 New loan request')]]) assertEquals((await funded(scene(refs))).telegram.length, 1);
});

Deno.test('funded: the card in the team group says it, so Telegram gets no third post; no such card = the post', async () => {
   const told = async (chat: string) => {
      const svc = scene([ref('💸 New loan request'), ref('x', { channel: 'telegram', chat_id: chat, message_id: '5', webhook_key: null })]);
      svc.rows.telegram_bot_settings.push({ key: 'team_group_chat_id', value: '-200' });
      const { telegram } = await funded(svc);
      return [telegram.length, svc.rows.loan_notifications.length];
   };
   // Claimed either way: it never comes later.
   assertEquals(await told('-200'), [0, 1]);
   // Only the card in Approvals & Risk: that one is stamped without a sound, so the post still goes.
   assertEquals(await told('-100'), [1, 1]);
});

Deno.test('the payment link is added once, and never without a payment', () => {
   const card = { embeds: [{ title: 'a', description: 'b' }] };
   const once = withPaymentLink(card, 'https://basescan.org/tx/1');
   assertEquals(withPaymentLink(once, 'https://basescan.org/tx/1'), once);
   assertEquals(withPaymentLink(card, ''), card);
});

Deno.test('stamping counts the Discord cards that really were edited', async () => {
   const svc = () => fakeSvc({ admin_message_refs: [ref('a'), ref('b', { channel: 'telegram', chat_id: '-1', webhook_key: null, message_id: '5' })] });
   const stamp = (edit: number) => run(() => stampCardsCounted(svc(), 'loan', 'l1', '✅ OK', { by: '@x' }), undefined, edit);
   assertEquals((await stamp(200)).result, { stamped: 2, discord: 1 });
   assertEquals((await stamp(404)).result, { stamped: 2, discord: 0 });
   assertEquals((await run(() => stampCardsCounted(fakeSvc({}), 'loan', 'l1', 'x'))).result, { stamped: 0, discord: 0 });
});

Deno.test('after a decision: no new line when the card on Discord was edited, the line when it was not', async () => {
   const decide = async (refs: Record<string, unknown>[], edit = 200) => {
      const svc = fakeSvc({ users: [{ id: 'u1', username: 'tala', display_name: 'Tala', messenger_verified_at: null }], contact_verification_codes: [], admin_message_refs: refs });
      Deno.env.set('DISCORD_KYC_WEBHOOK_URL', HOOK);
      try {
         const { calls, result } = await run(() => markMessengerVerified(svc, 'u1', '@hiraya'), undefined, edit);
         assertEquals((result as { ok: boolean }).ok, true);
         return calls.filter((c) => c.url.startsWith(HOOK)).map((c) => c.method);
      } finally {
         Deno.env.delete('DISCORD_KYC_WEBHOOK_URL');
      }
   };
   const card = () => ref('📵 Facebook not confirmed — Tala', { kind: 'messenger', ref_id: 'u1' });
   assertEquals(await decide([card()]), ['PATCH']);
   assertEquals(await decide([card()], 404), ['PATCH', 'POST']);
   assertEquals(await decide([]), ['POST']);
});

// ---- Team card -----------------------------------------------------------------------------------

const teamCard = (over: Partial<TeamCard>): TeamCard => ({ title: 'T', url: ADMIN, tone: 'plain', facts: [], checks: [], buttons: [], ...over });

Deno.test('team card: facts are fields, checks stay on top', () => {
   const [embed] = toDiscord(teamCard({ checks: ['Look'], facts: [{ label: 'Job', value: 'Cashier' }, { label: 'Paper', value: 'w'.repeat(60) }, { label: 'Note', value: '' }] })).embeds!;
   assertEquals(embed.description, '**👀 Look at this first**\n• Look');
   assertEquals(embed.fields, [
      { name: 'Job', value: 'Cashier', inline: true },
      { name: 'Paper', value: 'w'.repeat(60), inline: false },
      { name: 'Note', value: '—', inline: true }
   ]);
   assertEquals('description' in toDiscord(teamCard({ facts: [{ label: 'a', value: 'b' }] })).embeds![0], false);
});

Deno.test('team card: a tenth fact stays in the text, and it never gets too big for Discord', () => {
   const facts = Array.from({ length: 11 }, (_, i) => ({ label: `L${i}`, value: `v${i}` }));
   const [embed] = toDiscord(teamCard({ facts })).embeds!;
   assertEquals([embed.fields!.length, embed.description], [9, '**L9:** v9\n**L10:** v10']);
   const big = toDiscord(teamCard({ facts: facts.map((f) => ({ ...f, value: '*'.repeat(2000) })), checks: ['c'.repeat(5000)], footer: 'f'.repeat(400) })).embeds![0];
   const size = big.title!.length + big.description!.length + big.footer!.text.length + big.fields!.reduce((n, f) => n + f.name.length + f.value.length, 0);
   assert(size <= 4600 && factFields(facts).every((f) => f.value.length <= 1024));
});
