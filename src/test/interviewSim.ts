// Income interview: simulated applicants (spec 3.9 "never stuck" + 3.10 + 3.11). Each one has GROUND-TRUTH
// facts and a scripted, messy way of answering; the runner drives the real engine and scores what was
// obtained against the truth. The AI is a table (deterministic). No real names, no real data.
// Used by src/test/interviewEval.test.ts and scripts/interview-eval.ts.
import {
   type AiRead,
   applyAnswer,
   closeInterview,
   emptyState,
   type Evidence,
   type FactId,
   type InterviewState,
   limitsOf,
   needsAi,
   nextQuestion,
   NO_EVIDENCE,
   type Question,
   type RawAnswer,
   type StepLog,
   type VideoRead
} from '@/lib/intake/interview';
import { decide, type Decision, tierOfPhp } from '@/lib/intake/interviewDecide';
import { bettingRead, type TxLine } from '@/lib/intake/interviewSignals';

export type Ask = Extract<Question, { done: false }>;
export type Truth = {
   kept: number;
   source: 'job' | 'sell' | 'family' | 'pension' | 'none';
   payday: 'd1530' | 'end' | 'week' | 'day' | 'changes' | 'project';
   household: 'me' | 'few' | 'many';
   /** Pesos a month. */
   debts: number;
   work?: string;
};
/** What an applicant does with one question: an answer, a photo (with the evidence after it is read), or nothing. */
export type Reply = RawAnswer | { silence: true } | { photoEv: Evidence; ok: boolean };
export type Persona = {
   name: string;
   /** cooperative = they try to answer, however messily (the ≥ 85% key-fact target is measured on these). */
   group: 'cooperative' | 'uncooperative' | 'scenario';
   truth: Truth;
   tier: 1 | 2 | 3 | 4 | 5;
   channel: 'app' | 'messenger';
   start?: InterviewState;
   ev: Evidence;
   reply: (q: Ask, ctx: { n: number; state: InterviewState; ev: Evidence }) => Reply;
   /** The mocked AI: typed answer → classification. Anything else = the AI failed. */
   ai?: Record<string, AiRead>;
   /** What this applicant should end as (checked by the tests). */
   expect?: { route?: Decision['route']; unresolved?: RegExp; flag?: string; tier?: number | null; why?: RegExp };
};
export type Run = {
   persona: Persona;
   state: InterviewState;
   ev: Evidence;
   decision: Decision;
   steps: StepLog[];
   shown: Ask[];
   stuck: boolean;
   aiCalls: number;
   capAtEnd: number;
};

export const ev = (x: Partial<Evidence> = {}): Evidence => ({ ...NO_EVIDENCE, ...x });
/** A clean payslip-style proof of `php` a month, with history and a bill on file. */
export const proven = (php: number, x: Partial<Evidence> = {}): Evidence =>
   ev({
      hasProof: true,
      readable: true,
      provenPhp: php,
      docType: 'payslip',
      own: true,
      recent: true,
      hasHistory: true,
      hasBill: true,
      ...x
   });

export const videoRead = (x: Partial<VideoRead> = {}): VideoRead => ({
   answers: true,
   lang: 'tl',
   seconds: 24,
   transcript: '(mock transcript)',
   english: 'Describes their work and pay.\nSpeaks freely, no reading.',
   amounts: [],
   months: null,
   work: null,
   role: null,
   pattern: null,
   people: null,
   tenure_months: null,
   pick: null,
   auth: { reading: false, prompted: false, lying_down: false, person_visible: true },
   show: null,
   ...x
});

const K = (n: number) => `${Math.round(n / 100) / 10}`.replace(/\.0$/, '');
const ES: Record<number, string> = {
   8: 'otso',
   9: 'nuwebe',
   10: 'dyes',
   11: 'onse',
   12: 'dose',
   13: 'trese',
   15: 'kinse',
   17: 'disisiyete',
   18: 'disiotso',
   20: 'bente',
   22: 'bente dos',
   25: 'bente singko',
   30: 'trenta'
};
/** The kept amount, said the way real answers come in. */
export const KEPT_STYLES: Record<string, (t: Truth) => string> = {
   k: (t) => `${K(t.kept)}k`,
   comma: (t) => t.kept.toLocaleString('en-US'),
   peso_space: (t) => `₱${t.kept.toLocaleString('en-US').replace(/,/g, ' ')}`,
   range: (t) => `${K(t.kept)}-${K(t.kept + 3000)}k`,
   words: (t) => `${ES[Math.round(t.kept / 1000)] ?? K(t.kept)} mil`,
   mga: (t) => `mga ${Math.round(t.kept / 1000)}`,
   thou: (t) => `${Math.round(t.kept / 1000)} thou`,
   weekly: (t) => `${K(t.kept / 4)}k per week`,
   daily: (t) => `arawan ${Math.round(t.kept / 22)}`,
   kinsenas: (t) => `${K(t.kept / 2)}k kada kinsenas`,
   taglish: (t) => `mga ${K(t.kept)}k po sir kada buwan, depende sa OT`,
   bisaya: (t) => `${ES[Math.round(t.kept / 1000)] ?? K(t.kept)} mil akong sweldo matag bulan`,
   sentence: (t) => `Ang naiiwan po sa akin ay nasa ${t.kept.toLocaleString('en-US')} pesos monthly`,
   small_no_unit: (t) => `${Math.round(t.kept / 22)}`
};
const SOURCE_SAY: Record<Truth['source'], string> = {
   job: 'empleyado po ako sa factory',
   sell: 'nagtitinda ako ng ulam sa palengke',
   family: 'padala ng asawa ko na OFW',
   pension: 'pension sa SSS',
   none: 'wala akong trabaho ngayon'
};
const PAYDAY_SAY: Record<Truth['payday'], string> = {
   d1530: 'kinsenas katapusan',
   end: 'tuwing katapusan',
   week: 'kada sabado',
   day: 'arawan',
   changes: 'pabago-bago po',
   project: 'pagtapos ng project'
};
const HOUSE_SAY: Record<Truth['household'], string> = { me: 'ako lang', few: 'asawa ko at 1 anak', many: 'asawa at 3 anak' };
const debtSay = (t: Truth) => (t.debts === 0 ? 'wala po' : `meron, ${t.debts} kada buwan`);
const DEBT_OPT = (d: number) => (d === 0 ? 'd0' : d < 1000 ? 'd1' : d <= 3000 ? 'd2' : 'd3');
const KEPT_OPT = (k: number) => `k${tierOfPhp(k)}`;

/** The truthful tap for a question (what a cooperative applicant picks when given buttons). */
export const truthTap = (q: Ask, t: Truth): RawAnswer => {
   if (q.kind === 'unit') return { kind: 'option', id: 'day' };
   if (q.kind === 'photo') return { kind: 'option', id: 'none' };
   const id =
      q.fact === 'kept'
         ? KEPT_OPT(t.kept)
         : q.fact === 'source'
           ? t.source
           : q.fact === 'payday'
             ? t.payday === 'project'
                ? 'changes'
                : t.payday
             : q.fact === 'household'
               ? t.household
               : q.fact === 'debts'
                 ? DEBT_OPT(t.debts)
                 : q.fact === 'proof_own'
                   ? 'mine_recent'
                   : (q.options[0]?.id ?? 'unsure');
   return { kind: 'option', id };
};
/** The truthful typed answer for a fact question. */
export const truthText = (q: Ask, t: Truth, keptStyle = 'k'): string =>
   q.kind === 'unit'
      ? 'kada araw'
      : q.fact === 'kept'
        ? KEPT_STYLES[keptStyle](t)
        : q.fact === 'source'
          ? SOURCE_SAY[t.source]
          : q.fact === 'payday'
            ? PAYDAY_SAY[t.payday]
            : q.fact === 'household'
              ? HOUSE_SAY[t.household]
              : q.fact === 'debts'
                ? debtSay(t)
                : q.fact === 'proof_own'
                  ? 'oo akin yan, last month lang'
                  : 'ok';
/** A truthful recorded answer for a base / show video (the mocked Gemini read). */
export const truthVideo = (q: Ask, t: Truth, x: Partial<VideoRead> = {}): RawAnswer => {
   const work = t.work ?? (t.source === 'sell' ? 'vendor' : t.source === 'job' ? 'office' : null);
   const per = t.payday === 'day' ? 'day' : t.payday === 'week' ? 'week' : t.payday === 'd1530' ? 'half' : 'month';
   const each = per === 'day' ? t.kept / 22 : per === 'week' ? t.kept / 4 : per === 'half' ? t.kept / 2 : t.kept;
   const base: Partial<VideoRead> =
      q.video === 'v_work'
         ? { work, role: 'worker', english: `Works as ${work ?? 'a worker'}; paid by their employer or customers.\nSpeaks freely.` }
         : q.video === 'v_pay'
           ? {
                pattern: t.payday,
                amounts: [{ php: Math.round(each), per, what: 'pay' }],
                english: `Paid ${PAYDAY_SAY[t.payday]}, about ₱${Math.round(each)} each time.\nSpeaks freely.`
             }
           : q.video === 'v_costs'
             ? {
                  amounts: t.debts ? [{ php: t.debts, per: 'month', what: 'debt' }] : [],
                  people: t.household === 'me' ? 0 : t.household === 'few' ? 2 : 4,
                  english: 'Lists rent, food and bills; little is left.\nSpeaks freely.'
               }
             : q.video === 'v_workpay'
               ? {
                    work,
                    pattern: t.payday,
                    amounts: [{ php: Math.round(each), per, what: 'pay' }],
                    english: 'Describes the work and when pay comes.\nSpeaks freely.'
                 }
               : {
                    show: {
                       visible: work === 'vendor' ? 'stall' : work === 'construction' ? 'site' : work === 'driver' ? 'vehicle' : 'office',
                       matches: true
                    },
                    english: 'Shows their place of work.\nOne sentence about it.'
                 };
   return { kind: 'video', read: videoRead({ ...base, ...x }), retakes: 0, ms: 40_000 };
};

/** A cooperative applicant: messy first try in `style`, clearer second try, the right button on the third. */
export const cooperative =
   (t: Truth, style: string, channel: 'app' | 'messenger', over: (q: Ask, n: number) => Reply | null = () => null) =>
   (q: Ask, ctx: { n: number }): Reply => {
      const special = over(q, ctx.n);
      if (special) return special;
      if (q.kind === 'video') return truthVideo(q, t);
      if (q.kind === 'photo') return { kind: 'option', id: 'none' };
      if (q.kind === 'follow' && q.contra === 'video_vs_said') {
         // Truthful: the figure nearer what they really keep.
         const nums = q.options.slice(0, 2).map((x) => Number(x.label.replace(/[^0-9]/g, '')));
         return { kind: 'option', id: Math.abs(nums[0] - t.kept) <= Math.abs(nums[1] - t.kept) ? 'use_low' : 'use_high' };
      }
      if (q.kind === 'follow') return { kind: 'option', id: q.options[0].id };
      if (q.kind === 'unit') return { kind: 'text', text: 'kada araw', ms: 5000 };
      if (q.level === 3) {
         const tap = truthTap(q, t) as { kind: 'option'; id: string };
         const at = q.options.findIndex((x) => x.id === tap.id);
         return channel === 'messenger' ? { kind: 'text', text: String(at + 1), numbered: true, ms: 4000 } : tap;
      }
      return { kind: 'text', text: truthText(q, t, q.level === 1 ? style : 'comma'), numbered: channel === 'messenger', ms: 9000 };
   };

/** Runs one applicant through the engine. `aiMode` 'table' (default), 'fail' (every AI call fails) or 'none' (never called). */
export const run = (p: Persona, aiMode: 'table' | 'fail' | 'none' = 'table'): Run => {
   let state = p.start ?? emptyState();
   let evidence = p.ev;
   const steps: StepLog[] = [];
   const shown: Ask[] = [];
   let aiCalls = 0;
   let stuck = true;
   for (let n = 0; n < 40; n += 1) {
      const q = nextQuestion(state, evidence, p.channel === 'messenger' ? 'fil' : 'en');
      if (q.done) {
         state = closeInterview(state, q.why === 'cap' ? 'cap' : 'complete');
         stuck = false;
         break;
      }
      shown.push(q);
      const reply = p.reply(q, { n, state, ev: evidence });
      if ('silence' in reply) {
         state = closeInterview(state, 'silence');
         stuck = false;
         break;
      }
      let raw: RawAnswer;
      if ('photoEv' in reply) {
         evidence = reply.photoEv;
         raw = { kind: 'photo', ok: reply.ok, ms: 20_000 };
      } else raw = reply;
      let ai: AiRead | undefined;
      if (aiMode !== 'none' && needsAi(state, evidence, raw)) {
         aiCalls += 1;
         ai = aiMode === 'fail' ? { failed: true } : (p.ai?.[(raw as { text: string }).text] ?? { failed: true });
      }
      const before = state;
      state = applyAnswer(state, evidence, raw, ai);
      if (state === before) break;
      if (state.last) steps.push(state.last);
   }
   return {
      persona: p,
      state,
      ev: evidence,
      decision: decide(state, evidence),
      steps,
      shown,
      stuck,
      aiCalls,
      capAtEnd: limitsOf(state, evidence).total
   };
};

// ── the applicants ──────────────────────────────────────────────────────────────────────────────────
const TRUTHS: Record<number, Truth> = {
   1: { kept: 8_000, source: 'sell', payday: 'day', household: 'many', debts: 500, work: 'vendor' },
   2: { kept: 12_000, source: 'job', payday: 'd1530', household: 'few', debts: 1_500, work: 'office' },
   3: { kept: 17_000, source: 'job', payday: 'd1530', household: 'few', debts: 0, work: 'office' },
   4: { kept: 22_000, source: 'job', payday: 'end', household: 'me', debts: 2_500, work: 'office' },
   5: { kept: 30_000, source: 'job', payday: 'end', household: 'few', debts: 4_000, work: 'office' }
};
const TIERS = [1, 2, 3, 4, 5] as const;

const txDay = (d: number) => `2026-11-${String(d).padStart(2, '0')}`;
/** Steady worker: salary in twice, ₱3,200 to BingoPlus spread over 9 days. */
export const BETTING_LINES: TxLine[] = [
   { date: txDay(1), time: '09:00', amount: 6_500, dir: 'in', text: 'Salary ACME MFG CORP' },
   { date: txDay(15), time: '09:00', amount: 6_500, dir: 'in', text: 'Salary ACME MFG CORP' },
   ...[2, 4, 7, 9, 12, 16, 19, 23, 27].map((d, i) => ({
      date: txDay(d),
      time: i % 3 === 0 ? '23:40' : '20:10',
      amount: i === 0 ? 400 : 350,
      dir: 'out' as const,
      text: 'Payment to BINGO PLUS'
   })),
   { date: txDay(3), time: '12:00', amount: 900, dir: 'out', text: 'Meralco bill' },
   { date: txDay(20), time: '18:00', amount: 300, dir: 'out', text: 'Send Money to Elizabeth Cruz' }
];
export const CLEAN_VENDOR_LINES: TxLine[] = Array.from({ length: 26 }, (_, i) => ({
   date: txDay(i + 1),
   time: '19:00',
   amount: 650 + (i % 5) * 40,
   dir: 'in' as const,
   text: 'Received from customer QR'
}));

export const personas = (): Persona[] => {
   const out: Persona[] = [];
   // A. Cooperative but messy, no proof yet, cold start (the hardest for the key fact), Messenger and app.
   const styles = Object.keys(KEPT_STYLES);
   let i = 0;
   for (const tier of TIERS) {
      for (const style of styles) {
         i += 1;
         const t = TRUTHS[tier];
         const channel = i % 2 ? 'messenger' : 'app';
         out.push({
            name: `T${tier} cold · ${style} · ${channel}`,
            group: 'cooperative',
            truth: t,
            tier,
            channel,
            ev: ev({ hasHistory: true, hasBill: true }),
            reply: cooperative(t, style, channel)
         });
      }
   }
   // B. Cooperative with a clean proof and the cards answered: almost nothing to ask.
   for (const tier of TIERS) {
      const t = TRUTHS[tier];
      const start = emptyState();
      start.story.saidMonthly = t.kept;
      start.facts.kept = { ...start.facts.kept, status: 'said', value: t.kept, via: 'card' };
      start.facts.source = { ...start.facts.source, status: 'said', value: t.source, via: 'card' };
      start.facts.payday = { ...start.facts.payday, status: 'said', value: t.payday, via: 'card' };
      start.facts.debts = { ...start.facts.debts, status: 'said', value: t.debts, via: 'card' };
      out.push({
         name: `T${tier} clean proof after the cards · app`,
         group: 'cooperative',
         truth: t,
         tier,
         channel: 'app',
         start,
         ev: proven(t.kept),
         reply: cooperative(t, 'k', 'app')
      });
   }
   // B2. Cooperative, with first answers written independently of the parser's own table (so the score is not circular).
   const HARD: Array<[string, number, string?]> = [
      ['sakto lang po pang gastos', 9_000, 'siguro 9k'],
      ['depende po sa byahe minsan 500 minsan 800 kada araw', 12_000],
      ['15', 15_000],
      ['3 to 4 hundred a day', 7_000],
      ['minimum', 13_400, '610 a day'],
      ['8,5', 8_500],
      ['di naman kalakihan mga sampu lang', 10_000],
      ['10k net, 14k gross', 10_000],
      ['13th month pa lang', 12_000, '12k'],
      ['yung sahod ko 16,500 pero bawas pa SSS kaya 15k na lang', 15_000],
      ['6500', 13_000],
      ['twenty', 20_000],
      ['25k pataas', 28_000],
      ['below 10k', 8_000],
      ['wala pang 10k', 9_000],
      ['mga 400 lang kita ko', 8_800],
      ['kulang kulang 20', 19_000],
      ['P18,5OO', 18_500, '18500'],
      ['1k a day pag may pasada', 22_000],
      ['yung sa akin lang? mga onse', 11_000]
   ];
   HARD.forEach(([text, kept, second], n) => {
      const tier = tierOfPhp(kept);
      const t: Truth = {
         ...TRUTHS[tier],
         kept,
         payday: text === '6500' ? 'd1530' : /day|araw|pasada|400/.test(text) ? 'day' : TRUTHS[tier].payday
      };
      const channel = n % 2 ? 'messenger' : 'app';
      out.push({
         name: `hard · "${text}" (truth ₱${kept.toLocaleString('en-US')})`,
         group: 'cooperative',
         truth: t,
         tier,
         channel,
         ev: ev({ hasHistory: true, hasBill: true }),
         reply: cooperative(t, 'comma', channel, (q) =>
            q.kind === 'fact' && q.fact === 'kept' && q.level === 1
               ? { kind: 'text', text, numbered: channel === 'messenger', ms: 8000 }
               : q.kind === 'fact' && q.fact === 'kept' && q.level === 2 && second
                 ? { kind: 'text', text: second, numbered: channel === 'messenger', ms: 8000 }
                 : null
         )
      });
   });
   // B3. Evidence by tier (3.11): no history or bill on file yet.
   out.push({
      name: 'T2 no history or bill yet: sends the history, has no bill',
      group: 'cooperative',
      truth: TRUTHS[2],
      tier: 2,
      channel: 'app',
      ev: ev({ hasProof: true, readable: true, provenPhp: 12_000, docType: 'payslip', own: true, recent: true }),
      expect: { route: 'person', why: /one bill/ },
      reply: cooperative(TRUTHS[2], 'k', 'app', (q) =>
         q.photo === 'history'
            ? {
                 photoEv: ev({
                    hasProof: true,
                    readable: true,
                    provenPhp: 12_000,
                    docType: 'payslip',
                    own: true,
                    recent: true,
                    hasHistory: true,
                    bet: bettingRead(CLEAN_VENDOR_LINES, 12_000)
                 }),
                 ok: true
              }
            : null
      )
   });
   // C. Uncooperative styles (no target on the key fact; they must still finish).
   const sellers: Truth = { ...TRUTHS[2], source: 'sell', payday: 'day', work: 'vendor' };
   const bad: Array<[string, Persona['reply'], 1 | 2 | 3 | 4 | 5]> = [
      ['one word every time', () => ({ kind: 'text', text: 'ok', ms: 1500 }), 2],
      ['wrong topic every time', () => ({ kind: 'text', text: 'kailan po marerelease ang loan ko?', ms: 4000 }), 2],
      ['emoji only', () => ({ kind: 'text', text: '🙏🙏', ms: 1000 }), 3],
      ['refuses everything', () => ({ kind: 'text', text: 'secret', ms: 2000 }), 4],
      ['ewan to everything', () => ({ kind: 'text', text: 'ewan ko po', ms: 2000 }), 1],
      ['sends a photo to everything (unreadable)', () => ({ photoEv: ev(), ok: false }), 2],
      ['goes silent at once', () => ({ silence: true }), 2],
      ['answers two, then silent', (q, c) => (c.n >= 2 ? { silence: true } : cooperative(TRUTHS[3], 'k', 'app')(q, c)), 3],
      ['"same" to everything', () => ({ kind: 'text', text: 'same pa rin po', ms: 2000 }), 5],
      ['random letters', () => ({ kind: 'text', text: 'asdkj qwe', ms: 800 }), 2],
      [
         'taps "I’m not sure" whenever it is there',
         (q) =>
            q.options.some((x) => x.id === 'unsure') ? { kind: 'option', id: 'unsure' } : { kind: 'text', text: 'di ko alam', ms: 1500 },
         2
      ],
      [
         'answers a different question each time',
         (q) => ({ kind: 'text', text: q.fact === 'kept' ? 'kinsenas katapusan po ang sahod' : 'mga 12k', ms: 5000 }),
         2
      ]
   ];
   for (const [name, reply, tier] of bad)
      out.push({
         name: `uncooperative · ${name}`,
         group: 'uncooperative',
         truth: tier === 2 ? sellers : TRUTHS[tier],
         tier,
         channel: 'messenger',
         ev: ev({ hasHistory: true, hasBill: true }),
         reply
      });

   // D. Scenarios the spec names.
   const t2 = TRUTHS[2];
   // Mixed Tagalog / Bisaya / English in one applicant.
   out.push({
      name: 'mixes Tagalog, Bisaya and English',
      group: 'cooperative',
      truth: t2,
      tier: 2,
      channel: 'messenger',
      ev: ev({ hasHistory: true, hasBill: true }),
      reply: cooperative(t2, 'bisaya', 'messenger', (q) =>
         q.kind !== 'fact' || q.level > 1
            ? null
            : q.fact === 'source'
              ? { kind: 'text', text: 'nagtrabaho ko sa company, staff', numbered: true }
              : q.fact === 'household'
                ? { kind: 'text', text: 'akong asawa ug 1 anak', numbered: true }
                : q.fact === 'debts'
                  ? { kind: 'text', text: 'naa, 1500 matag bulan sa motor', numbered: true }
                  : null
      )
   });
   // A typed answer only the AI can read.
   out.push({
      name: 'needs the AI: "minimum lang po sa NCR"',
      group: 'cooperative',
      truth: { ...TRUTHS[3], kept: 15_000 },
      tier: 3,
      channel: 'app',
      ev: ev({ hasHistory: true, hasBill: true }),
      ai: {
         'minimum lang po sa NCR, buo ko naiuuwi': {
            fact: 'kept',
            value: 15_000,
            answered: true,
            off_topic: false,
            note: 'minimum wage, NCR'
         }
      },
      reply: cooperative({ ...TRUTHS[3], kept: 15_000 }, 'k', 'app', (q) =>
         q.fact === 'kept' && q.level === 1 ? { kind: 'text', text: 'minimum lang po sa NCR, buo ko naiuuwi', ms: 9000 } : null
      )
   });
   // Sends a photo instead of words: the proof reader gives the figure.
   out.push({
      name: 'sends a payslip photo instead of an amount',
      group: 'cooperative',
      truth: TRUTHS[3],
      tier: 3,
      channel: 'messenger',
      ev: ev({ hasBill: true }),
      reply: cooperative(TRUTHS[3], 'k', 'messenger', (q) =>
         q.fact === 'kept' && q.kind === 'fact' ? { photoEv: proven(17_000), ok: true } : null
      )
   });
   // Changes their answer while another fact is asked.
   {
      const t: Truth = { ...TRUTHS[4], kept: 22_000 };
      let fixed = false;
      out.push({
         name: 'changes their answer: "ay mali, 22k pala sweldo ko"',
         group: 'cooperative',
         truth: t,
         tier: 4,
         channel: 'messenger',
         ev: proven(26_000, { own: null }),
         expect: { flag: 'changed_answer', tier: 4 },
         start: (() => {
            const s0 = emptyState();
            s0.story.saidMonthly = 25_000;
            s0.facts.kept = { ...s0.facts.kept, status: 'said', value: 25_000, via: 'card' };
            return s0;
         })(),
         reply: cooperative(t, 'k', 'messenger', (q) => {
            if (!fixed && q.kind === 'fact' && q.fact === 'household') {
               fixed = true;
               return { kind: 'text', text: 'ay mali, 22k pala sweldo ko', numbered: true };
            }
            return null;
         })
      });
   }
   // Family money.
   const fam: Truth = { kept: 9_000, source: 'family', payday: 'end', household: 'many', debts: 0 };
   out.push({
      name: 'family money: husband abroad sends ₱9,000',
      group: 'cooperative',
      truth: fam,
      tier: 1,
      channel: 'app',
      ev: ev({
         hasProof: true,
         readable: true,
         provenPhp: 9_000,
         docType: 'remittance_history',
         own: true,
         recent: true,
         hasHistory: true,
         hasBill: true
      }),
      expect: { route: 'person', why: /family/i },
      reply: cooperative(fam, 'comma', 'app', (q) =>
         q.kind === 'video'
            ? truthVideo(
                 q,
                 fam,
                 q.video === 'v_work' ? { work: null, english: 'Her husband abroad sends money every month.\nSpeaks freely.' } : {}
              )
            : null
      )
   });
   // The ₱40,000-vs-₱11,773 case (spec 3.8).
   const seller40: Truth = { kept: 11_000, source: 'sell', payday: 'day', household: 'few', debts: 1_000, work: 'vendor' };
   {
      const start = emptyState();
      start.story.saidMonthly = 40_000;
      start.facts.kept = { ...start.facts.kept, status: 'said', value: 40_000, via: 'card' };
      start.facts.source = { ...start.facts.source, status: 'said', value: 'sell', via: 'card' };
      out.push({
         name: 'seller says ₱40,000, statement shows ₱11,773 — "benta yun"',
         group: 'cooperative',
         truth: seller40,
         tier: 2,
         channel: 'app',
         start,
         ev: ev({
            hasProof: true,
            readable: true,
            provenPhp: 11_773,
            docType: 'bank_statement',
            own: true,
            recent: true,
            hasHistory: true,
            hasBill: true
         }),
         expect: { tier: 2 },
         reply: cooperative(seller40, 'k', 'app', (q) =>
            q.contra === 'said_vs_shown'
               ? { kind: 'text', text: 'benta po yun, hindi pa bawas ang puhunan', ms: 8000 }
               : q.fact === 'kept' && q.kind === 'fact'
                 ? { kind: 'text', text: 'mga 11k na lang po ang natitira', ms: 7000 }
                 : null
         )
      });
      out.push({
         name: 'seller says ₱40,000, statement shows ₱11,773 — "the rest is cash"',
         group: 'scenario',
         truth: seller40,
         tier: 2,
         channel: 'app',
         start,
         ev: ev({
            hasProof: true,
            readable: true,
            provenPhp: 11_773,
            docType: 'bank_statement',
            own: true,
            recent: true,
            hasHistory: true,
            hasBill: true
         }),
         expect: { route: 'person', why: /twice/ },
         reply: cooperative(seller40, 'k', 'app', (q) =>
            q.contra === 'said_vs_shown'
               ? { kind: 'option', id: 'cash' }
               : q.contra === 'video_vs_said'
                 ? { kind: 'option', id: 'use_high' }
                 : q.video === 'v_pay'
                   ? truthVideo(q, { ...seller40, kept: 40_000 })
                   : null
         )
      });
   }
   // The construction case (spec 3.10): ₱18,000 a month, a ₱100,000 transfer "for 3 months".
   const builder: Truth = { kept: 18_000, source: 'job', payday: 'project', household: 'few', debts: 0, work: 'construction' };
   const builderStart = () => {
      const s = emptyState();
      s.story.saidMonthly = 18_000;
      s.facts.kept = { ...s.facts.kept, status: 'said', value: 18_000, via: 'card' };
      s.facts.source = { ...s.facts.source, status: 'said', value: 'job', via: 'card' };
      return s;
   };
   const builderEv = ev({
      hasProof: true,
      readable: true,
      provenPhp: null,
      docType: 'ewallet_history',
      own: true,
      recent: true,
      lumpPhp: 100_000,
      hasHistory: true,
      hasBill: true
   });
   const builderCase = (name: string, second: (q: Ask) => Reply, expect: Persona['expect']): Persona => ({
      name: `construction 18k × 3 ≠ 100k — ${name}`,
      group: 'scenario',
      truth: builder,
      tier: 2,
      channel: 'app',
      start: builderStart(),
      ev: builderEv,
      expect,
      reply: cooperative(builder, 'k', 'app', (q) => {
         if (q.contra === 'lump_vs_rate' && q.level === 1) return { kind: 'text', text: 'bayad po yan sa 3 buwan na trabaho', ms: 9000 };
         if (q.contra === 'lump_vs_rate') return second(q);
         if (q.contra) return { kind: 'option', id: q.options.some((x) => x.id === 'worker_lump') ? 'worker_lump' : 'unsure' };
         if (q.video === 'v_work') return truthVideo(q, builder, { work: 'construction', role: 'worker' });
         if (q.video === 'v_pay')
            return truthVideo(q, builder, { pattern: 'project', amounts: [{ php: 18_000, per: 'month', what: 'pay' }], months: 3 });
         return null;
      })
   });
   out.push(
      builderCase(
         '"I’m the foreman and pay 4 workers"',
         () => ({ kind: 'text', text: 'ako po ang foreman, binabayaran ko ang 4 na tauhan ko diyan', ms: 9000 }),
         { route: 'person', flag: 'team_money', why: /not their pay/ }
      ),
      builderCase('"it’s 6 months"', () => ({ kind: 'text', text: '6 months po pala yan', ms: 5000 }), { flag: 'changed_period' }),
      builderCase('"I don’t know"', () => ({ kind: 'text', text: 'di ko alam', ms: 3000 }), {
         route: 'person',
         unresolved: /₱18,000 × 3 = ₱54,000 ≠ ₱100,000/
      }),
      builderCase('silence', () => ({ silence: true }), { route: 'person', unresolved: /₱18,000 × 3 = ₱54,000 ≠ ₱100,000/ })
   );
   // A vendor confusing sales with profit, by video.
   const vendor: Truth = { kept: 9_000, source: 'sell', payday: 'day', household: 'few', debts: 0, work: 'vendor' };
   {
      const s = emptyState();
      s.story.saidMonthly = 22_000;
      s.facts.kept = { ...s.facts.kept, status: 'said', value: 22_000, via: 'card' };
      s.facts.source = { ...s.facts.source, status: 'said', value: 'sell', via: 'card' };
      out.push({
         name: 'vendor gives sales as take-home, by video',
         group: 'scenario',
         truth: vendor,
         tier: 1,
         channel: 'app',
         start: s,
         ev: ev({ hasHistory: true, hasBill: true }),
         expect: { tier: 1 },
         reply: cooperative(vendor, 'k', 'app', (q) => {
            if (q.video === 'v_pay')
               return truthVideo(q, vendor, {
                  pattern: 'day',
                  amounts: [{ php: 1_000, per: 'day', what: 'sales' }],
                  english: 'Sells about ₱1,000 of food a day.\nDoes not mention costs.'
               });
            if (q.contra === 'sales_vs_keep')
               return {
                  kind: 'video',
                  read: videoRead({
                     pick: 'sales',
                     english: 'Says the ₱22,000 is her sales; after buying goods about ₱9,000 is left.\nSpeaks freely.'
                  }),
                  retakes: 1,
                  ms: 30_000
               };
            if (q.fact === 'kept' && q.kind === 'fact') return { kind: 'text', text: 'mga 9k po ang tubo', ms: 6000 };
            return null;
         })
      });
   }
   // A video that does not answer the question, twice.
   out.push({
      name: 'video does not answer the question, twice',
      group: 'scenario',
      truth: t2,
      tier: 2,
      channel: 'app',
      ev: ev({ hasHistory: true, hasBill: true }),
      reply: cooperative(t2, 'k', 'app', (q) =>
         q.video === 'v_work'
            ? {
                 kind: 'video',
                 read: videoRead({ answers: false, english: 'Greets and asks when the loan will be released.\nDoes not describe work.' }),
                 retakes: 0,
                 ms: 20_000
              }
            : null
      )
   });
   // Recording fails, then a pasted AI-style typed answer.
   out.push({
      name: 'recording fails, then a pasted AI-style typed answer',
      group: 'scenario',
      truth: t2,
      tier: 2,
      channel: 'app',
      ev: ev({ hasHistory: true, hasBill: true }),
      expect: { route: 'person', flag: 'pasted_answer', why: /pasted/ },
      reply: cooperative(t2, 'k', 'app', (q) =>
         q.video === 'v_work'
            ? q.allowType
               ? {
                    kind: 'text',
                    text: 'As a dedicated office staff member, I consistently fulfil my professional responsibilities; furthermore, I am committed to meeting all of my financial obligations responsibly. My employer compensates me on a semi-monthly basis, and I ensure timely payments at all times.',
                    ms: 4000
                 }
               : { kind: 'video', read: null, retakes: 2, ms: 60_000 }
            : null
      )
   });
   // "Show me": a vendor whose video matches, and a "construction worker" at an office desk.
   out.push({
      name: 'vendor whose "show me" video shows her stall',
      group: 'scenario',
      truth: TRUTHS[1],
      tier: 1,
      channel: 'app',
      ev: ev({ hasHistory: true, hasBill: true }),
      reply: cooperative(TRUTHS[1], 'k', 'app')
   });
   out.push({
      name: '"construction worker" whose "show me" video shows an office desk',
      group: 'scenario',
      truth: { ...builder, payday: 'week', kept: 12_000 },
      tier: 2,
      channel: 'app',
      ev: ev({ hasHistory: true, hasBill: true }),
      expect: { route: 'person', why: /show me/ },
      reply: cooperative({ ...builder, payday: 'week', kept: 12_000 }, 'k', 'app', (q) =>
         q.video === 'v_show'
            ? truthVideo(q, builder, {
                 show: { visible: 'office', matches: false },
                 english: 'Shows a desk with a computer.\nSays "this is where I work".'
              })
            : q.contra === 'show_mismatch'
              ? { kind: 'option', id: 'unsure' }
              : null
      )
   });
   // 3.11: three end-to-end applicants.
   const cleanVendor: Truth = { kept: 13_000, source: 'sell', payday: 'day', household: 'few', debts: 0, work: 'vendor' };
   out.push({
      name: '3.11 clean vendor',
      group: 'cooperative',
      truth: cleanVendor,
      tier: 2,
      channel: 'app',
      ev: ev({
         hasProof: true,
         readable: true,
         provenPhp: 13_000,
         docType: 'ewallet_history',
         own: true,
         recent: true,
         hasHistory: true,
         hasBill: true,
         bet: bettingRead(CLEAN_VENDOR_LINES, 13_000),
         leftOverPhp: 4_000
      }),
      expect: { route: 'auto_ok' },
      reply: cooperative(cleanVendor, 'k', 'app')
   });
   const steady: Truth = { kept: 13_000, source: 'job', payday: 'd1530', household: 'few', debts: 0, work: 'office' };
   out.push({
      name: '3.11 steady worker with ₱3,200 betting on 9 days',
      group: 'scenario',
      truth: steady,
      tier: 2,
      channel: 'app',
      ev: proven(13_000, { bet: bettingRead(BETTING_LINES, 13_000), betSaid: 'low', leftOverPhp: 3_000 }),
      expect: { route: 'person', why: /Betting/ },
      reply: cooperative(steady, 'k', 'app', (q) => (q.contra === 'betting_seen' ? { kind: 'option', id: 'bet_yes' } : null))
   });
   const pressed: Truth = { kept: 11_000, source: 'job', payday: 'd1530', household: 'many', debts: 4_500, work: 'office' };
   out.push({
      name: '3.11 two lending apps, late bills, urgent wording',
      group: 'scenario',
      truth: pressed,
      tier: 2,
      channel: 'messenger',
      ev: proven(11_000, {
         own: null,
         leftOverPhp: -500,
         desperation: { lateBills: true, lendingApps: 2, lateWithLender: true, urgentMax: true }
      }),
      expect: { route: 'person', why: /pressure/ },
      reply: cooperative(pressed, 'k', 'messenger', (q) =>
         q.fact === 'proof_own' && q.level === 1
            ? { kind: 'text', text: 'oo akin yan, KAILANGAN KO NA NGAYON please', numbered: true }
            : null
      )
   });
   return out;
};

// ── the report ──────────────────────────────────────────────────────────────────────────────────────
const KEY: FactId[] = ['kept', 'source', 'payday', 'debts', 'household'];
export type Report = {
   applicants: number;
   finished: number;
   stuck: string[];
   avgQuestions: number;
   maxQuestions: number;
   overCap: string[];
   maxNoVideo: number;
   cooperative: { n: number; keyFact: number; keyFactRight: number; keyFactWrong: string[]; factsObtained: number; factsAsked: number };
   all: { keyFact: number; factsObtained: number; factsAsked: number };
   person: Array<{ name: string; why: string[] }>;
   routes: Record<string, number>;
   byTier: Record<number, { n: number; avg: number; max: number }>;
   ai: { calls: number; max: number };
   videos: { total: number; max: number };
   /** Spec 3.12: per proven-income band. */
   byBand: Record<string, { n: number; passes: number; explore: number; major: number; avgRank: number; avgScore: number; bar: number }>;
};
/** Is the figure the interview ended with right for this applicant? (Same tier as the truth, or within 15%.) */
export const keptRight = (r: Run) => {
   const got = r.decision.usedPhp;
   const t = r.persona.truth.kept;
   return got != null && (tierOfPhp(got) === tierOfPhp(t) || Math.abs(got - t) <= 0.15 * t);
};
export const report = (runs: Run[]): Report => {
   const coop = runs.filter((r) => r.persona.group === 'cooperative');
   const obtained = (r: Run) => KEY.filter((f) => r.decision.facts[f].status !== 'not_given').length;
   const byTier: Report['byTier'] = {};
   for (const r of runs) {
      const b = (byTier[r.persona.tier] ??= { n: 0, avg: 0, max: 0 });
      b.n += 1;
      b.avg += r.state.asked;
      b.max = Math.max(b.max, r.state.asked);
   }
   for (const b of Object.values(byTier)) b.avg = Math.round((b.avg / b.n) * 10) / 10;
   const routes: Record<string, number> = {};
   for (const r of runs) routes[r.decision.route] = (routes[r.decision.route] ?? 0) + 1;
   const byBand: Report['byBand'] = {};
   for (const r of runs) {
      const d = r.decision;
      const key = d.provenPhp == null ? `not proven (bar ${d.bar.pass})` : d.bar.band;
      const b = (byBand[key] ??= { n: 0, passes: 0, explore: 0, major: 0, avgRank: 0, avgScore: 0, bar: d.bar.pass });
      b.n += 1;
      b.passes += d.bar.passes ? 1 : 0;
      b.explore += d.explore_eligible ? 1 : 0;
      b.major += d.majorFlags.length ? 1 : 0;
      b.avgRank += d.rank_score;
      b.avgScore += d.interviewScore;
   }
   for (const b of Object.values(byBand)) {
      b.avgRank = Math.round(b.avgRank / b.n);
      b.avgScore = Math.round(b.avgScore / b.n);
   }
   return {
      byBand,
      applicants: runs.length,
      finished: runs.filter((r) => !r.stuck).length,
      stuck: runs.filter((r) => r.stuck).map((r) => r.persona.name),
      avgQuestions: Math.round((runs.reduce((n, r) => n + r.state.asked, 0) / runs.length) * 10) / 10,
      maxQuestions: Math.max(...runs.map((r) => r.state.asked)),
      overCap: runs.filter((r) => r.shown.length > r.capAtEnd || r.state.asked > 12).map((r) => r.persona.name),
      maxNoVideo: Math.max(0, ...runs.filter((r) => r.state.videos === 0 && r.capAtEnd === 8).map((r) => r.state.asked)),
      cooperative: {
         n: coop.length,
         keyFact: coop.filter((r) => r.decision.usedPhp != null).length,
         keyFactRight: coop.filter(keptRight).length,
         keyFactWrong: coop
            .filter((r) => r.decision.usedPhp != null && !keptRight(r))
            .map((r) => `${r.persona.name}: got ${r.decision.usedPhp}, truth ${r.persona.truth.kept}`),
         factsObtained: coop.reduce((n, r) => n + obtained(r), 0),
         factsAsked: coop.length * KEY.length
      },
      all: {
         keyFact: runs.filter((r) => r.decision.usedPhp != null).length,
         factsObtained: runs.reduce((n, r) => n + obtained(r), 0),
         factsAsked: runs.length * KEY.length
      },
      person: runs.filter((r) => r.decision.route !== 'auto_ok').map((r) => ({ name: r.persona.name, why: r.decision.personWhy })),
      routes,
      byTier,
      ai: { calls: runs.reduce((n, r) => n + r.aiCalls, 0), max: Math.max(...runs.map((r) => r.state.ai)) },
      videos: { total: runs.reduce((n, r) => n + r.state.videos, 0), max: Math.max(...runs.map((r) => r.state.videos)) }
   };
};
const pct = (a: number, b: number) => `${b ? Math.round((a / b) * 1000) / 10 : 0}%`;
export const printReport = (r: Report): string =>
   [
      `Applicants: ${r.applicants}`,
      `Reached a decision: ${r.finished}/${r.applicants} (${pct(r.finished, r.applicants)})${r.stuck.length ? ` STUCK: ${r.stuck.join('; ')}` : ''}`,
      `Questions: average ${r.avgQuestions}, max ${r.maxQuestions}; max on the no-video route (cap 8): ${r.maxNoVideo}; over their cap: ${r.overCap.length}`,
      `By tier: ${Object.entries(r.byTier)
         .map(([t, b]) => `T${t} n=${b.n} avg ${b.avg} max ${b.max}`)
         .join(' · ')}`,
      `Cooperative-but-messy (${r.cooperative.n}): key fact obtained ${r.cooperative.keyFact}/${r.cooperative.n} (${pct(r.cooperative.keyFact, r.cooperative.n)}); right value ${r.cooperative.keyFactRight}/${r.cooperative.n} (${pct(r.cooperative.keyFactRight, r.cooperative.n)}); wrong value ${r.cooperative.keyFactWrong.length}`,
      ...r.cooperative.keyFactWrong.map((w) => `   wrong: ${w}`),
      `Cooperative: facts obtained ${r.cooperative.factsObtained}/${r.cooperative.factsAsked} (${pct(r.cooperative.factsObtained, r.cooperative.factsAsked)})`,
      `Everyone: key fact ${r.all.keyFact}/${r.applicants} (${pct(r.all.keyFact, r.applicants)}); facts ${r.all.factsObtained}/${r.all.factsAsked} (${pct(r.all.factsObtained, r.all.factsAsked)})`,
      `Routes: ${Object.entries(r.routes)
         .map(([k, v]) => `${k} ${v}`)
         .join(' · ')}`,
      `AI calls: ${r.ai.calls} in all, most for one applicant ${r.ai.max} (budget 4)`,
      `Videos: ${r.videos.total} in all, most for one applicant ${r.videos.max} (ceiling 7)`,
      'By proven-income band (3.12):',
      ...Object.entries(r.byBand).map(
         ([k, b]) =>
            `   ${k}: n=${b.n} · bar ${b.bar} · average score ${b.avgScore} · average rank ${b.avgRank} · pass ${b.passes} · explore-eligible ${b.explore} · with a major flag ${b.major}`
      ),
      'A person decides:',
      ...r.person.map((p) => `   ${p.name} — ${p.why.slice(0, 3).join(' | ')}`)
   ].join('\n');
