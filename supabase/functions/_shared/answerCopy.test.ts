import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type CopyItem, copyText, isAnswerCopy } from './answerCopy.ts';
import { chatLines, chatText, worthReading } from './chatAnswers.ts';

Deno.env.set('TELEGRAM_BOT_TOKEN', Deno.env.get('TELEGRAM_BOT_TOKEN') ?? 'test-token');
const { runAnswerCopies } = await import('./answerCopyRun.ts');

const NOW = Date.parse('2026-12-28T06:00:00Z');
const item = (o: Partial<CopyItem> = {}): CopyItem => ({ ref: 'paper:d1:p1:aa', q: 'Did you edit this photo?', a: 'No', ...o });
const say = (items: CopyItem[], o: Partial<Parameters<typeof copyText>[0]> = {}) =>
   copyText({ lang: 'en', first: 'Ana', items, open: 0, ...o });

Deno.test('one message: what was asked, what they answered, nice job', () => {
   const c = say([item(), item({ ref: 'paper:d1:p2:bb', q: 'Please send a screenshot of the chat.', a: null, files: 1 })]);
   assertEquals(
      c?.text,
      [
         'Hi Ana! You answered our questions in the Moodeng app. Here is a copy:',
         '1️⃣ Did you edit this photo?\n➡️ No',
         '2️⃣ Please send a screenshot of the chat.\n➡️ You sent it ✅',
         'Nice job! 👍 We got your answers.'
      ].join('\n\n')
   );
   assertEquals(c?.refs, ['paper:d1:p1:aa', 'paper:d1:p2:bb']);
});

Deno.test('something is still open: how many, and where. No praise yet', () => {
   assert(say([item()], { open: 1 })!.text.endsWith('Thank you! 1 question is still open in the app 👉 https://moodeng.app/dashboard'));
   assert(say([item()], { open: 3 })!.text.includes('3 questions are still open'));
   assert(!say([item()], { open: 1 })!.text.includes('Nice job'));
});

Deno.test('a paper they cannot send: thanks, no praise', () => {
   const c = say([item({ q: 'Payslips for the whole month', a: 'The site is down', missing: true })])!;
   assert(c.text.includes('➡️ You can’t send it: “The site is down”') && c.text.endsWith('Thank you for telling us. We got your answers.'));
   for (const a of ['I don’t have this', "sorry I can't provide payslip", 'I cannot send it', 'Wala po akong payslip'])
      assert(!say([item({ a })])!.text.includes('Nice job'), a);
   assert(say([item({ a: 'I work at a canteen' })])!.text.includes('Nice job'));
});

Deno.test('video, several files, files with words', () => {
   assert(say([item({ a: null, video: true })])!.text.includes('➡️ You answered in a video ✅'));
   assert(say([item({ a: 'here they are', files: 3 })])!.text.includes('➡️ You sent 3 files ✅ here they are'));
});

Deno.test('a password or a code is left out, long numbers are hidden', () => {
   assertEquals(say([item({ q: 'What is the password of this file?', a: 'abc123' })]), null);
   assertEquals(say([item({ a: 'my OTP is 123456' })]), null);
   const c = say([item({ q: 'What is the password?', a: 'x' }), item({ ref: 'b', a: '09171234567' })], {
      hide: (s) => s.replace(/\d{9,}/, '…4567')
   })!;
   assert(c.text.includes('1️⃣ Did you edit') && c.text.includes('➡️ …4567') && !c.text.includes('password'));
   assertEquals(c.refs, ['b']);
});

Deno.test('a question about betting is never written in their chat; what they say themselves stays', () => {
   for (const q of [
      'Could you tell us more about the gaming or betting transfers on your account?',
      'We noticed about ₱500 went to BingoPlus this month. Is that you?',
      'Do you play online casino, sabong or any betting games with money?',
      'Nagsusugal ka ba o tumataya online?'
   ])
      assertEquals(say([item({ q })]), null, q);
   for (const q of ['Between November 27 and 28 several deposits arrived. Were those from work?', 'Is it better to call you at night?'])
      assert(say([item({ q })]), q);
   assert(say([item({ q: 'Who did you send ₱500 to?', a: 'my partner plays bingo' })])!.text.includes('plays bingo'));
});

Deno.test('Tagalog and Indonesian', () => {
   const fil = say([item()], { lang: 'fil', first: null })!.text;
   assert(fil.startsWith('Hi! Sinagot mo ang mga tanong namin') && fil.endsWith('Ang galing! 👍 Natanggap namin ang mga sagot mo.'));
   assert(say([item()], { lang: 'fil', open: 2 })!.text.includes('May 2 pang tanong sa app'));
   assert(say([item()], { lang: 'id' })!.text.includes('Ini salinannya:'));
   for (const lang of ['en', 'fil', 'id'] as const) assert(isAnswerCopy(say([item()], { lang })!.text));
   assert(!isAnswerCopy('Did you edit this photo?') && !isAnswerCopy(null));
});

Deno.test('never longer than Messenger takes; what does not fit stays for the next one', () => {
   const many = Array.from({ length: 12 }, (_, n) => item({ ref: `r${n}`, q: `${n} ${'q '.repeat(300)}`, a: 'a '.repeat(400) }));
   const c = say(many, { open: 4 })!;
   assert(c.text.length < 1900 && c.refs.length >= 3 && c.refs.length < 12, `${c.text.length} ${c.refs.length}`);
   assertEquals(say(Array.from({ length: 12 }, (_, n) => item({ ref: `s${n}`, q: `Question ${n}?` })))!.refs.length, 8);
});

Deno.test('the same question about two papers with the same answer is said once, and both are done', () => {
   const c = say([item(), item({ ref: 'paper:d2:p1:aa' }), item({ ref: 'paper:d3:p1:bb', a: 'Yes, cropped' })])!;
   assertEquals(c.text.split('Did you edit this photo?').length - 1, 2);
   assert(c.text.includes('2️⃣ Did you edit this photo?\n➡️ Yes, cropped'));
   assertEquals(c.refs, ['paper:d1:p1:aa', 'paper:d2:p1:aa', 'paper:d3:p1:bb']);
});

Deno.test('the reader of chat answers takes a copy for an automatic message, also one uploaded before this', () => {
   const at = (m: number) => new Date(NOW - m * 60_000).toISOString();
   const chat = [
      { mid: 'a', at: at(20), text: say([item()])!.text, fromPerson: false, source: 'web' },
      { mid: 'b', at: at(10), text: 'Yes', fromPerson: true }
   ];
   // deno-lint-ignore no-explicit-any
   const lines = chatLines(chat as any, at(30));
   assert(chatText(lines).startsWith('[1] AUTOMATIC'));
   assertEquals(worthReading(lines), false);
});

type Row = Record<string, unknown>;
const due = (o: Row = {}): Row => ({
   user_id: 'u1',
   contact_id: 'c1',
   name: 'Ana Reyes',
   locale: 'en',
   market: 'PH',
   open_count: 0,
   open_doc: null,
   items: [item()],
   skip: null,
   ...o
});
const world = (rows: Row[], o: { claim?: boolean; sent?: { ok: boolean; reason?: string }; team?: boolean } = {}) => {
   const log: string[] = [];
   const sent: string[] = [];
   const svc = {
      rpc: (name: string, args: Row) => {
         log.push(name === 'app_answers_due' ? `due ${JSON.stringify(args.p_users)}` : `claim ${(args.p_refs as string[]).join(',')}`);
         return Promise.resolve({ data: name === 'app_answers_due' ? rows : (o.claim ?? true), error: null });
      },
      from: (table: string) => ({
         update: (v: Row) => ({
            in: (_c: string, refs: string[]) => (log.push(`${table} ${v.result} ${refs.join(',')}`), Promise.resolve({ error: null })),
            eq: (_c: string, id: string) => (log.push(`${table} ${Object.keys(v)[0]} ${id}`), Promise.resolve({ error: null }))
         })
      })
   };
   const out = {
      send: (_to: unknown, m: { text?: string }) => (log.push('send'), sent.push(m.text ?? ''), Promise.resolve(o.sent ?? { ok: true })),
      teamStepIn: () => Promise.resolve(o.team ?? false)
   };
   // deno-lint-ignore no-explicit-any
   return { log, sent, run: (p: Row = {}) => runAnswerCopies(svc as any, p, NOW, out as any) };
};

Deno.test('run: written down first, then sent, then the result', async () => {
   const w = world([due()]);
   assertEquals((await w.run()).sent, 1);
   assertEquals(w.log, ['due null', 'claim paper:d1:p1:aa', 'send', 'app_answer_copies sent paper:d1:p1:aa']);
   assert(w.sent[0].startsWith('Hi Ana!'));
});

Deno.test('run: another run has it, the team is in the chat: nothing goes out', async () => {
   const taken = world([due()], { claim: false });
   assertEquals([(await taken.run()).sent, taken.sent.length], [0, 0]);
   const team = world([due()], { team: true });
   await team.run();
   assertEquals([team.sent.length, team.log.length], [0, 1]);
});

Deno.test('run: Messenger did not take it: the reason is kept, not sent again', async () => {
   const w = world([due({ open_count: 1, open_doc: 'd1' })], { sent: { ok: false, reason: 'send_failed' } });
   assertEquals((await w.run()).sent, 0);
   assertEquals(w.log.slice(2), ['send', 'app_answer_copies send_failed paper:d1:p1:aa']);
});

Deno.test('run: a question is still open: the reminder about it waits', async () => {
   const w = world([due({ open_count: 1, open_doc: 'd1' })]);
   await w.run();
   assertEquals(w.log.at(-1), 'income_documents questions_tried_at d1');
});

Deno.test('run: only a password: nothing is sent, and it is not looked at again', async () => {
   const w = world([due({ items: [item({ q: 'What is the password?', a: 'abc' })] })]);
   await w.run();
   assertEquals(w.log, ['due null', 'claim paper:d1:p1:aa', 'app_answer_copies left out paper:d1:p1:aa']);
});

Deno.test('run: a dry look sends and saves nothing, and says why not', async () => {
   const w = world([due({ skip: 'team_in_chat' }), due({ user_id: 'u2' })]);
   const r = (await w.run({ dry: true, ids: ['u1', 'u2'] })) as { sent: number; results: Array<{ why: string; text: string }> };
   assertEquals([r.sent, r.results.map((x) => x.why)], [0, ['team_in_chat', 'would_send']]);
   assert(r.results[0].text.includes('Here is a copy'));
   assertEquals(w.log, ['due ["u1","u2"]']);
});
