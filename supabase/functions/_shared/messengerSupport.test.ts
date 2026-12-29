import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { closedAnswer } from './closedWords.ts';
import {
   answerClosed,
   closedAnswerFor,
   closedDeps,
   formatJourney,
   looksStuck,
   bangkokHour,
   borrowCardImage,
   buildAutoReply,
   buildMessengerPing,
   formatIncomeDocStatus,
   incomeDocRedText,
   isSupportMessage,
   isTeamOnline,
   signUpUrl
} from './messengerSupport.ts';

const msg = (text: string | null, extra: Partial<{ hasAttachment: boolean; isButtonTap: boolean; codes: string[] }> = {}) => ({
   text,
   hasAttachment: false,
   isButtonTap: false,
   codes: [] as string[],
   ...extra
});

Deno.test('only real questions become tickets', () => {
   assert(isSupportMessage(msg('how do I repay?')));
   assert(isSupportMessage(msg(null, { hasAttachment: true })));
   assert(!isSupportMessage(msg('Get started')));
   assert(!isSupportMessage(msg('Menu')));
   assert(!isSupportMessage(msg('"menu"')));
   assert(isSupportMessage(msg('menu for repaying?')));
   assert(!isSupportMessage(msg('  ')));
   assert(!isSupportMessage(msg('MDNG-7E22BE', { codes: ['MDNG-7E22BE'] })));
   assert(!isSupportMessage(msg("I'll be there", { isButtonTap: true })));
});

Deno.test('team hours are 10 AM – 10 PM Bangkok', () => {
   assertEquals(bangkokHour(Date.parse('2026-10-23T03:00:00Z')), 10);
   assert(isTeamOnline(Date.parse('2026-10-23T03:00:00Z'))); // 10:00 Bangkok
   assert(isTeamOnline(Date.parse('2026-10-23T14:59:00Z'))); // 21:59
   assert(!isTeamOnline(Date.parse('2026-10-23T15:00:00Z'))); // 22:00
   assert(!isTeamOnline(Date.parse('2026-10-23T02:59:00Z'))); // 09:59
});

Deno.test('auto-reply: offline notice, and the sign-up card only for people without an account', () => {
   const night = buildAutoReply({ at: Date.parse('2026-10-23T17:00:00Z'), firstName: 'Ana', registered: false });
   assert(night.text.startsWith('Hi Ana! 👋'));
   assert(night.text.includes('offline right now'));
   assertEquals(night.card?.button.url, signUpUrl('en'));
   assertEquals(night.card?.imageUrl, borrowCardImage('en'));

   const day = buildAutoReply({ at: Date.parse('2026-10-23T05:00:00Z'), firstName: null, registered: true });
   assert(day.text.includes('will reply right here soon'));
   assertEquals(day.card, undefined);
});

Deno.test('auto-reply in Filipino, with Filipino links', () => {
   const fil = buildAutoReply({ at: Date.parse('2026-10-23T05:00:00Z'), firstName: 'Ana', registered: false, locale: 'fil' });
   assert(fil.text.includes('Salamat sa mensahe mo'));
   assert(fil.card?.button.url.includes('lang=fil'));
   assert(fil.card!.button.title.length <= 20);
   assertEquals(fil.card?.imageUrl, borrowCardImage('fil'));
});

Deno.test('Telegram ping names the sender and links the inbox', () => {
   const guest = buildMessengerPing({ facebookName: 'Ana Cruz', borrower: null, body: 'how do I borrow?', startsConversation: true });
   assert(guest.text.startsWith('💬 New Messenger chat from Ana Cruz (no Moodeng account yet):'));
   assert(guest.text.includes('> how do I borrow?'));
   assertEquals(guest.keyboard.length, 1);

   const borrower = buildMessengerPing({
      facebookName: 'Ana Cruz',
      borrower: { id: 'u1', username: 'ana', email: null, display_name: 'Ana', cs: 2 },
      body: 'paid already',
      startsConversation: false
   });
   assert(borrower.text.startsWith('💬 Ana @ana on Messenger:'));
   assertEquals(borrower.keyboard.length, 2);
});

Deno.test('Telegram ping drops Facebook photo links', () => {
   const ping = buildMessengerPing({
      facebookName: 'Ana',
      borrower: null,
      body: 'https://scontent.xx.fbcdn.net/v/t1.15752-9/1_n.jpg?_nc_cat=108\n📎 Sent a photo or file on Messenger — open the Page inbox to see it.',
      startsConversation: false
   });
   assert(!ping.text.includes('fbcdn'));
   assert(ping.text.includes('> 📎 Sent a photo'));
});

Deno.test('proof-of-income status line for the team', () => {
   const now = Date.parse('2026-11-02T10:00:00Z');
   const line = formatIncomeDocStatus(
      { created_at: '2026-11-02T08:00:00Z', status: 'failed', verdict: 'resend', resend_reason: 'not_financial', decision: null, risk: 'red' },
      now
   );
   assertEquals(line, '📄 Proof of income · sent 2h ago · ↩️ asked to resend (not financial) · 🚨 fraud signs');
   assert(formatIncomeDocStatus({ created_at: '2026-11-02T09:50:00Z', status: 'done', verdict: 'looks_good', resend_reason: null, decision: 'approved', risk: 'green' }, now).includes('✅ approved'));
   const ping = buildMessengerPing({ facebookName: 'Ana', borrower: null, body: 'hi', startsConversation: true, incomeDoc: line });
   assert(ping.text.includes('🚨 fraud signs'));
   assertEquals(ping.keyboard.at(-1)?.[0]?.text, '📄 Income docs');
});

Deno.test('looksStuck catches "not working" in English and Taglish, not normal chat', () => {
   for (const yes of ['Still not working', "it doesn't work", "I can't book", 'Hindi gumagana', 'ayaw ma-upload', 'nag error po', 'stuck here']) {
      assert(looksStuck(yes), yes);
   }
   for (const no of ['Ok thank you', 'I try', 'Hi there', 'working po ako as VA', 'when is payday']) assert(!looksStuck(no), no);
});

Deno.test('formatJourney says where they are', () => {
   const now = Date.parse('2026-11-23T12:00:00Z');
   const text = formatJourney(
      { loanAccess: 'none', prescreen: 'good', callStartsAt: null, callOutcome: null, idStatus: null, incomeDoc: '📄 Proof of income · ↩️ asked to resend' },
      now
   );
   assert(text.includes('🔒 Not approved to borrow yet'));
   assert(text.includes('✅ Good fit (pre-screen)'));
   assert(text.includes('📞 No call booked'));
   assert(text.includes('🪪 ID check not done'));
   assert(text.includes('asked to resend'));
   assert(!formatJourney({ loanAccess: 'approved', prescreen: 'good', callStartsAt: null, callOutcome: null, idStatus: null, incomeDoc: null }, now).includes('📞'));
});

Deno.test('proof-of-income red label: gambling alone is not fraud signs', () => {
   const g = { code: 'gambling', severity: 'red' };
   const other = { code: 'made_in_editor', severity: 'red' };
   assertEquals(incomeDocRedText('red', [g]), ' · 🎰 gambling');
   assertEquals(incomeDocRedText('red', [g, other]), ' · 🚨 fraud signs · 🎰 gambling');
   assertEquals(incomeDocRedText('red', [other]), ' · 🚨 fraud signs');
   assertEquals(incomeDocRedText('red', []), ' · 🚨 fraud signs');
   assertEquals(incomeDocRedText('red', undefined), ' · 🚨 fraud signs');
   assertEquals(incomeDocRedText('green', [g, other]), '');
   const now = Date.parse('2026-11-02T10:00:00Z');
   const line = formatIncomeDocStatus(
      { created_at: '2026-11-02T09:00:00Z', status: 'done', verdict: 'needs_review', resend_reason: null, decision: null, risk: 'red', flags: [g] },
      now
   );
   assertEquals(line, '📄 Proof of income · sent 1h ago · ⚠️ needs your review · 🎰 gambling');
});

const REJECTED = { user_role: 'borrower', loan_access_status: 'rejected', loan_access_retry_at: null };

Deno.test('closed answer: only for a borrower turned down for good, switch on, nobody of the team in the chat', () => {
   const ask = { user: REJECTED, kind: 'applied' as const, locale: 'en' as const, firstName: 'Ana', on: true, teamWroteRecently: false };
   assertEquals(closedAnswerFor(ask), closedAnswer('applied', 'en', 'Ana'));
   assertEquals(closedAnswerFor({ ...ask, user: { ...REJECTED, user_role: null }, kind: 'repaid', locale: 'fil' }), closedAnswer('repaid', 'fil', 'Ana'));
   assertEquals(closedAnswerFor({ ...ask, user: { ...REJECTED, loan_access_retry_at: '2027-02-01T00:00:00Z' } }), null);
   assertEquals(closedAnswerFor({ ...ask, user: { ...REJECTED, user_role: 'lender' } }), null);
   assertEquals(closedAnswerFor({ ...ask, user: { ...REJECTED, loan_access_status: 'approved' } }), null);
   assertEquals(closedAnswerFor({ ...ask, user: null }), null);
   for (const kind of ['owing', 'old_loan', 'unknown'] as const) assertEquals(closedAnswerFor({ ...ask, kind }), null);
   assertEquals(closedAnswerFor({ ...ask, on: false }), null);
   assertEquals(closedAnswerFor({ ...ask, teamWroteRecently: true }), null);
});

// A chat with a made-up person: small stand-ins for the tables answerClosed reads, and what it sent.
const closedChat = (o: { user?: Record<string, unknown>; loans?: unknown[]; loansError?: boolean; off?: boolean; team?: boolean; sendOk?: boolean } = {}) => {
   const at = Date.parse('2026-12-30T05:00:00Z');
   const state = { team: o.team ?? false, sendOk: o.sendOk ?? true, said: null as string | null, sent: [] as string[], saved: [] as Array<Record<string, unknown>> };
   const read = (table: string) =>
      table === 'loans'
         ? { data: o.loansError ? null : (o.loans ?? []), error: o.loansError ? { message: 'down' } : null }
         : table === 'old_loan_plans'
           ? { data: [], error: null }
           : { data: table === 'telegram_bot_settings' && o.off ? { value: 'off' } : table === 'messenger_said' && state.said ? { said_at: state.said } : null, error: null };
   // deno-lint-ignore no-explicit-any
   const svc: any = {
      from: (table: string) => {
         let deleting = false;
         // deno-lint-ignore no-explicit-any
         const q: any = {
            select: () => q,
            eq: () => q,
            delete: () => ((deleting = true), q),
            insert: (row: Record<string, unknown>) => (state.saved.push(row), Promise.resolve({ error: null })),
            maybeSingle: () => Promise.resolve(read(table)),
            // deno-lint-ignore no-explicit-any
            then: (ok: any, bad: any) => {
               if (deleting) state.said = null;
               return Promise.resolve(read(table)).then(ok, bad);
            }
         };
         return q;
      },
      rpc: () => {
         if (state.said) return Promise.resolve({ data: false, error: null });
         state.said = new Date(at).toISOString();
         return Promise.resolve({ data: true, error: null });
      }
   };
   const deps: typeof closedDeps = {
      teamStepIn: () => Promise.resolve(state.team),
      send: (_contact, content) => {
         if (state.sendOk) state.sent.push(content.text ?? '');
         return Promise.resolve(state.sendOk ? { ok: true } : { ok: false, reason: 'send_failed' });
      }
   };
   const borrower = { id: 'u1', username: 'ana', email: null, display_name: 'Ana', cs: 1, ...REJECTED, ...o.user };
   const write = (hidden = false) => answerClosed(svc, { borrower, contactId: 'c1', conversationId: 'v1', facebookName: 'Ana Cruz', hidden, at }, deps);
   return { state, write };
};

Deno.test('closed answer: sent once, saved in the ticket, and never "George or Emma will reply" after it', async () => {
   const c = closedChat();
   assertEquals(await c.write(), { state: 'answered', firstReply: false });
   assertEquals(await c.write(), { state: 'answered_before', firstReply: false });
   assertEquals(c.state.sent, [closedAnswer('applied', 'en', 'Ana')]);
   assertEquals(c.state.saved.map((m) => [m.sender, m.conversation_id]), [['system', 'v1']]);
});

Deno.test('closed answer: the team is in the chat, a failed send or a hidden password do not use it up', async () => {
   const c = closedChat({ team: true });
   assertEquals(await c.write(), { state: 'quiet', firstReply: false });
   c.state.team = false;
   assertEquals(await c.write(true), { state: 'quiet', firstReply: false });
   c.state.sendOk = false;
   assertEquals(await c.write(), { state: 'quiet', firstReply: false });
   assertEquals([c.state.said, c.state.saved.length], [null, 0]);
   c.state.sendOk = true;
   assertEquals((await c.write()).state, 'answered');
});

Deno.test('closed answer: money still to pay, loans not readable or switch off = the usual first reply; others untouched', async () => {
   const open = [{ loan_status: 'Lent', repayment_status: 'Unpaid' }];
   for (const o of [{ loans: open }, { loansError: true }, { off: true }]) {
      const c = closedChat(o);
      assertEquals(await c.write(), { state: 'quiet', firstReply: true });
      assertEquals(c.state.sent, []);
   }
   for (const user of [{ loan_access_status: 'approved' }, { user_role: 'lender' }, { loan_access_retry_at: '2027-02-01T00:00:00Z' }]) {
      assertEquals(await closedChat({ user }).write(), { state: null, firstReply: true });
   }
});

Deno.test('closed answer goes out before the ping that tells the team about it', async () => {
   const src = await Deno.readTextFile(new URL('./messengerSupport.ts', import.meta.url));
   const ticket = src.slice(src.indexOf('export const openMessengerTicket'));
   assert(ticket.indexOf('await answerClosed(') < ticket.indexOf('await pingTeam('));
   assert(ticket.indexOf('if (!closed.firstReply) return;') < ticket.indexOf('await smartAckText('));
});

Deno.test('Telegram ping: one line for someone turned down for good, nobody else', () => {
   const ask = { facebookName: 'Ana Cruz', borrower: null, body: 'why?', startsConversation: true };
   const end = '\nReply from the Discord ticket or the Page inbox.';
   const lines = {
      answered: '🚫 Turned down for good. The bot gave the kind answer, with no reason. Never tell them why.',
      answered_before: '🚫 Turned down for good. They got the kind answer before. Never tell them why.',
      quiet: '🚫 Turned down for good. Never tell them why.'
   };
   for (const state of ['answered', 'answered_before', 'quiet'] as const) {
      assert(buildMessengerPing({ ...ask, closed: state }).text.endsWith(`\n${lines[state]}${end}`));
   }
   assert(!buildMessengerPing(ask).text.includes('🚫'));
   assert(!buildMessengerPing({ ...ask, closed: null }).text.includes('🚫'));
});
