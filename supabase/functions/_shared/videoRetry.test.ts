import { assert, assertEquals } from 'jsr:@std/assert@1';

import type { VideoRead } from './intakeInterview.ts';
import { tryVideoAnswer, videoFailOf, type VideoTry } from './intakeInterviewAi.ts';
import { COULDNT_RECORD, type Decision, teamCardLines } from './intakeInterviewDecide.ts';
import { AI_MISSED_VIDEO, aiMissed, type LateRead, type Loaded, replay, type StepRow, withHonestVideo } from './intakeInterviewServer.ts';
import {
   type BackupRow,
   inOrder,
   isDue,
   lateText,
   MAX_TRIES,
   PER_RUN,
   regradedText,
   type RetryDeps,
   retryVideos,
   videoButtons,
   type Waiting,
   wantsMainGrade
} from './videoRetry.ts';

const NOW = Date.parse('2026-12-16T09:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const H = 3_600_000;

const READ: VideoRead = {
   answers: true,
   lang: 'en',
   seconds: 12,
   transcript: 'I sell food',
   english: 'Sells food at a stall.',
   amounts: [],
   months: null,
   work: 'vendor',
   role: 'worker',
   pattern: null,
   people: null,
   tenure_months: null,
   pick: null,
   auth: { reading: true, prompted: false, lying_down: false, person_visible: true },
   show: null
};
const step = (seq: number, x: Partial<StepRow> = {}): StepRow => ({
   channel: 'app',
   seq,
   qid: 'video:v_work',
   kind: 'video',
   fact: null,
   raw: null,
   option_id: null,
   ms: 1000,
   video_path: `tok/interview-v_work-${seq}.mp4`,
   retakes: 0,
   server: { read: null },
   created_at: ago(5 * H - seq * 1000),
   ...x
});

type Person = {
   id: string;
   name: string;
   steps: StepRow[];
   card?: { chat: number; msg: number } | null;
   decided?: boolean;
   closed?: boolean;
};
/** Everything the retry touches, in memory. `reads` answers by file name; `clock` moves with each read. */
const world = (people: Person[], reads: (path: string, n: number) => VideoTry, msPerRead = 13_000, up = true) => {
   let now = NOW;
   let n = 0;
   const posts: Array<{ msg: number; text: string; buttons: number }> = [];
   const asked: string[] = [];
   const net = { telegram: true, pings: 0 };
   const deps: RetryDeps = {
      now: () => now,
      waiting: () =>
         Promise.resolve(
            people.flatMap((p) =>
               p.steps
                  .filter((s) => s.video_path && !s.server?.read)
                  .map(
                     (s): Waiting => ({
                        id: p.id,
                        seq: s.seq,
                        video_path: s.video_path,
                        server: structuredClone(s.server),
                        created_at: s.created_at,
                        name: p.name,
                        card: p.card === undefined ? { chat: -1, msg: 7 } : p.card,
                        decided: p.decided ?? false,
                        closed: p.closed ?? false
                     })
                  )
            )
         ),
      load: (id) => {
         const p = people.find((x) => x.id === id)!;
         return Promise.resolve({
            ps: {
               id,
               user_id: 'u',
               token: 'tok',
               status: 'graded',
               name: p.name,
               team_decision: p.decided ? 'good' : null,
               intake_flow: true,
               answers: {},
               reads: {}
            },
            iv: { state: null, result: null, messenger: null, finished_at: null },
            steps: structuredClone(p.steps),
            contact: null,
            extra: {}
         } as unknown as Loaded);
      },
      read: (path) => {
         n += 1;
         now += msPerRead;
         asked.push(path);
         return Promise.resolve(reads(path, n));
      },
      save: (id, s, late) => {
         const mine = people.find((x) => x.id === id)!.steps.find((x) => x.seq === s.seq)!;
         mine.server = { ...(mine.server ?? {}), late };
         return Promise.resolve(true);
      },
      videoUrl: (path) => Promise.resolve(`https://example.test/${path}`),
      aiUp: () => ((net.pings += 1), Promise.resolve(up)),
      tell: (card, text, buttons) => {
         if (!net.telegram) return Promise.resolve(false);
         posts.push({ msg: card.msg, text, buttons: buttons.flat().length });
         return Promise.resolve(true);
      }
   };
   return { deps, posts, asked, net, reset: () => (now = NOW) };
};
const ok: VideoTry = { read: READ, fail: null };
const lateAt = (p: Person, i: number) => p.steps[i].server?.late as LateRead | undefined;

Deno.test('read later: kept next to the first result, one post with a button per video, and never posted twice', async () => {
   const ian: Person = { id: 'a', name: 'Ana', steps: [step(1), step(2), step(3)] };
   const w = world([ian], () => ok);
   const out = await retryVideos(w.deps);
   assertEquals([out.waiting, out.read.length, out.told, out.down], [3, 3, ['Ana'], false]);
   // What the interview follows (`read`) is still "not read": no question, flag or decision changes.
   for (const s of ian.steps) assertEquals([s.server?.read, lateAt(ian, s.seq - 1)?.read?.work], [null, 'vendor']);
   assertEquals([w.posts.length, w.posts[0].msg, w.posts[0].buttons], [1, 7, 3]);
   assert(w.posts[0].text.startsWith('🎥 Ana: 3 videos read now.'));
   w.reset();
   const again = await retryVideos(w.deps);
   assertEquals([again.waiting, w.asked.length, w.posts.length], [0, 3, 1]);
});

Deno.test('our AI down: two in a row and it stops, no try is used up, so a week-long outage loses nothing', async () => {
   const p: Person = { id: 'a', name: 'Ana', steps: [step(1), step(2), step(3), step(4)] };
   const w = world([p], () => ({ read: null, fail: 'down' }));
   for (let run = 0; run < 50; run += 1) {
      w.reset();
      const out = await retryVideos(w.deps);
      assertEquals([out.down, out.read.length, out.waiting], [true, 0, 4]);
   }
   assertEquals([w.asked.length, w.posts.length, p.steps.map((_, i) => lateAt(p, i)?.tries)], [100, 0, [0, 0, 0, 0]]);
   // Back up: everything is read.
   const up = world([p], () => ok);
   assertEquals((await retryVideos(up.deps)).read.length, 4);
});

Deno.test('two videos that are always too slow never block the others', async () => {
   const p: Person = { id: 'a', name: 'Ana', steps: [1, 2, 3, 4, 5].map((i) => step(i)) };
   const w = world([p], (path) => (/-[12]\.mp4$/.test(path) ? { read: null, fail: 'down' } : ok));
   for (let run = 0; run < 3; run += 1) {
      await new Promise((r) => setTimeout(r, 0));
      await retryVideos(w.deps);
   }
   assertEquals(
      p.steps.map((_, i) => Boolean(lateAt(p, i)?.read)),
      [false, false, true, true, true]
   );
});

Deno.test('a bad file: given up at once when refused, after three tries when the answer was unusable; the rest go first', async () => {
   const gone: Person = { id: 'a', name: 'Ana', steps: [step(1), step(2)] };
   const w = world([gone], (path) => (path.endsWith('-1.mp4') ? { read: null, fail: 'file' } : ok));
   await retryVideos(w.deps);
   assertEquals([lateAt(gone, 0)?.gave_up, lateAt(gone, 1)?.read?.work, w.posts.length], [true, 'vendor', 1]);
   assert(w.posts[0].text.includes('1 more could not be read at all'));

   const odd: Person = { id: 'b', name: 'Ben', steps: [step(1)] };
   const o = world([odd], () => ({ read: null, fail: 'reply' }));
   for (let i = 0; i < 6; i += 1) {
      o.reset();
      await retryVideos(o.deps);
   }
   assertEquals([o.asked.length, lateAt(odd, 0)?.tries, lateAt(odd, 0)?.gave_up, o.posts.length], [MAX_TRIES, MAX_TRIES, true, 0]);

   const row = (seq: number, tries: number, age: number): Waiting => ({
      id: 'x',
      seq,
      video_path: 'p',
      server: { read: null, late: { tries, at: ago(H) } },
      created_at: ago(age),
      name: 'X',
      card: null,
      decided: false,
      closed: false
   });
   assertEquals(
      inOrder([row(1, 2, 9 * H), row(2, 0, H), row(3, 0, 3 * H)]).map((x) => x.seq),
      [3, 2, 1]
   );
});

Deno.test('every video refused because of us (a bad key, the model gone): no try is used up, and the run stops', async () => {
   const p: Person = { id: 'a', name: 'Ana', steps: [1, 2, 3, 4].map((i) => step(i)) };
   const w = world([p], () => ({ read: null, fail: 'reply' }), 1_000, false);
   for (let i = 0; i < 10; i += 1) {
      w.reset();
      assertEquals((await retryVideos(w.deps)).down, true);
   }
   // Two videos and one test question per run, nothing counted.
   assertEquals([w.asked.length, w.net.pings, p.steps.map((_, i) => lateAt(p, i)?.tries)], [20, 10, [0, 0, 0, 0]]);
   // Our AI works and reads another one: then it IS the file, with no test question.
   const q: Person = { id: 'b', name: 'Ben', steps: [step(1), step(2)] };
   const ok2 = world([q], (path) => (path.endsWith('-2.mp4') ? { read: null, fail: 'reply' } : ok));
   await retryVideos(ok2.deps);
   assertEquals([lateAt(q, 1)?.tries, ok2.net.pings], [1, 0]);
});

Deno.test('a post that did not go out is sent by the next run; an old unread one never holds it back', async () => {
   const p: Person = { id: 'a', name: 'Ana', steps: [step(1), step(2, { created_at: ago(8 * 24 * H) })] };
   const w = world([p], () => ok);
   w.net.telegram = false;
   assertEquals([(await retryVideos(w.deps)).told, w.posts.length], [[], 0]);
   w.net.telegram = true;
   w.reset();
   assertEquals([(await retryVideos(w.deps)).told, w.posts.length, w.asked.length], [['Ana'], 1, 1]);
   assert(w.posts[0].text.includes('1 more could not be read at all'));
   w.reset();
   await retryVideos(w.deps);
   assertEquals(w.posts.length, 1);
});

Deno.test('left alone: decided, closed account, too old, past the retake limit, already read, no video', async () => {
   const base = (x: Partial<Waiting>): Waiting => ({
      id: 'x',
      seq: 1,
      video_path: 'p',
      server: { read: null },
      created_at: ago(H),
      name: 'X',
      card: null,
      decided: false,
      closed: false,
      ...x
   });
   assert(isDue(base({}), NOW));
   for (const x of [
      { decided: true },
      { closed: true },
      { created_at: ago(8 * 24 * H) },
      { server: { read: null, refused: 'retake_limit' } },
      { server: { read: READ } },
      { server: null },
      { video_path: null },
      { server: { read: null, late: { tries: 0, at: ago(H), read: READ } } },
      { server: { read: null, late: { tries: 1, at: ago(H), gave_up: true } } }
   ])
      assert(!isDue(base(x), NOW), JSON.stringify(x));
   const p: Person = { id: 'a', name: 'Ana', steps: [step(1)], decided: true };
   const w = world([p], () => ok);
   await retryVideos(w.deps);
   assertEquals([w.asked.length, w.posts.length], [0, 0]);
});

Deno.test('a run is short: at most six videos and none started late; nobody is told until all of theirs are done', async () => {
   const p: Person = { id: 'a', name: 'Ana', steps: Array.from({ length: PER_RUN + 2 }, (_, i) => step(i + 1)) };
   const w = world([p], () => ok);
   const first = await retryVideos(w.deps);
   assertEquals([first.read.length, w.posts.length], [PER_RUN, 0]);
   w.reset();
   const second = await retryVideos(w.deps);
   assertEquals([second.read.length, w.posts.length, w.posts[0].buttons], [2, 1, PER_RUN + 2]);
   const slow: Person = { id: 'b', name: 'Ben', steps: [1, 2, 3, 4, 5, 6].map((i) => step(i)) };
   assertEquals((await retryVideos(world([slow], () => ok, 60_000).deps)).read.length, 2);
   // Not sent yet = no card: read, and their card shows it later.
   const open: Person = { id: 'c', name: 'Cy', steps: [step(1)], card: null };
   const o = world([open], () => ok);
   assertEquals([(await retryVideos(o.deps)).read.length, o.posts.length], [1, 0]);
   // dry: says who and which question, reads nothing.
   const d = world([{ id: 'd', name: 'Di', steps: [step(1)] }], () => ok);
   const dry = await retryVideos(d.deps, { dry: true });
   assertEquals([dry.read.length, dry.read[0].startsWith('Di #1: '), d.asked.length, d.posts.length], [1, true, 0, 0]);
});

Deno.test('the interview replays exactly the same before and after a late read', () => {
   const loaded = (server: Record<string, unknown>) =>
      ({
         ps: {
            id: 'a',
            user_id: 'u',
            token: 'tok',
            status: 'graded',
            name: 'Ana',
            team_decision: null,
            intake_flow: true,
            answers: { work: 'job', band: 'b10' },
            reads: {}
         },
         iv: { state: null, result: null, messenger: null, finished_at: null },
         steps: [step(1, { server })],
         contact: null,
         extra: {}
      }) as unknown as Loaded;
   const before = replay(loaded({ read: null }));
   const after = replay(loaded({ read: null, late: { tries: 0, at: ago(H), read: READ } }));
   assertEquals(after, before);
});

Deno.test('"Couldn’t record" is only for people who could not', () => {
   const d = { personWhy: [COULDNT_RECORD, 'x'], flags: ['couldnt_record'] } as unknown as Decision;
   const typed = [{ qid: 'video:v_work', typedFallback: true }] as unknown as Parameters<typeof withHonestVideo>[2];
   const text = step(2, { raw: 'cashier', video_path: null, server: null });
   const ours = withHonestVideo(d, { steps: [step(1), text] }, typed);
   assertEquals([ours.personWhy, ours.flags], [[AI_MISSED_VIDEO, 'x'], ['ai_missed_video']]);
   // Past the retake limit, or no recording at all: it stays "Couldn't record".
   assertEquals(withHonestVideo(d, { steps: [step(1, { server: { read: null, refused: 'retake_limit' } }), text] }, typed), d);
   assertEquals(withHonestVideo(d, { steps: [text] }, typed), d);
   assertEquals([aiMissed(step(1)), aiMissed(text), aiMissed(step(1, { server: { read: READ } }))], [true, false, false]);
});

Deno.test('the team card: not read yet is never "did not answer"', () => {
   const d = {
      summary: ['a', 'b', 'c'],
      extra: ['d', 'e', 'f'],
      bar: { pass: 65 },
      minorFlags: [],
      majorFlags: [],
      personWhy: [],
      unresolved: [],
      route: 'person'
   } as unknown as Decision;
   const v = { qid: 'q', question: 'q', english: 'Our AI could not read this one yet.', lang: '', seconds: 0, answers: false, url: null };
   const unread = teamCardLines(d, [{ ...v, unread: true }]).join('\n');
   assert(unread.includes('1 video not read yet by our AI') && unread.includes('(not read yet)') && !unread.includes('did not answer'));
   assert(teamCardLines(d, [v]).join('\n').includes('1 video did not answer the question'));
});

Deno.test('why a read failed, and a quick busy gets one more try inside the same wait', async () => {
   const cases: Array<[unknown, string]> = [
      [new Error('gemini 402: credits depleted'), 'down'],
      [new Error('gemini 503: busy'), 'down'],
      [new Error('gemini 429: slow down'), 'down'],
      [new Error('gemini 400: Unable to process input'), 'reply'],
      [new Error('gemini 400: API key not valid. Please pass a valid API key.'), 'down'],
      [new Error('gemini 400: API key expired. Please renew the API key.'), 'down'],
      [new Error('gemini 404: models/x is not found'), 'down'],
      [new DOMException('Signal timed out.', 'TimeoutError'), 'down'],
      [new SyntaxError('Unexpected end of JSON input'), 'reply']
   ];
   for (const [err, want] of cases) assertEquals(videoFailOf(err), want);
   const input = { kind: 'answer' as const, question: 'q', work: null, options: [], file: { mime: 'video/mp4', data: 'AA' } };
   const good = { ...READ };
   const run = async (...errs: Array<Error | null>) => {
      let calls = 0;
      const got = await tryVideoAnswer('k', input, () => {
         const e = errs[calls];
         calls += 1;
         return e ? Promise.reject(e) : Promise.resolve(good);
      });
      return [calls, got.read?.work ?? null, got.fail];
   };
   assertEquals(await run(new Error('gemini 503: busy'), null), [2, 'vendor', null]);
   assertEquals(await run(new Error('gemini 503: busy'), new Error('gemini 503: busy')), [2, null, 'down']);
   assertEquals(await run(new Error('gemini 402: no credit')), [1, null, 'down']);
   assertEquals(await run(new Error('gemini 400: bad')), [1, null, 'reply']);
   assertEquals(await tryVideoAnswer(null, input, () => Promise.resolve(good)), { read: null, fail: 'down' });
});

Deno.test('the posts: plain, short, and nothing decided', () => {
   const line = { question: '**What** do you do?', read: READ, url: 'https://x.test/1' };
   assertEquals(
      lateText('Ana', [line], 0),
      '🎥 Ana: 1 video read now. Our AI could not read it before.\n\n1. What do you do?\n   Sells food at a stall.\n\n⚠️ The AI can mishear quiet videos. Watch before you decide.'
   );
   assertEquals(
      videoButtons(Array.from({ length: 6 }, () => line)).map((r) => r.length),
      [4, 2]
   );
   assertEquals(videoButtons([{ ...line, url: null }]), []);
   const text = regradedText('Ana', 60, {
      score: 85,
      grade: {
         answers: [{ q: 'intro', transcript: 'Hi, I am Ana' }],
         gambling: { names: [{ name: 'SomeBet', count: 10 }] },
         medical: { severity: 'none' }
      }
   });
   assertEquals(text.split('\n').length, 4);
   assert(
      text.startsWith('🔁 Ana: 60 → 85/100.') &&
         text.includes('🎰 Gambling in their history: SomeBet ×10') &&
         text.endsWith('Your call: ✅ or ❌ on the card.')
   );
});

Deno.test('graded by the backup AI: once more by the main one, only while it is still open', () => {
   const row = (x: Partial<BackupRow> = {}): BackupRow => ({
      id: 'a',
      name: 'Ana',
      user_id: 'u',
      status: 'graded',
      created_at: ago(30 * H),
      graded_at: ago(29 * H),
      team_decision: null,
      team_card: { chat: -1, msg: 7 },
      followup_sent_at: null,
      ai_retries: 0,
      ai_retried_at: null,
      graded_by: 'deepseek',
      grade_error: 'gemini: gemini 402: …',
      ...x
   });
   assert(wantsMainGrade(row(), NOW));
   for (const x of [
      { team_decision: 'good' },
      { team_card: null },
      { followup_sent_at: ago(H) },
      { graded_by: 'gemini-3.8-flash' },
      { grade_error: null },
      { ai_retries: MAX_TRIES },
      { ai_retried_at: ago(60_000) },
      { graded_at: ago(60_000) },
      { created_at: ago(8 * 24 * H) },
      { status: 'failed' }
   ])
      assert(!wantsMainGrade(row(x), NOW), JSON.stringify(x));
});
