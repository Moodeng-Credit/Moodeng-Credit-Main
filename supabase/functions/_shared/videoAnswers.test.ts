// The surprise video questions on the server: who may do what, in which order, and what happens when things fail.
// Everyone here is made up.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import {
   answerNotes,
   type AnswerRow,
   clipPathOk,
   type ClipRead,
   handleVideoQuestions,
   type SetRow,
   preScreenCardIn,
   teamCardText,
   toClipRead,
   type VideoDeps,
   HEAR_WAV_MAX
} from './videoAnswers.ts';
import { fairFit } from './videoQuestions.ts';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const SET = '33333333-3333-4333-8333-333333333333';
const READ: ClipRead = {
   answers: true,
   transcript: 'Galing sa kapatid ko',
   english: 'From my brother',
   fit: 'fits',
   why: 'The paper shows a person, they say their brother.',
   person_visible: true,
   one_person: true,
   reading: false,
   prompted: false
};

const world = (over: Partial<VideoDeps> = {}) => {
   const set: SetRow = { id: SET, user_id: USER, context: 'loan', status: 'open', team_card: null };
   const rows: AnswerRow[] = [];
   const cards: Array<{ text: string; edit: boolean }> = [];
   const jobs: Array<Promise<unknown>> = [];
   const files = new Set<string>();
   let clock = Date.parse('2026-12-16T05:00:00Z');
   let on = true;
   const deps: VideoDeps = {
      facts: () => Promise.resolve({ docs: [], pre: null }),
      open: (_u, context, questions) => {
         if (!on || set.status !== 'open') return Promise.resolve(null);
         set.context = context;
         if (!rows.length)
            questions.forEach((q, i) =>
               rows.push({
                  set_id: SET,
                  n: i + 1,
                  kind: q.kind,
                  text_en: q.text.en,
                  text_fil: q.text.fil,
                  paper: q.paper,
                  shown_at: null,
                  shown_count: 0,
                  via: null,
                  path: null,
                  seconds: null,
                  typed: null,
                  saved_at: null,
                  read: null,
                  read_error: null
               })
            );
         return Promise.resolve(SET);
      },
      set: (id) => Promise.resolve(id === SET ? { ...set } : null),
      answers: () => Promise.resolve(rows.map((r) => ({ ...r }))),
      patchAnswer: (_s, n, patch) => {
         Object.assign(rows[n - 1], patch);
         return Promise.resolve(true);
      },
      finish: () => {
         if (set.status !== 'open') return Promise.resolve(false);
         set.status = 'sent';
         return Promise.resolve(true);
      },
      saveCard: (_s, card) => {
         set.team_card = card;
         return Promise.resolve();
      },
      exists: (path) => Promise.resolve(files.has(path)),
      readClip: (row) =>
         Promise.resolve(
            row.via === 'typed'
               ? { ...READ, english: `EN: ${row.typed}`, transcript: row.typed ?? '', person_visible: null, one_person: null }
               : READ
         ),
      person: () => Promise.resolve({ name: 'Te Ster', username: 'tester', job: 'Cook' }),
      card: (text, _u, msg) => {
         cards.push({ text, edit: Boolean(msg) });
         return Promise.resolve(msg ?? { chat: '-1', msg: 7 });
      },
      isAdmin: (u) => Promise.resolve(u === OTHER),
      needsCode: () => Promise.resolve(false),
      background: (w) => {
         jobs.push(w);
      },
      pause: (ms) => {
         clock += ms;
         return Promise.resolve();
      },
      now: () => (clock += 1000),
      id: () => 'seed',
      ...over
   };
   const call = (kind: string, body: Record<string, unknown> = {}, user = USER) => handleVideoQuestions(deps, user, { kind, ...body });
   const clip = (n: number) => {
      const path = `${USER}/${SET}/${n}-abc.mp4`;
      files.add(path);
      return path;
   };
   const answer = async (n: number, body: Record<string, unknown> = {}) => {
      await call('video_q_show', { set: SET, n });
      return call('video_q_save', { set: SET, n, path: clip(n), via: 'page', seconds: 20, voiced: 11.2, ...body });
   };
   return {
      deps,
      set,
      rows,
      cards,
      call,
      clip,
      answer,
      wait: () => Promise.all(jobs),
      off: () => (on = false),
      later: (ms: number) => (clock += ms)
   };
};

Deno.test('start to finish: three answers, one card at once, the same card again with the notes', async () => {
   const w = world();
   assertEquals(await w.call('video_q_start', { context: 'new' }), { ok: true, on: true, set: SET, total: 3, next: 1 });
   assertEquals(w.set.context, 'new');
   assertEquals(await w.answer(1), { ok: true, done: false, next: 2 });
   assertEquals(await w.answer(2), { ok: true, done: false, next: 3 });
   assertEquals(await w.answer(3), { ok: true, done: true });
   await w.wait();
   assertEquals(w.set.status, 'sent');
   assertEquals(
      w.cards.map((c) => c.edit),
      [false, true]
   );
   assert(w.cards[0].text.includes('still writing down'));
   assert(w.cards[1].text.includes('“From my brother”'));
   assert(w.cards[1].text.includes('✅ The paper shows a person'));
   assert(w.cards[1].text.includes('Watch the clips and decide'));
   assertEquals(w.set.team_card, { chat: '-1', msg: 7 });
   // Coming back later: nothing to ask, nothing sent twice.
   assertEquals(await w.call('video_q_start'), { ok: true, on: false });
   assertEquals(w.cards.length, 2);
});

Deno.test('nothing on the phone says what the question is before it is shown, or what the paper says ever', async () => {
   const w = world();
   const start = JSON.stringify(await w.call('video_q_start'));
   const shown = JSON.stringify(await w.call('video_q_show', { set: SET, n: 1 }));
   const saved = JSON.stringify(await w.call('video_q_save', { set: SET, n: 1, path: w.clip(1) }));
   for (const r of w.rows) {
      assert(!start.includes(r.text_en) && !saved.includes(r.text_en));
      for (const reply of [start, shown, saved]) assert(!reply.includes(r.paper));
   }
   assert(shown.includes(w.rows[0].text_en) && !shown.includes(w.rows[1].text_en));
});

Deno.test('only the question they are on, only their own set, only after it was shown', async () => {
   const w = world();
   await w.call('video_q_start');
   assertEquals(await w.call('video_q_show', { set: SET, n: 2 }), { ok: false, error: 'not_this_one' });
   assertEquals(await w.call('video_q_show', { set: SET, n: 1 }, OTHER), { ok: false, error: 'not_open' });
   assertEquals(await w.call('video_q_show', { set: 'x', n: 1 }), { ok: false, error: 'not_open' });
   assertEquals(await w.call('video_q_save', { set: SET, n: 1, path: w.clip(1) }), { ok: false, error: 'not_shown' });
   await w.call('video_q_show', { set: SET, n: 1 });
   assertEquals(await w.call('video_q_save', { set: SET, n: 1, path: w.clip(1) }, OTHER), { ok: false, error: 'not_open' });
   assertEquals(await w.call('video_q_save', { set: SET, n: 1, path: `${OTHER}/${SET}/1-abc.mp4` }), { ok: false, error: 'bad_path' });
   assertEquals(await w.call('video_q_save', { set: SET, n: 1, path: `${USER}/${SET}/1-never-uploaded.mp4` }), {
      ok: false,
      error: 'no_file'
   });
   assertEquals(await w.call('video_q_save', { set: SET, n: 1, typed: 'short' }), { ok: false, error: 'too_short' });
   assertEquals(w.rows[0].saved_at, null);
});

Deno.test('paths', () => {
   const ok = (p: unknown, n = 1) => clipPathOk(USER, SET, n, p);
   assert(ok(`${USER}/${SET}/1-a.webm`));
   for (const p of [`${USER}/${SET}/2-a.webm`, `${USER}/${SET}/1-../../x.mp4`, `${USER}/${SET}/1-a.pdf`, null, 5, '']) assert(!ok(p));
});

Deno.test('a second tap or a resend keeps the first answer and moves on', async () => {
   const w = world();
   await w.call('video_q_start');
   await w.answer(1);
   const first = w.rows[0].path;
   assertEquals(await w.call('video_q_save', { set: SET, n: 1, typed: 'Something else entirely' }), { ok: true, done: false, next: 2 });
   assertEquals(w.rows[0].path, first);
   assertEquals(w.rows[0].typed, null);
});

Deno.test('"fits" against a payslip we only know the total of is said as not checked', () => {
   const total = {
      kind: 'slip_deductions',
      paper: 'Payslip: ₱9,000 before deductions, ₱8,000 take-home, ₱1,000 taken off (Total Deductions ₱1,000).'
   };
   const read = fairFit(total, READ, []);
   assertEquals([read.fit, read.english], ['cant_tell', READ.english]);
   assert(read.why.includes('not checked'));
   // What the AI found different stays; so does a check against the lines, and every other question.
   assertEquals(fairFit(total, { ...READ, fit: 'differs' }, []).fit, 'differs');
   assertEquals(
      fairFit({ ...total, paper: 'Payslip: ₱9,000 before deductions, ₱8,000 take-home, ₱1,000 taken off (SSS ₱1,000).' }, READ, []).fit,
      'fits'
   );
   assertEquals(fairFit({ kind: 'money_in', paper: 'History: 25 November, +₱9,000.' }, READ, []).fit, 'fits');
});

Deno.test('"my employer sent it" about money under their own name is said as not checked', () => {
   const q = { kind: 'money_in', paper: 'History: 30 November, +₱8,000, “Andres Demo Reyes — Transfer”.' };
   const said = (english: string) => ({ ...READ, english });
   const mine = ['Andres Demo Reyes', 'Andy R'];
   assertEquals(fairFit(q, said('It is my salary, my employer sent it.'), mine).fit, 'cant_tell');
   // They say themselves that they moved it, somebody else's name, a payroll line, or no name known: the AI's read stays.
   assertEquals(fairFit(q, said('I moved my salary from my other account.'), mine).fit, 'fits');
   assertEquals(fairFit(q, said('My employer sent it.'), ['Lorna Sample Cruz', null]).fit, 'fits');
   assertEquals(fairFit({ ...q, paper: 'History: 30 November, +₱8,000, “PAYROLL Andres Demo Reyes”.' }, said('My employer.'), mine).fit, 'fits');
   assertEquals(fairFit(q, said('My employer sent it.'), []).fit, 'fits');
});

Deno.test('the AI down: the team still gets the card, told to watch; asking again fills it in', async () => {
   let down = true;
   const w = world({ readClip: () => (down ? Promise.reject(new Error('no_key')) : Promise.resolve(READ)) });
   await w.call('video_q_start');
   for (const n of [1, 2, 3]) await w.answer(n);
   await w.wait();
   assertEquals(w.cards.length, 2);
   assert(w.cards[1].text.includes('could not read this clip'));
   assertEquals(w.rows[2].read_error, 'no_key');
   // Not for a borrower, only for the team.
   assertEquals(await w.call('video_q_reread', { set: SET }), { ok: false, error: 'not_allowed' });
   down = false;
   assertEquals(await w.call('video_q_reread', { set: SET }, OTHER), { ok: true });
   await w.wait();
   assert(w.rows.every((r) => r.read && !r.read_error));
   assert(w.cards[2].edit && w.cards[2].text.includes('From my brother'));
});

Deno.test('a read that fails once is tried again; a late failure never spoils a good read', async () => {
   const tries: Record<number, number> = {};
   const w = world({
      readClip: (row) => {
         tries[row.n] = (tries[row.n] ?? 0) + 1;
         return row.n === 3 && tries[3] === 1 ? Promise.reject(new Error('Signal timed out.')) : Promise.resolve(READ);
      }
   });
   await w.call('video_q_start');
   for (const n of [1, 2, 3]) await w.answer(n);
   await w.wait();
   assertEquals(tries[3], 2);
   assert(w.rows.every((r) => r.read && !r.read_error));

   // The first clip's own read only fails after the one at the end has succeeded.
   let fail: () => void = () => undefined;
   let first = true;
   const late = world({
      readClip: (row) => {
         if (row.n !== 1 || !first) return Promise.resolve(READ);
         first = false;
         return new Promise((_, reject) => (fail = () => reject(new Error('Signal timed out.'))));
      }
   });
   await late.call('video_q_start');
   for (const n of [1, 2, 3]) await late.answer(n);
   await new Promise((r) => setTimeout(r, 20));
   assert(late.rows[0].read);
   fail();
   await late.wait();
   assert(late.rows[0].read && !late.rows[0].read_error);
});

Deno.test('Telegram down: the borrower is done all the same, and the notes are kept', async () => {
   const w = world({ card: () => Promise.reject(new Error('telegram')) });
   await w.call('video_q_start');
   for (const n of [1, 2]) await w.answer(n);
   assertEquals(await w.answer(3), { ok: true, done: true });
   await w.wait();
   assertEquals(w.set.status, 'sent');
   assert(w.rows.every((r) => r.read));
});

Deno.test('the last reply died before it could finish: the next start finishes it', async () => {
   const w = world();
   await w.call('video_q_start');
   for (const n of [1, 2]) await w.answer(n);
   Object.assign(w.rows[2], {
      shown_at: '2026-12-16T05:00:00Z',
      via: 'typed',
      typed: 'My salary on the 30th',
      saved_at: '2026-12-16T05:01:00Z'
   });
   assertEquals(await w.call('video_q_start'), { ok: true, on: false });
   await w.wait();
   assertEquals(w.set.status, 'sent');
   assertEquals(w.cards.length, 2);
});

Deno.test('switched off, or the database failing: the phone carries on', async () => {
   const w = world();
   w.off();
   assertEquals(await w.call('video_q_start'), { ok: true, on: false });
   const broken = world({ facts: () => Promise.reject(new Error('db')) });
   assertEquals(await broken.call('video_q_start'), { ok: false, error: 'failed' });
});

Deno.test('the card goes under their pre-screening card, only when that is in the same chat', async () => {
   const svc = (row: unknown) => {
      const q: Record<string, unknown> = { maybeSingle: () => (row instanceof Error ? Promise.reject(row) : Promise.resolve({ data: row })) };
      for (const k of ['select', 'eq', 'not', 'order', 'limit']) q[k] = () => q;
      return { from: () => q } as unknown as Parameters<typeof preScreenCardIn>[0];
   };
   assertEquals(await preScreenCardIn(svc({ team_card: { chat: -5, msg: 9 } }), USER, '-5'), 9);
   assertEquals(await preScreenCardIn(svc({ team_card: { chat: -6, msg: 9 } }), USER, '-5'), null);
   assertEquals(await preScreenCardIn(svc(null), USER, '-5'), null);
   assertEquals(await preScreenCardIn(svc(new Error('down')), USER, '-5'), null);
});

Deno.test('what the team is told besides the answer', async () => {
   const w = world();
   await w.call('video_q_start');
   await w.call('video_q_show', { set: SET, n: 1 });
   await w.call('video_q_show', { set: SET, n: 1 });
   w.later(8 * 60_000);
   await w.answer(1);
   await w.answer(2, { via: 'camera' });
   await w.call('video_q_show', { set: SET, n: 3 });
   await w.call('video_q_save', { set: SET, n: 3, typed: 'My salary comes on the 30th' });
   await w.wait();
   const text = teamCardText({ name: 'Te Ster', username: null, context: 'new', answers: w.rows, reading: false });
   assertEquals(text.split('\n')[0], '🎬 Paper questions: Te Ster');
   assert(text.includes('started recording 3 times'));
   assert(text.includes('sent 8 minutes after seeing the question'));
   assert(text.includes('camera app'));
   assert(text.includes('typed, no video'));
   // Typed in Filipino or English: the team reads it in English.
   assert(text.includes('“EN: My salary comes on the 30th”'));
   const unread = teamCardText({
      name: 'Te Ster',
      username: null,
      context: 'new',
      answers: w.rows.map((r) => ({ ...r, read: null })),
      reading: false
   });
   assert(unread.includes('“My salary comes on the 30th”'));
   assert(!/reject|fraud|liar|suspicious/i.test(text));
   const seen = (person_visible: boolean, one_person: boolean) =>
      answerNotes({ ...w.rows[1], via: 'page', shown_count: 1, shown_at: null, read: { ...READ, person_visible, one_person } });
   assertEquals(seen(true, false), ['someone else in the picture']);
   assertEquals(seen(false, false), ['face not visible']);
});

Deno.test('the model reply is checked: junk is no read, no answer is never "different"', () => {
   for (const junk of [null, 'x', [], {}, { answers: 'yes' }]) assertEquals(toClipRead(junk), null);
   const none = toClipRead({ answers: false, english: 'I do not know', fit: 'differs', why: 'x' });
   assertEquals(none?.fit, 'cant_tell');
   const ok = toClipRead({ ...READ, fit: 'differs', why: 'w'.repeat(500), extra: 1 });
   assertEquals(ok?.fit, 'differs');
   assertEquals(ok?.why.length, 240);
   assertEquals(toClipRead({ ...READ, fit: 'approve' })?.fit, 'cant_tell');
});

Deno.test('the sound check before an answer is sent: only for the question they are on, never saved, "skip" when we cannot say', async () => {
   const heard: Array<[number, number | null]> = [];
   let on = true;
   let turn = true;
   let says: 'ok' | 'none' | 'hard' | null = 'none';
   const w = world({
      hearOn: () => Promise.resolve(on),
      hearTurn: () => Promise.resolve(turn),
      hear: (wav, seconds) => {
         heard.push([wav.length, seconds]);
         return Promise.resolve(says ? { verdict: says, why: 'x', words: '' } : null);
      }
   });
   const wav = btoa('RIFF'.padEnd(300, 'x'));
   assertEquals((await w.call('video_q_start', { context: 'loan' })).hear, true);
   // Not shown yet: refused. Shown: listened to.
   assertEquals(await w.call('video_q_hear', { set: SET, n: 1, wav }), { ok: false, error: 'not_this_one' });
   await w.call('video_q_show', { set: SET, n: 1 });
   assertEquals(await w.call('video_q_hear', { set: SET, n: 1, wav, seconds: 12 }), { ok: true, heard: 'none', why: 'x' });
   assertEquals(heard, [[300, 12]]);
   assertEquals(w.rows[0].saved_at ?? null, null);
   says = 'hard';
   assertEquals(await w.call('video_q_hear', { set: SET, n: 1, wav }), { ok: true, heard: 'hard', why: 'x' });
   // The speech AI is down, the file is no sound file, too big, or the switch went off: "skip", the video is sent as before.
   says = null;
   assertEquals(await w.call('video_q_hear', { set: SET, n: 1, wav }), { ok: true, heard: 'skip' });
   says = 'none';
   assertEquals(await w.call('video_q_hear', { set: SET, n: 1, wav: '***not base64***'.repeat(10) }), { ok: true, heard: 'skip' });
   assertEquals(await w.call('video_q_hear', { set: SET, n: 1, wav: 'A'.repeat(HEAR_WAV_MAX + 1) }), { ok: true, heard: 'skip' });
   on = false;
   assertEquals(await w.call('video_q_hear', { set: SET, n: 1, wav }), { ok: true, heard: 'skip' });
   on = true;
   // Over today's limit: "skip" too, and nothing is listened to.
   const before = heard.length;
   turn = false;
   assertEquals(await w.call('video_q_hear', { set: SET, n: 1, wav }), { ok: true, heard: 'skip' });
   assertEquals(heard.length, before);
   turn = true;
   // Someone else, or an answer that is already in: refused.
   assertEquals(await w.call('video_q_hear', { set: SET, n: 1, wav }, 'someone-else'), { ok: false, error: 'not_open' });
   await w.answer(1);
   assertEquals(await w.call('video_q_hear', { set: SET, n: 1, wav }), { ok: false, error: 'not_this_one' });
   // No check wired in (as before this change): the start reply says nothing, the call skips.
   const plain = world();
   assertEquals(await plain.call('video_q_start', { context: 'loan' }), { ok: true, on: true, set: SET, total: 3, next: 1 });
   await plain.call('video_q_show', { set: SET, n: 1 });
   assertEquals(await plain.call('video_q_hear', { set: SET, n: 1, wav }), { ok: true, heard: 'skip' });
});

Deno.test('a team member who still has to enter their code cannot ask for a new read', async () => {
   const w = world({ needsCode: () => Promise.resolve(true) });
   await w.call('video_q_start');
   for (const n of [1, 2, 3]) await w.answer(n);
   await w.wait();
   assertEquals(await w.call('video_q_reread', { set: SET }, OTHER), { ok: false, error: 'mfa_required' });
   assertEquals(await w.call('video_q_reread', { set: SET }), { ok: false, error: 'not_allowed' });
});
