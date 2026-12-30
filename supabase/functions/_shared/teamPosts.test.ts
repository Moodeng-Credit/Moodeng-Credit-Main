import { LYING_NOTE } from './geminiPreScreen.ts';
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { buttonsAsLinks, discordWebhookUrl, editDiscordMessage, linkButtonRow, postDiscord, renderDiscordStamped } from './discord.ts';
import { saidIncome } from './incomeLadder.ts';
import { answersPost, incomePost, leaning, plainDetail } from './incomePost.ts';
import { aiNotesOf, namesDiffer, preScreenCard, type PreScreenCardInput } from './preScreenCard.ts';
import { dateRange, money, safeCard, short, type TeamCard, toDiscord, toTelegram } from './teamCard.ts';

// Everyone here is invented.
const buttons = [{ text: '▶️ Watch and decide', url: 'https://moodeng.app/admin/pre-screening?screen=1' }];
const history = (over: Record<string, unknown> = {}, h: Record<string, unknown> = {}) =>
   ({
      readable: true,
      doc_type: 'gcash_history',
      currency: 'PHP',
      monthly_php: 15000,
      warnings: [],
      history: { lines: 40, from: '2026-11-01', to: '2026-11-30', span_days: 30, money_in: 15000, largest_in: [], bet: { count: 0, lenders: [] }, ...h },
      ...over
      // deno-lint-ignore no-explicit-any
   }) as any;
const input = (row: Partial<PreScreenCardInput['row']>, over: Partial<PreScreenCardInput> = {}): PreScreenCardInput => ({
   row: {
      name: 'Ana Reyes Cruz',
      questions: [{ id: 'job', kind: 'job' }, { id: 'job_q1', kind: 'text' }],
      answers: [{ q: 'job', text: 'Cashier' }, { q: 'job_q1', text: 'At a bakery in Iloilo' }],
      ...row
   },
   url: buttons[0].url,
   account: '@ana',
   buttons,
   ...over
});
const factOf = (card: TeamCard, label: string) => card.facts.find((f) => f.label === label)?.value ?? null;

Deno.test('short text, dates and money', () => {
   assertEquals(short('one two three four', 15), 'one two three…');
   assertEquals(dateRange('2026-05-20', '2026-06-03'), 'May 20 to Jun 3');
   assertEquals(dateRange('2025-03-02', '2026-01-07'), 'Mar 2 2025 to Jan 7 2026');
   assertEquals(dateRange('2026-11-28', null), null);
   assertEquals(money(1234.56, 'QAR'), 'QAR 1,235');
   assertEquals(money(8000), '₱8,000');
});

Deno.test('pre-screening: pay lines are quoted from the paper, the money is for its own dates', () => {
   const card = preScreenCard(
      input({
         intake_reads: {
            gcash: history(
               { doc_type: 'bank_statement' },
               { money_in: 30500, largest_in: [{ php: 14000, date: '2026-11-15', text: 'PAYROLL CREDIT ACME' }, { php: 900, date: '2026-11-20', text: 'Send money' }] }
            )
         }
      })
   );
   assertEquals(factOf(card, 'Proof'), 'Bank statement, Nov 1 to Nov 30 (30 days): ₱30,500 came in');
   assertEquals(factOf(card, 'Also'), 'Pay seen on it: ₱14,000 on Nov 15 (“PAYROLL CREDIT”)');
   assertEquals(factOf(card, 'Job'), 'Cashier · “At a bakery in Iloilo”');
   assertEquals(card.tone, 'good');
});

Deno.test('pre-screening: lying down in the video is a line to know, never a red card', () => {
   const card = preScreenCard(input({ grade: { overall: 80, graded_by: 'gemini-x', flags: [LYING_NOTE], lying_down: true } }));
   assertEquals(card.checks, ['Lying down in the video: can be a sign of how serious they are. Only a note, no points off.']);
   assertEquals([card.tone, card.aiNotes ?? []], ['check', []]);
});

Deno.test('pre-screening: two reads that disagree are called out', () => {
   const card = preScreenCard(
      input({
         intake_reads: { gcash: history({}, { money_in: 4000, span_days: 10 }) },
         grade: { graded_by: 'gemini-x', income: { files: 1, read: { readable: true, doc_type: 'gcash_history', monthly_in: 600 } } }
      })
   );
   assert(card.checks.some((c) => c.startsWith('Two AI reads')));
   assert(card.checks.includes('The history covers only 10 days'));
});

Deno.test('pre-screening: the backup grader says what it could not see; repeats and field names are gone', () => {
   const flags = [
      'says ₱20,000, document shows ₱5,000',
      'income proof shows ₱5,000 only',
      'different names: Ana Reyes Cruz vs Anna Race',
      'freetime_money answer does not match',
      'unsure when the job started',
      'unsure when their job started exactly'
   ];
   const card = preScreenCard(input({ grade: { overall: 70, graded_by: 'deepseek', flags, gambling: { count: 0, error: 'not read', names: [] } } }));
   assertEquals(card.aiNotes, ['unsure when the job started']);
   assertEquals(factOf(card, 'Not checked'), 'The AI could not see the photo or the video, or check for gambling. Look yourself.');
   assertEquals(card.footer, 'AI score 70/100 (from their words only)');
   assertEquals(aiNotesOf(['🎰 Gambling in their statement']), []);
});

Deno.test('pre-screening: gambling, another name on the paper and other lenders come first', () => {
   const card = preScreenCard(
      input(
         {
            // deno-lint-ignore no-explicit-any
            intake: { band: 'b10', debts: { has: 'no', who: [], monthly: null, late: null } } as any,
            intake_reads: { gcash: history({ holder_name: 'Ben Santos' }, { bet: { count: 2, lenders: ['Atome'] } }) },
            grade: { graded_by: 'gemini-x', gambling: { count: 3, names: [{ name: 'BingoPlus', count: 3 }] } }
         },
         { holds: ['no_read', 'late'] }
      )
   );
   assertEquals(card.tone, 'bad');
   assertEquals(card.checks.slice(0, 2), ['Gambling in their history: BingoPlus ×3', 'The paper is in the name of Ben Santos, they signed up as Ana Reyes Cruz']);
   assert(card.checks.includes('Says they owe nobody, but the history shows payments to Atome'));
   assert(card.checks.includes('A bill is more than 2 months late'));
   assert(!card.checks.includes('Proof could not be read'));
});

Deno.test('pre-screening: "not yet" is said first', () => {
   assertEquals(preScreenCard(input({}, { notYet: 'no income yet' })).checks, ['The income questions ended in “not yet”: no income yet']);
});

Deno.test('pre-screening: nothing sent, unreadable, locked', () => {
   assertEquals(factOf(preScreenCard(input({})), 'Proof'), 'None sent');
   assertEquals(factOf(preScreenCard(input({ grade: { income: { files: 2, read: { readable: false } } } })), 'Proof'), 'Sent 2 files, none could be read. Open them.');
   assertEquals(factOf(preScreenCard(input({ grade: { pdf_locked: true, income: { files: 1, read: null } } })), 'Proof'), 'A locked PDF we can’t open yet');
});

Deno.test('names: a shared surname is not the same person, a middle name is', () => {
   assertEquals(namesDiffer('Ana R. Cruz', 'Ana Reyes Cruz'), false);
   assertEquals(namesDiffer('Ben Cruz', 'Ana Reyes Cruz'), true);
   assertEquals(namesDiffer('Ana', 'Ana Reyes Cruz'), false);
});

const card: TeamCard = {
   title: 'Pre-screening: Ana',
   url: 'https://moodeng.app/x',
   tone: 'check',
   facts: [{ label: 'Job', value: '[free](https://bad.example) **boss** @everyone' }],
   checks: ['Typed in CAPS'],
   footer: 'AI score 70/100',
   buttons
};

Deno.test('discord: typed text stays plain, the title and the button open the page', () => {
   const p = toDiscord(card);
   assertEquals(p.embeds![0].url, 'https://moodeng.app/x');
   assertEquals(p.embeds![0].fields, [{ name: 'Job', value: '\\[free\\](https://bad.example) \\*\\*boss\\*\\* @everyone', inline: false }]);
   assertEquals(p.embeds![0].description, '**👀 Look at this first**\n• Typed in CAPS');
   assertEquals(p.components![0].components[0], { type: 2, style: 5, label: '▶️ Watch and decide', url: buttons[0].url });
   assert(toTelegram(card).startsWith('Pre-screening: Ana\n\n👀 Look at this first\n• Typed in CAPS\n\nJob: [free]'));
});

Deno.test('discord: the outcome keeps the buttons', () => {
   const done = renderDiscordStamped(toDiscord(card), { header: '❌ NOT A FIT', footer: 'Decided by @x' });
   assertEquals(done.components, toDiscord(card).components);
   assertEquals(done.embeds![0].title, '❌ NOT A FIT · Pre-screening: Ana');
});

const withFetch = async (answers: Array<{ status: number; body?: unknown }>, run: () => Promise<unknown>) => {
   const real = globalThis.fetch;
   // deno-lint-ignore no-explicit-any
   const calls: Array<{ url: string; method: string; body: any }> = [];
   globalThis.fetch = ((url: string, init: RequestInit) => {
      calls.push({ url: String(url), method: String(init.method), body: JSON.parse(String(init.body)) });
      const a = answers[Math.min(calls.length, answers.length) - 1];
      return Promise.resolve(new Response(JSON.stringify(a.body ?? {}), { status: a.status }));
   }) as typeof fetch;
   Deno.env.set('DISCORD_TEST_HOOK', 'https://discord.com/api/webhooks/1/a');
   try {
      await run();
   } finally {
      globalThis.fetch = real;
      Deno.env.delete('DISCORD_TEST_HOOK');
   }
   return calls;
};
const post = () => postDiscord(toDiscord(card), { prefer: ['DISCORD_TEST_HOOK'] });

Deno.test('discord: buttons shown = one request that asks for them', async () => {
   const calls = await withFetch([{ status: 200, body: { id: '9', components: [{ type: 1 }] } }], post);
   assertEquals(calls.length, 1);
   assert(calls[0].url.includes('with_components=true') && calls[0].url.includes('wait=true'));
});

Deno.test('discord: buttons refused = posted again with clickable links', async () => {
   const calls = await withFetch([{ status: 400 }, { status: 200 }], post);
   assertEquals(calls.length, 2);
   assertEquals(calls[1].body.components, undefined);
   assert(calls[1].body.embeds[0].description.endsWith(`**[▶️ Watch and decide](${buttons[0].url})**`));
});

Deno.test('discord: buttons left out = the same post gets clickable links', async () => {
   const calls = await withFetch([{ status: 200, body: { id: '9', components: [] } }, { status: 200 }], post);
   assertEquals(calls.map((c) => c.method), ['POST', 'PATCH']);
   assert(calls[1].url.endsWith('/messages/9'));
   assert(calls[1].body.embeds[0].description.includes('[▶️ Watch and decide]'));
});

Deno.test('discord: a post without buttons is sent as before', async () => {
   const calls = await withFetch([{ status: 200 }], () => postDiscord({ content: 'hi' }, { prefer: ['DISCORD_TEST_HOOK'] }));
   assertEquals(calls[0].url, 'https://discord.com/api/webhooks/1/a');
   assertEquals(linkButtonRow([]), []);
   assertEquals(buttonsAsLinks({ content: 'hi' }), { content: 'hi' });
   assertEquals(discordWebhookUrl('https://discord.com/api/webhooks/1/a', { messageId: '2' }), 'https://discord.com/api/webhooks/1/a/messages/2');
   const edits = await withFetch([{ status: 200 }], () => editDiscordMessage('DISCORD_TEST_HOOK', '2', { content: 'x' }));
   assertEquals('components' in edits[0].body, false);
});

Deno.test('a card that can’t be built still goes out with its buttons', () => {
   const c = safeCard(() => {
      throw new Error('odd data');
   }, { title: 'T', url: 'u', buttons });
   assertEquals([c.title, c.buttons.length, c.facts.length], ['T', 1, 1]);
});

const slip = {
   doc_type: 'payslip',
   extracted: { holder_name: 'Ana Reyes Cruz', currency: 'PHP', institution: 'Acme', period_start: '2026-12-01', period_end: '2026-12-15', payslip: { employer: 'Acme Inc' } },
   metrics: { total_in: 0, total_out: 0, net_pay: 9000.4, gross_pay: 10000 },
   score: 60,
   verdict: 'looks_good',
   ai_note: 'LEAN LEND (maybe, lend, maybe): long text',
   flags: [{ code: 'payslip_half_month', severity: 'info', detail: 'x' }],
   questions: [{ en: 'Please send the other payslip too.' }, { en: 'Did you edit it?' }]
};

Deno.test('proof of income: a payslip that waits', () => {
   const c = incomePost({ who: 'Ana', url: 'u', patch: slip, waiting: true, missing: ['the other payslip'], buttons });
   assertEquals(c.title, '⚠️ Proof needs your decision: Ana');
   assertEquals(factOf(c, 'Paper'), 'Payslip from Acme Inc, Dec 1 to Dec 15');
   assertEquals(factOf(c, 'It shows'), '₱9,000 take-home, ₱10,000 before deductions');
   assertEquals(factOf(c, 'We asked them'), 'Please send the other payslip too. (and 1 more)');
   assertEquals(c.checks, ['Only half a month of pay']);
   assertEquals(c.footer, 'Score 60/100 · AI opinion: leans yes');
});

Deno.test('proof of income: its own currency, no row numbers, the AI’s eye kept apart', () => {
   const c = incomePost({
      who: 'Ana',
      url: 'u',
      waiting: true,
      buttons,
      patch: {
         doc_type: 'bank_statement',
         extracted: { currency: 'QAR', institution: 'Example Wallet', period_start: '2026-02-01', period_end: '2026-04-30', holder_name: null },
         metrics: { total_in: 1000.4, total_out: 900.2 },
         flags: [
            { code: 'story_mismatch', severity: 'orange', detail: 'Doesn’t fit across their answers: x' },
            { code: 'one_big_deposit', severity: 'info', detail: '70% of money in is one deposit [T3] — could be a loan.' },
            { code: 'running_balance', severity: 'red', detail: "Running balance doesn't add up at T1, T2…." }
         ]
      }
   });
   assertEquals(factOf(c, 'It shows'), 'QAR 1,000 came in, QAR 900 went out');
   assertEquals(c.checks, ['The balance printed on the paper doesn’t add up on some lines', '70% of money in is one deposit, could be a loan.']);
   assertEquals(c.aiNotes, ['Doesn’t fit across their answers: x']);
   assertEquals(c.tone, 'bad');
});

Deno.test('proof of income: the saved income answer and the dates on file are in words', () => {
   assertEquals(['700_plus', '200_400', '25k_plus', 'odd', null].map(saidIncome), ['₱41k+', '₱12k–23k', '₱25k+', null, null]);
   const c = incomePost({ who: 'Ana', url: 'u', patch: slip, waiting: true, onFile: '🏦 Example Bank (2026-03-01 to 2026-05-31): ₱1,000 in', buttons });
   assertEquals(factOf(c, 'Already on file'), '🏦 Example Bank (Mar 1 to May 31): ₱1,000 in');
});

Deno.test('proof of income: sentences are cleaned of long decimals and computer dates', () => {
   assertEquals(
      plainDetail({ code: 'salary_landed', severity: 'info', detail: 'Payslip net pay 12345.67 landed on 2026-03-05 in Example Bank ✅' }),
      'Payslip net pay 12,346 landed on Mar 5 in Example Bank'
   );
   assertEquals([leaning('MAYBE (x)'), leaning('DECLINE (x)'), leaning(null)], ['not sure', 'no', null]);
});

Deno.test('proof of income: asked again, approved, gambling', () => {
   const t = (patch: Record<string, unknown>, over = {}) => incomePost({ who: 'Ana', url: 'u', patch, waiting: false, buttons, ...over }).title;
   assertEquals(t({ verdict: 'resend' }, { resendText: 'Too blurry.' }), '↩️ Asked to send it again: Ana');
   assertEquals(t({ verdict: 'resend', flags: [{ code: 'ai_generator', severity: 'red', detail: 'made by AI' }] }), '🚨 Possible fake, asked for a new one: Ana');
   // An AI stamp alone may be a photo enhancer.
   assertEquals(t({ verdict: 'resend', flags: [{ code: 'ai_label', severity: 'red', detail: 'AI stamp' }] }), '↩️ Asked to send it again: Ana');
   assertEquals(t({ decision: 'approved' }), '✅ Proof approved automatically: Ana');
   assertEquals(t({ decision: 'declined' }, { gamblingClosed: true }), '🚫 Turned down for gambling: Ana');
});

Deno.test('answers: question then answer', () => {
   const c = answersPost({ who: 'Ana', url: 'u', pairs: [{ asked_them: 'Who paid you?', answer: 'My boss' }, { asked_them: 'When?', answer: null }], aiNote: 'LEND', approved: false, checks: [], buttons });
   assertEquals(c.facts, [{ label: 'Who paid you', value: 'My boss' }, { label: 'When', value: 'no answer' }]);
});
