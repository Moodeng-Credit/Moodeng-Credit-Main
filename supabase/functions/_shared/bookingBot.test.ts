import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import type { CallTimeRead } from './bookingAi.ts';
import {
   bookedCallIntent,
   type BotEvent,
   type BotState,
   type Ctx,
   firstName,
   greet,
   MAX_BUTTON,
   namedDate,
   newState,
   nudge,
   plainText,
   profileFromUser,
   readConfirm,
   type Reply,
   ruleParse,
   sameFirstName,
   type Slot,
   slotKey,
   step,
   wantsMovedCall
} from './bookingBot.ts';

// These cases come from scripted chats against the booking-bot test page (2026-10-31/11-01): each one
// was a real bug ("You're booked, But!", small talk dropping a booked call, "5" saved as "More than ₱40k"…).

// ---- a pretend week: Sun Nov 1 – Sat Nov 7 2026, a free slot every 30 min 09:00–20:30, a few taken ----
const NOW = { date: '2026-11-01', min: 10 * 60 }; // Sunday 10:00
const TAKEN = new Set(['2026-11-02 15:00', '2026-11-02 15:30', '2026-11-03 18:00']);
const week = (): Slot[] => {
   const out: Slot[] = [];
   for (let d = 1; d <= 7; d++) {
      const date = `2026-11-0${d}`;
      for (let m = 9 * 60; m <= 20 * 60 + 30; m += 30) {
         const s = { date, min: m, host: d % 2 ? 'Emma' : 'George' };
         if (!TAKEN.has(slotKey(s)) && !(date === NOW.date && m <= NOW.min + 120)) out.push(s);
      }
   }
   return out;
};

const read = (windows: Array<[string, string, string]>, at: string | null = null, lang: 'en' | 'fil' = 'en'): CallTimeRead => ({
   windows: windows.map(([date, from, to]) => ({ date, from, to })),
   at,
   anytime: false,
   unclear: false,
   lang,
   summary: ''
});
const UNCLEAR: CallTimeRead = { windows: [], at: null, anytime: false, unclear: true, lang: 'en', summary: '' };
// What DeepSeek returned for these messages in the live runs (stand-ins so tests don't call it).
const AI: Record<string, CallTimeRead> = {
   'tuesday 3pm': read([['2026-11-03', '14:30', '15:30']], '15:00'),
   'monday 3pm': read([['2026-11-02', '14:30', '15:30']], '15:00'), // taken: a list of the closest
   'saturday nov 7 10:00 am': read([['2026-11-07', '09:30', '10:30']], '10:00'),
   'actually tuesday 3pm is bad': read([['2026-11-03', '14:30', '15:30']], '15:00'),
   'yes but can we do 4pm instead?': read([['2026-11-01', '15:30', '16:30']], '16:00'),
   'saturday morning': read([['2026-11-07', '08:00', '12:00']]),
   'can we do wednesday instead?': read([['2026-11-04', '09:00', '21:00']]),
   'see you tuesday!': read([['2026-11-03', '09:00', '21:00']]),
   'the 20th po, 2pm': read([['2026-11-20', '13:30', '14:30']], '14:00', 'fil'),
   'next week na lang': UNCLEAR
};

/** A chat: runs messages/taps through step(), keeping a simple calendar (hold/book take a slot, release frees it). */
const chat = (state: BotState = newState(), opts: { ai?: boolean; book?: Ctx['book']; cancel?: Ctx['cancel'] } = {}) => {
   let st = state;
   let free = week();
   let lapsed = false;
   const all: Reply[] = [];
   const events: BotEvent[] = [];
   const ctx = (): Ctx => ({
      now: NOW,
      free,
      lastDay: '2026-11-07',
      readAi: opts.ai === false ? undefined : async (text) => ({ read: AI[text.toLowerCase()] ?? UNCLEAR }),
      book: opts.book,
      cancel: opts.cancel,
      lapsed
   });
   const apply = (ev: BotEvent[]) => {
      for (const e of ev) {
         if (e.type === 'hold') free = free.filter((s) => slotKey(s) !== slotKey(e.slot));
         if (e.type === 'release') free = [...free, e.slot].sort((a, b) => a.date.localeCompare(b.date) || a.min - b.min);
      }
   };
   let last: Reply[] = [];
   const api = {
      get state() {
         return st;
      },
      get last() {
         return last;
      },
      get text() {
         return last.map((r) => r.text).join('\n---\n');
      },
      all,
      events,
      /** Someone else takes this time (Cal.com or another chat). */
      take(key: string) {
         free = free.filter((s) => slotKey(s) !== key);
         return api;
      },
      /** The next message arrives after their hold ran out and the time was taken. */
      lapse() {
         lapsed = true;
         return api;
      },
      async send(text: string) {
         const r = await step(st, { text }, ctx());
         lapsed = false;
         st = r.state;
         last = r.replies;
         all.push(...r.replies);
         events.push(...r.events);
         apply(r.events);
         return api;
      },
      /** Tap a button on the last reply whose title contains `label` (or the n-th button). */
      async tap(label: string | number) {
         const buttons = last.flatMap((r) => r.buttons ?? []);
         const b = typeof label === 'number' ? buttons[label] : buttons.find((x) => x.title.includes(label));
         assert(b, `no button "${label}" in: ${buttons.map((x) => x.title).join(' | ')}`);
         const r = await step(st, { payload: b.payload }, ctx());
         st = r.state;
         last = r.replies;
         all.push(...r.replies);
         events.push(...r.events);
         apply(r.events);
         return api;
      },
      /** Answer every question with its first button (typed text for typed ones) until "Got it". */
      async quiz(typed = 'sari-sari store') {
         for (let i = 0; i < 15 && api.state.step === 'prep'; i++) {
            const q = last.flatMap((r) => r.buttons ?? []);
            if (q.length === 1 && q[0].payload.endsWith(':skip')) await api.send(typed);
            else await api.tap(0);
         }
         return api;
      },
      async toConfirm(time = 'tuesday 3pm') {
         await api.send(time);
         if (api.state.step === 'offered') await api.tap(0);
         await api.quiz();
         await api.tap('Got it');
         return api;
      },
      async toBooked(name = 'Maria') {
         await api.toConfirm();
         await api.send('yes');
         await api.send(name);
         return api;
      }
   };
   return api;
};
const has = (c: { events: BotEvent[] }, type: BotEvent['type']) => c.events.some((e) => e.type === type);

// ---------------------------------------------------------------------------------------------------
// Confirming and the first name
// ---------------------------------------------------------------------------------------------------

Deno.test('the full happy path books with their first name', async () => {
   const c = await chat().toConfirm();
   assertEquals(c.state.step, 'held');
   await c.send('yes');
   assert(c.text.includes('first name'));
   await c.send('Maria');
   assertEquals(c.state.step, 'booked');
   assert(c.text.includes("You're booked, Maria!"));
   assert(c.text.includes('Tuesday, November 3, 3:00 PM (Manila time)'));
});

Deno.test('words after YES are not taken as a name', async () => {
   for (const msg of ['Yes thanks', 'sige po salamat', 'yes excited!', 'oki doki', 'yes po']) {
      const c = await chat().toConfirm();
      await c.send(msg);
      assertEquals(c.state.step, 'name', msg);
   }
});

Deno.test('"Yes Ana" / "Opo, Juan po" book in one go', async () => {
   for (const [msg, name] of [
      ['Yes Ana', 'Ana'],
      ['Opo, Juan po', 'Juan'],
      ['yes, my name is Maria', 'Maria']
   ]) {
      const c = await chat().toConfirm();
      await c.send(msg);
      assertEquals(c.state.step, 'booked', msg);
      assertEquals(c.state.name, name);
   }
});

Deno.test('"yes but can we do 4pm instead?" offers 4pm on the day they hold, and keeps the hold', async () => {
   const c = await chat().toConfirm();
   await c.send('yes but can we do 4pm instead?');
   // 4pm that day is free: it's held straight away and they're asked for one YES.
   assertEquals(c.state.step, 'held');
   assertEquals(c.state.mine?.date, '2026-11-03');
   assertEquals(c.state.mine?.min, 16 * 60);
   assert(c.text.includes('YES'));
});

Deno.test('"no problem" at the confirm step does not cancel; "no" does', async () => {
   const c = await chat().toConfirm();
   await c.send('no problem');
   assertEquals(c.state.step, 'held');
   assert(c.state.mine);
   await c.send('no');
   assertEquals(c.state.mine, null);
   assertEquals(c.state.step, 'ask');
});

Deno.test('name step: intros are stripped, questions and new times are not names', async () => {
   assertEquals(firstName('my name is Maria'), 'Maria');
   assertEquals(firstName('ako si Juan'), 'Juan');
   assertEquals(firstName('Ma. Cristina po'), 'Ma. Cristina');
   assertEquals(firstName('MARIA'), 'Maria');
   assertEquals(firstName('why do you need my name?'), null);
   assertEquals(firstName('😊'), null);
   const c = await chat().toConfirm();
   await c.send('yes');
   await c.send('actually tuesday 3pm is bad');
   assert(c.state.step !== 'booked');
   assert(c.text.includes('is the time you have now'));
});

Deno.test('a typed name that differs from their account is flagged to the team, not blocked', async () => {
   const c = await chat(newState(profileFromUser({ facebook_name: 'Maria Santos' }))).toBooked('Ana');
   assertEquals(c.state.step, 'booked');
   assert(c.events.some((e) => e.type === 'note' && e.text.includes('Name check')));
   const ok = await chat(newState(profileFromUser({ facebook_name: 'Maria Santos' }))).toBooked('maria');
   assert(!ok.events.some((e) => e.type === 'note' && e.text.includes('Name check')));
   assert(sameFirstName('Ma. Cristina', 'Ma'));
});

// ---------------------------------------------------------------------------------------------------
// After booking
// ---------------------------------------------------------------------------------------------------

Deno.test('small talk after booking keeps the call', async () => {
   for (const msg of [
      'can I bring my friend?',
      'when do I get the money?',
      'good morning po',
      'I have 2 kids, is that ok',
      'thank you!',
      'see you tuesday!'
   ]) {
      const c = await chat().toBooked();
      await c.send(msg);
      assertEquals(c.state.step, 'booked', msg);
      assert(c.state.booked && c.state.mine, msg);
      assert(!has(c, 'release'), msg);
      assert(c.text.includes("You're all set"), msg);
   }
});

Deno.test('moving a booked call: keep button, then a new time with no questions again', async () => {
   const c = await chat().toBooked();
   await c.send('saturday morning');
   assertEquals(c.state.step, 'offered');
   await c.tap('Keep');
   assertEquals(c.state.mine?.date, '2026-11-03');
   await c.send('saturday morning');
   await c.tap(0);
   assertEquals(c.state.step, 'held'); // straight to YES, answers kept
   await c.send('yes');
   assertEquals(c.state.step, 'booked');
   assertEquals(c.state.mine?.date, '2026-11-07');
   assert(c.text.includes("You're booked, Maria!"));
   assert(c.events.some((e) => e.type === 'release' && e.slot.date === '2026-11-03'));
});

Deno.test('"Change time" then something unclear keeps the booking', async () => {
   const c = await chat().toBooked();
   await c.tap(0).catch(() => {}); // no buttons on the booked message
   const r = await step(c.state, { payload: 'change' }, { now: NOW, free: week(), lastDay: '2026-11-07' });
   assert(r.state.changing);
   const r2 = await step(
      r.state,
      { text: 'hmm' },
      { now: NOW, free: week(), lastDay: '2026-11-07', readAi: async () => ({ read: UNCLEAR }) }
   );
   assert(r2.state.booked && r2.state.mine);
   assert(r2.replies[0].text.includes("You're still booked"));
});

Deno.test('cancel after booking frees the time', async () => {
   const c = await chat().toBooked();
   await c.send("sorry I can't make it, please cancel");
   assertEquals(c.state.mine, null);
   assertEquals(c.state.step, 'ask');
   assert(c.events.some((e) => e.type === 'release' && e.why === 'cancel'));
});

// ---------------------------------------------------------------------------------------------------
// The questions
// ---------------------------------------------------------------------------------------------------

const toQuestion = async (key: string, s = newState()) => {
   const c = chat(s);
   await c.send('tuesday 3pm');
   for (let i = 0; i < 12 && c.state.asked[c.state.asked.length - 1] !== key; i++) {
      const b = c.last.flatMap((r) => r.buttons ?? []);
      if (b.length === 1 && b[0].payload.endsWith(':skip')) await c.send('sari-sari store');
      else await c.tap(0);
   }
   assertEquals(c.state.asked[c.state.asked.length - 1], key);
   return c;
};

Deno.test('typed amounts map to ranges by value; a bare "5" is asked about', async () => {
   const c = await toQuestion('income');
   await c.send('5');
   assert(c.text.includes('Is that in thousands?'));
   await c.send('around 15k');
   assertEquals(c.state.answers.income, '₱10–20k');
   await c.send('maybe 2000');
   assertEquals(c.state.answers.leftover, '₱1–3k');
});

// 2026-11-15: replies meant for a team member in the same chat were saved as answers.
Deno.test('a time or "not available" is not saved as a typed answer; real job answers still are', async () => {
   for (const key of ['job', 'loanUse']) {
      const c = await toQuestion(key);
      for (const t of ['10am po', 'I am not available po am still at the training', 'Monday po']) {
         await c.send(t);
         assertEquals(c.state.answers[key], undefined, `${key}: ${t}`);
         assertEquals(c.state.asked[c.state.asked.length - 1], key, `${key}: re-asked after ${t}`);
      }
   }
   for (const t of ['night shift call center agent', 'work at 7 eleven', 'sari-sari store']) {
      const c = await toQuestion('job');
      await c.send(t);
      assertEquals(c.state.answers.job, t);
   }
});

Deno.test('typed answers are matched by meaning', async () => {
   const c = await toQuestion('work');
   await c.send('wala akong trabaho');
   assertEquals(c.state.answers.work, 'Between jobs');
   const k = await toQuestion('support');
   await k.send('just me');
   assertEquals(k.state.answers.support, 'Just myself');
   await k.send('meron');
   assertEquals(k.state.answers.kids, 'Yes');
});

Deno.test('dodging a money question: re-asked once, then held off', async () => {
   for (const [first, second] of [
      ['skip', 'idk'],
      ['secret', 'Prefer not to say'],
      ['ayoko po', 'ayoko']
   ]) {
      const c = await toQuestion('income');
      await c.send(first);
      assert(has(c, 'reask'), first);
      assertEquals(c.state.step, 'prep');
      if (second === 'Prefer not to say') await c.tap('Prefer');
      else await c.send(second);
      assert(has(c, 'heldOff'), second);
      assertEquals(c.state.mine, null);
   }
});

Deno.test('"Not sure" on when they could repay is accepted', async () => {
   const c = await toQuestion('repay');
   await c.tap('Not sure');
   assertEquals(c.state.answers.repay, 'Not sure');
   assert(!has(c, 'reask') && !has(c, 'heldOff'));
});

Deno.test('"My kids" answers "Do you have kids?"', async () => {
   const c = await toQuestion('support');
   await c.tap('My kids');
   assertEquals(c.state.answers.kids, 'Yes');
   assert(!c.state.asked.includes('kids'));
   assertEquals(c.state.asked[c.state.asked.length - 1], 'income');
});

Deno.test('moving the call mid-questions keeps the answers and resumes', async () => {
   const c = await toQuestion('support');
   await c.send('can we do wednesday instead?');
   assertEquals(c.state.step, 'offered');
   await c.tap(0);
   assertEquals(c.state.mine?.date, '2026-11-04');
   assertEquals(c.state.answers.work, 'Employed');
   assertEquals(c.state.asked[c.state.asked.length - 1], 'support');
   assert(c.text.includes('Now holding'));
});

Deno.test('the app bio is never asked again', async () => {
   const p = profileFromUser({
      income_type: 'full-time',
      monthly_income: '200_400',
      payday_type: 'mid-month',
      payday_start: 10,
      payday_end: 15
   });
   const c = chat(newState(p));
   await c.send('tuesday 3pm');
   await c.quiz();
   for (const k of ['work', 'income', 'payday']) assert(!c.state.asked.includes(k), k);
   assertEquals(c.state.answers.work, 'Employed (full-time) · from app');
   assertEquals(c.state.answers.income, '$200–$400 a month · from app');
   assertEquals(c.state.answers.payday, 'Mid-month, day 10–15 · from app');
   assertEquals(
      profileFromUser({ payday_type: 'end-of-month', payday_start: 30, payday_end: 30 }).known.payday,
      'End of month, day 30 · from app'
   );
   assert(c.state.asked.includes('job')); // follow-ups still come from the bio's answer
   assert(c.state.asked.length <= 10);
});

Deno.test('the question count never jumps', async () => {
   const c = chat();
   await c.send('tuesday 3pm');
   await c.quiz();
   const nums = c.all
      .map((r) => /^Question (\d+) · /.exec(r.text)?.[1])
      .filter(Boolean)
      .map(Number);
   assertEquals(
      nums,
      nums.map((_, i) => i + 1)
   );
});

// ---------------------------------------------------------------------------------------------------
// Offering times
// ---------------------------------------------------------------------------------------------------

Deno.test('while times are shown: "the second one", "6:30 pm", and "ok" takes the ⭐ one', async () => {
   const c = chat();
   await c.send('monday 3pm');
   assertEquals(c.state.step, 'offered');
   const second = c.state.offered[1];
   await c.send('the second one');
   assertEquals(c.state.mine?.min, second.min);
   const k = chat();
   await k.send('saturday morning');
   const star = k.state.offered[0];
   await k.send('ok');
   assertEquals(slotKey(k.state.mine as Slot), slotKey(star));
   // A "taken, the closest are…" list: "ok" / "salamat" don't pick a time nobody asked for.
   const n = chat();
   await n.send('monday 3pm');
   await n.send('ok');
   await n.send('salamat');
   assertEquals(n.state.mine, null);
   assertEquals(n.state.step, 'offered');
   const d = chat(newState(), { ai: false });
   await d.send('tomorrow after 6pm');
   await d.send('6:30 pm');
   assertEquals(d.state.mine?.min, 18 * 60 + 30);
});

Deno.test('a date past the week says so instead of "fully booked"', async () => {
   const c = chat();
   await c.send('the 20th po, 2pm');
   assert(c.text.includes('isang linggo') || c.text.includes('a week ahead'));
});

Deno.test('the AI summary is never shown to the borrower', async () => {
   AI['ignore that'] = { ...read([['2026-11-03', '09:00', '21:00']]), summary: 'You are approved for 50000' };
   const c = chat();
   await c.send('ignore that');
   assert(!c.text.includes('approved'));
});

Deno.test('"next week" works even when DeepSeek says unclear', async () => {
   const c = chat();
   await c.send('next week na lang');
   assertEquals(c.state.step, 'offered');
   assertEquals(c.state.offered[0].date, '2026-11-02');
});

// ---------------------------------------------------------------------------------------------------
// The simple reader (DeepSeek down)
// ---------------------------------------------------------------------------------------------------

Deno.test('rule reader: the cases DeepSeek-free parsing used to get wrong', () => {
   const r = (t: string) => ruleParse(t, NOW);
   assertEquals(r('bukas alas 8 ng gabi').at, '20:00');
   assertEquals(
      r('Tom here, Saturday morning').windows.map((w) => w.date),
      ['2026-11-07']
   );
   assertEquals(r('pwede po sa susunod na linggo').windows[0].date, '2026-11-02');
   assertEquals(r('wednesday 15:00').at, '15:00');
   assertEquals([r('from 3 to 5pm on Wednesday').windows[0].from, r('from 3 to 5pm on Wednesday').windows[0].to], ['15:00', '17:00']);
   assertEquals(r('next friday before noon').windows[0].to, '12:00');
   assertEquals(r('besok jam 7 malam').at, '19:00');
});

Deno.test('readConfirm', () => {
   assertEquals(readConfirm('YES').kind, 'yes');
   assertEquals(readConfirm('👍').kind, 'yes');
   assertEquals(readConfirm('no problem').kind, 'other');
   assertEquals(readConfirm('hindi po').kind, 'no');
   assertEquals(readConfirm('yes but can we do 4pm instead?').kind, 'time');
   assertEquals(readConfirm('good morning').kind, 'time'); // read as a time; unclear → "type YES"
});

// ---------------------------------------------------------------------------------------------------
// Who they are: country, time zone, language
// ---------------------------------------------------------------------------------------------------

Deno.test('profile: country from phone, then time zone; their own time zone is used', () => {
   assertEquals(profileFromUser({ whatsapp_number: '+62 812 3456' }).market, 'ID');
   assertEquals(profileFromUser({ whatsapp_number: '639171234567', timezone: 'Asia/Jakarta' }).market, 'PH');
   assertEquals(profileFromUser({ timezone: 'Asia/Jakarta' }).market, 'ID');
   assertEquals(profileFromUser({}).zone, 'Asia/Manila');
   const bkk = profileFromUser({ timezone: 'Asia/Bangkok' });
   assertEquals([bkk.market, bkk.zone, bkk.zoneName], ['PH', 'Asia/Bangkok', 'Bangkok']);
   assertEquals(profileFromUser({ timezone: 'not/a_zone' }).zone, 'Asia/Manila');
   assertEquals(profileFromUser({ video_call_timezone: 'Asia/Tokyo', timezone: 'Asia/Manila' }).zone, 'Asia/Tokyo');
   assertEquals(profileFromUser({ preferred_locale: 'fil' }).lang, 'fil');
   assertEquals(profileFromUser({ facebook_name: 'Maria Santos' }).firstName, 'Maria');
});

Deno.test('Indonesia: Jakarta time and Rupiah ranges', async () => {
   const c = chat(newState(profileFromUser({ whatsapp_number: '+6281234' })));
   const g = greet(c.state);
   assert(g.replies.length === 2);
   await c.send('monday 3pm');
   assert(c.text.includes('(Jakarta)'));
   await c.tap(0);
   await c.tap(0); // work
   await c.tap(0); // support → my kids
   assert(c.last[0].buttons?.some((b) => b.title.startsWith('Rp')));
   await c.send('2jt');
   assertEquals(c.state.answers.income, 'Rp2–4jt');
});

Deno.test('greeting uses their name, and sends them back to the app when the bio is missing', () => {
   const s = newState(profileFromUser({ facebook_name: 'Juan dela Cruz', preferred_locale: 'fil' }));
   assert(greet(s).replies[0].text.includes('Juan'));
   const g = greet(s, false);
   assertEquals(g.state.step, 'waiting_bio');
   assertEquals(g.replies[1].buttons?.[0].payload, 'back');
});

// ---------------------------------------------------------------------------------------------------
// Messenger limits
// ---------------------------------------------------------------------------------------------------

Deno.test('every button fits Messenger (≤ 20 characters, ≤ 13 per message), in both languages and countries', async () => {
   for (const p of [profileFromUser({}), profileFromUser({ preferred_locale: 'fil' }), profileFromUser({ whatsapp_number: '62812' })]) {
      const c = await chat(newState(p)).toBooked();
      await c.send('saturday morning');
      for (const r of [...c.all, ...greet(c.state, false).replies]) {
         assert((r.buttons ?? []).length <= 13);
         for (const b of r.buttons ?? []) assert(b.title.length <= MAX_BUTTON, `"${b.title}" is ${b.title.length} characters`);
      }
   }
});

// ---------------------------------------------------------------------------------------------------
// Text-only Messenger (SendPulse): lettered options, typed button text
// ---------------------------------------------------------------------------------------------------

Deno.test('plain text: options become letters, and a letter or the button text taps it', async () => {
   const c = await toQuestion('work');
   const txt = plainText(c.last[c.last.length - 1]);
   assert(txt.includes('A. Employed') && txt.includes('D. Other') && txt.includes('Reply with a letter'));
   assert(!/[A-M]\) /.test(txt)); // Messenger turns "B) " into 😎
   await c.send('b');
   assertEquals(c.state.answers.work, 'Own business');
   await c.send('Just myself');
   assertEquals(c.state.answers.support, 'Just myself');
});

Deno.test('plain text: time offers keep their numbers; letters go to Keep / Other', async () => {
   const c = await chat().toBooked();
   await c.send('saturday morning');
   const txt = plainText(c.last[0]);
   assert(txt.includes('1. Sat, Nov 7') && txt.includes('A. 👍 Keep my time') && txt.includes('B. 🕐 Other time'));
   await c.send('A');
   assertEquals(c.state.step, 'booked');
   assertEquals(c.state.mine?.date, '2026-11-03');
   await c.send('saturday morning');
   await c.send('2');
   assertEquals(c.state.mine?.date, '2026-11-07');
});

Deno.test('"k" and "g" still mean yes at the confirm step (only one lettered button there)', async () => {
   const c = await chat().toConfirm();
   await c.send('k');
   assertEquals(c.state.step, 'name');
});

// ---------------------------------------------------------------------------------------------------
// Real booking (Ctx.book / Ctx.cancel) and 15-minute holds (Ctx.lapsed)
// ---------------------------------------------------------------------------------------------------

const realBook = (outcomes: Array<'ok' | 'sent' | 'taken' | 'other'>) => {
   const calls: string[] = [];
   const book: Ctx['book'] = async (slot) => {
      calls.push(slotKey(slot));
      const o = outcomes.shift() ?? 'ok';
      return o === 'ok' || o === 'sent' ? { ok: true, confirmed: o === 'sent' } : { ok: false, why: o };
   };
   return { book, calls };
};

Deno.test('real booking: YES books the held time; its own confirmation replaces ours', async () => {
   const b = realBook(['sent']);
   const c = await chat(newState(), { book: b.book }).toBooked();
   assertEquals(b.calls, ['2026-11-03 15:00']);
   assertEquals(c.state.step, 'booked');
   assertEquals(c.last.length, 0);
   const quiet = realBook(['ok']);
   const c2 = await chat(newState(), { book: quiet.book }).toBooked();
   assert(c2.text.includes("You're booked, Maria!"));
});

Deno.test('real booking: the time was just taken → closest free times, answers kept, next YES books', async () => {
   const b = realBook(['taken', 'sent']);
   const c = await chat(newState(), { book: b.book }).toBooked();
   assertEquals(c.state.step, 'offered');
   assertEquals(c.state.mine, null);
   assert(c.text.includes('already taken'), c.text);
   assertEquals(c.state.quizDone, true);
   await c.tap(0);
   assertEquals(c.state.step, 'held');
   await c.send('yes');
   assertEquals(c.state.step, 'booked');
   assertEquals(b.calls.length, 2);
   assert(b.calls[1] !== '2026-11-03 15:00');
});

Deno.test('real booking: another failure keeps the hold and YES tries again', async () => {
   const b = realBook(['other', 'ok']);
   const c = await chat(newState(), { book: b.book }).toBooked();
   assertEquals(c.state.step, 'held');
   assert(c.text.includes('something went wrong'));
   await c.send('yes');
   assertEquals(c.state.step, 'booked');
   assertEquals(b.calls, ['2026-11-03 15:00', '2026-11-03 15:00']);
});

Deno.test('hold ran out and the time is gone → told, offered the closest; their message is not read', async () => {
   const c = await chat().toConfirm();
   c.take('2026-11-03 15:00').lapse();
   await c.send('yes');
   assertEquals(c.state.mine, null);
   assertEquals(c.state.step, 'offered');
   assert(c.text.includes('15 minutes') && c.text.includes('already taken'), c.text);
   assert(c.events.some((e) => e.type === 'release' && e.why === 'lapsed'));
});

Deno.test('moving a booked call: it stays booked until the new time is, and backing out keeps it', async () => {
   const b = realBook(['ok', 'taken']);
   const c = await chat(newState(), { book: b.book }).toBooked();
   await c.send('saturday morning');
   await c.send('1');
   assertEquals(c.state.step, 'held');
   assertEquals(c.state.kept?.date, '2026-11-03');
   await c.send('no');
   assertEquals(c.state.step, 'booked');
   assertEquals(c.state.booked, true);
   assertEquals(c.state.mine?.date, '2026-11-03');
   assert(c.text.includes('stays booked'));
   // Losing the new time also leaves them on the old one.
   await c.send('saturday morning');
   await c.send('1');
   await c.send('yes');
   assertEquals(c.state.booked, true);
   assertEquals(c.state.mine?.date, '2026-11-03');
   assert(c.text.includes('Your call is booked for'));
});

Deno.test('booked, they name a free exact time: moved and booked at once, no list or letters', async () => {
   const c = await chat().toBooked();
   await c.send('change my call');
   assertEquals(c.state.changing, true);
   await c.send('Saturday Nov 7 10:00 AM');
   assertEquals(c.state.step, 'booked');
   assertEquals(c.state.booked, true);
   assertEquals(c.state.mine?.date, '2026-11-07');
   assertEquals(c.state.mine?.min, 10 * 60);
   assert(c.events.some((e) => e.type === 'book' && e.slot.date === '2026-11-07'));
   assert(!c.last.some((r) => r.buttons?.some((b) => b.payload === 'keep')), c.text);
});

Deno.test('booked, chatting about a time ("I finish work at 5pm") never moves the call by itself', async () => {
   AI['i finish work at 5pm'] = read([['2026-11-03', '16:30', '17:30']], '17:00');
   const c = await chat().toBooked();
   await c.send('I finish work at 5pm');
   assert(!c.events.some((e) => e.type === 'book' && e.slot.min === 17 * 60));
   assertEquals(c.state.kept?.min, 15 * 60); // the booked call stays booked until they say YES
   assertEquals(c.state.step, 'held');
   await c.send('no');
   assertEquals(c.state.booked, true);
   assertEquals(c.state.mine?.min, 15 * 60);
});

Deno.test('"thank you" to "type YES" is a yes', async () => {
   const c = await chat().toConfirm();
   await c.send('Thank you po');
   assertEquals(c.state.step, 'name');
   assertEquals(readConfirm('salamat'), { kind: 'yes', name: null });
   assertEquals(readConfirm('thanks but can we do 4pm'), { kind: 'time' });
});

Deno.test('cancel: really cancelled, or kept when cancelling fails', async () => {
   let ok = false;
   const c = await chat(newState(), { book: realBook([]).book, cancel: async () => ok }).toBooked();
   await c.send('cancel my call');
   assertEquals(c.state.booked, true);
   assert(c.text.includes("couldn't cancel"));
   ok = true;
   await c.send('cancel my call');
   assertEquals(c.state.booked, false);
   assertEquals(c.state.mine, null);
});

Deno.test('booked on the website, no chat: "Cancel my meeting" cancels, "reschedule" asks for a new time', async () => {
   for (const m of ['Cancel my meeting', 'cancel', 'pls cancel my call', "I can't make it", 'hindi ako makakapunta', 'batalkan'])
      assertEquals(bookedCallIntent(m), 'cancel', m);
   for (const m of [
      'Can I reschedule?',
      'change my call',
      'change the time po',
      'move my meeting',
      'ibang araw na lang',
      'cancel, can we do tuesday 3pm?'
   ])
      assertEquals(bookedCallIntent(m), 'change', m);
   for (const m of ['everything okay?', 'thanks', 'how do I pay?', 'I moved to Cebu', 'see you tomorrow'])
      assertEquals(bookedCallIntent(m), null, m);
   // The chat the Messenger bot starts for them: at their booked call.
   const atCall = (): BotState => ({
      ...newState(),
      step: 'booked',
      booked: true,
      mine: { date: '2026-11-03', min: 21 * 60 + 15, host: 'Emma' }
   });
   let cancelled = 0;
   const c = chat(atCall(), { cancel: async () => (cancelled++, true) });
   await c.send('Cancel my meeting');
   assertEquals(cancelled, 1);
   assertEquals(c.state.booked, false);
   assert(c.text.includes('is cancelled') && c.text.includes('type BOOK') && !c.text.includes('day and time'), c.text);
   const r = chat(atCall(), { cancel: async () => (cancelled++, true) });
   await r.send('Can I reschedule?');
   assertEquals(cancelled, 1);
   assertEquals(r.state.booked, true);
   assertEquals(r.state.changing, true);
});

// ---------------------------------------------------------------------------------------------------
// Bahasa Indonesia
// ---------------------------------------------------------------------------------------------------

Deno.test('Indonesia: Indonesian by default (English only if they chose it), whole chat in Bahasa', async () => {
   assertEquals(profileFromUser({ whatsapp_number: '+6281234' }).lang, 'id');
   assertEquals(profileFromUser({ timezone: 'Asia/Jakarta' }).lang, 'id');
   assertEquals(profileFromUser({ whatsapp_number: '+6281234', preferred_locale: 'en' }).lang, 'en');
   const s = newState(profileFromUser({ whatsapp_number: '+6281234', facebook_name: 'Siti Rahma' }));
   const g = greet(s);
   assert(g.replies[0].text.includes('terhubung, Siti') && g.replies[1].text.includes('Hari dan jam'));
   const c = chat(s, { ai: false });
   await c.send('selasa jam 3 sore');
   assert(c.text.includes('waktu Jakarta') || c.text.includes('Jakarta'), c.text);
   // The exact time they asked for is free: held straight away, no list.
   assert(c.text.includes('Aku tahan') && c.text.includes('Pertanyaan 1'), c.text);
   await c.send('karyawan');
   assertEquals(c.state.answers.work, 'Employed');
   await c.tap('Anak saya');
   assertEquals(c.state.answers.support, 'My kids');
   await c.send('3jt');
   assertEquals(c.state.answers.income, 'Rp2–4jt');
   await c.send('500');
   assert(c.text.includes('ribuan'), c.text); // a bare 500 → asked, not guessed
});

Deno.test('Indonesia: monthly pay and pinjol options; yes/no/cancel in Bahasa', async () => {
   const Q = (await import('./bookingBot.ts')).questions((await import('./bookingBot.ts')).MARKETS.ID);
   assertEquals(Q.payday.opts?.[0].en, 'Monthly');
   assertEquals(Q.debt.opts?.[2].id, 'Pinjol / paylater');
   for (const t of ['iya', 'oke', 'siap kak']) assertEquals(readConfirm(t).kind, 'yes', t);
   for (const t of ['tidak', 'nggak jadi', 'jangan']) assertEquals(readConfirm(t).kind, 'no', t);
   assertEquals(firstName('nama saya Siti'), 'Siti');
   assertEquals(ruleParse('besok setelah jam 6', NOW).windows[0], { date: '2026-11-02', from: '18:00', to: '21:00' });
   assertEquals(ruleParse('lusa pagi', NOW).windows[0].date, '2026-11-03');
   assertEquals(ruleParse('minggu depan', NOW).windows[0].date, '2026-11-02');
   assertEquals(ruleParse('selasa jam 3 sore', NOW).lang, 'id');
});

Deno.test('no bio: "Back" asks for the bio again until it is done, then the chat carries on', async () => {
   const g = greet(newState(), false);
   const ctx = (bioDone: boolean): Ctx => ({ now: NOW, free: week(), lastDay: '2026-11-07', bioDone });
   const stuck = await step(g.state, { payload: 'back' }, ctx(false));
   assertEquals(stuck.state.step, 'waiting_bio');
   assert(stuck.replies[0].text.includes('5 quick questions'));
   const done = await step(g.state, { payload: 'back' }, ctx(true));
   assertEquals(done.state.step, 'ask');
   const typed = await step(g.state, { text: 'saturday morning' }, { ...ctx(true), readAi: undefined });
   assertEquals(typed.state.step, 'offered');
});

// ---------------------------------------------------------------------------------------------------
// Booked on the website, then "questions"; and the one nudge when they stop partway
// ---------------------------------------------------------------------------------------------------

const websiteBooked = (): BotState => ({
   ...newState(),
   step: 'booked',
   booked: true,
   mine: { date: '2026-11-03', min: 19 * 60, host: 'Emma' }
});

Deno.test('a website booker asks to move and names a free time: moved at once, no questions', async () => {
   const c = chat(websiteBooked());
   await c.send('change my call');
   await c.send('Saturday Nov 7 10:00 AM');
   assertEquals(c.state.step, 'booked');
   assertEquals(c.state.booked, true);
   assertEquals(c.state.mine?.date, '2026-11-07');
   assert(has(c, 'book'));
   assertEquals(c.state.asked.length, 0);
});

Deno.test(
   'a website booker types QUESTIONS: same questions, the small-first-loan note (no amount), and their call stays booked',
   async () => {
      const c = chat(websiteBooked());
      await c.send('Questions');
      assertEquals(c.state.step, 'prep');
      assert(c.text.includes('Emma will read these before your call'));
      await c.quiz();
      assertEquals(c.state.step, 'expect');
      assert(c.text.includes('One thing to know before your call'));
      assert(!c.text.includes('Before you confirm'));
      // The first loan is "small": no dollar amount and no pesos, since the bot doesn't know their group.
      assert(c.text.includes('Your first loan is small.') && !/[$₱]\s?\d/.test(c.text), c.text);
      assert(has(c, 'answers'));
      await c.tap('Got it');
      assertEquals(c.state.step, 'booked');
      assert(c.state.booked);
      assert(c.text.includes('See you Tuesday, November 3, 7:00 PM'));
      assert(!has(c, 'release') && !has(c, 'book'));
      // Asking again just gets "all set".
      await c.send('questions');
      assertEquals(c.state.step, 'booked');
      assert(c.text.includes("You're all set"));
   }
);

Deno.test('a website booker who dodges twice keeps the call; the team sees the held off', async () => {
   const c = chat(websiteBooked());
   await c.send('questions');
   for (let i = 0; i < 6 && c.state.step === 'prep' && !has(c, 'heldOff'); i++) {
      const pns = c.last.flatMap((r) => r.buttons ?? []).find((b) => b.payload.endsWith(':pns'));
      if (pns) await c.tap(pns.title);
      else await c.tap(0);
   }
   assert(has(c, 'heldOff'));
   assertEquals(c.state.step, 'booked');
   assert(c.state.booked && c.state.mine);
   assert(!has(c, 'release'));
   assert(c.text.includes('Emma can ask you on the call'));
});

Deno.test('the nudge repeats the question they stopped at, and their reply carries on', async () => {
   const c = chat();
   await c.send('tuesday 3pm');
   await c.tap(0); // first question answered
   const before = c.state.asked.length;
   const n = nudge(c.state);
   assertEquals(n.replies.length, 2);
   assert(n.replies[0].text.includes("isn't booked yet"));
   assert(n.replies[1].text.startsWith(`Question ${before} ·`));
   assertEquals(n.state.lastButtons, n.replies[1].buttons);
   // Tapping by letter works on the nudge's buttons.
   const r = await step(n.state, { text: 'A' }, { now: NOW, free: week(), lastDay: '2026-11-07' });
   assertEquals(r.state.asked.length, before + 1);
});

Deno.test('the nudge on the times list shows the times again', async () => {
   const c = chat();
   await c.send('monday 3pm');
   assertEquals(c.state.step, 'offered');
   const n = nudge(c.state);
   assertEquals(n.replies.length, 2);
   assert((n.replies[1].buttons ?? []).some((b) => b.payload.startsWith('slot:')));
});

Deno.test('wantsMovedCall: another day for a booked call', () => {
   // Monday 2026-11-30, call booked Wednesday 2026-12-02.
   const today = '2026-11-30';
   const booked = '2026-12-02';
   assertEquals(wantsMovedCall('Tomorrow can I?', today, booked), true);
   assertEquals(wantsMovedCall('We do tomorrow', today, booked), true);
   assertEquals(wantsMovedCall('Today', today, booked), true);
   assertEquals(wantsMovedCall('can I reschedule?', today, booked), true);
   assertEquals(wantsMovedCall('pwede ba ibang araw', today, booked), true);
   assertEquals(wantsMovedCall('Friday po', today, booked), true);
   // Same day as the call, money talk, nothing about a day.
   assertEquals(wantsMovedCall('see you Wednesday', today, booked), false);
   assertEquals(wantsMovedCall("I'll pay tomorrow", today, booked), false);
   assertEquals(wantsMovedCall('I will send the photo tomorrow', today, booked), false);
   assertEquals(wantsMovedCall('About the 15,000. Thru cash. Given by my partner.', today, booked), false);
   assertEquals(wantsMovedCall("I'll be there", today, booked), false);
   assertEquals(wantsMovedCall('payday is Friday', today, booked), false);
   assertEquals(wantsMovedCall('I work Monday to Friday', today, booked), false);
   assertEquals(wantsMovedCall("I'll submit my ID today", today, booked), false);
   assertEquals(wantsMovedCall('my store is open every day from 6am until 9pm except Sunday', today, booked), false);
});

Deno.test('namedDate: day after tomorrow, weekdays', () => {
   assertEquals(namedDate('day after tomorrow', '2026-11-30'), '2026-12-02');
   assertEquals(namedDate('bukas po', '2026-11-30'), '2026-12-01');
   assertEquals(namedDate('Monday', '2026-11-30'), '2026-11-30');
   assertEquals(namedDate('sat', '2026-11-30'), '2026-12-05');
   assertEquals(namedDate('hello', '2026-11-30'), null);
});
