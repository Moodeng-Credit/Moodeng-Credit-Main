// Try "That's not right, let me explain" on one past person's papers with the real AI (kyc-cross-check
// {"interview_try": "<pre_screenings id>", "say": ["sahod ko tuwing 5 at 20", …], "locale": "fil"}): what we would ask,
// what our AI made of each answer, and the pay we would then read. {"open": true} = the one open question it would pick
// for them. {"pay": {"pay_rows": [{"d","php","n"}], "pay_seen": [{"from","to"}]}} = their deposits, for someone whose papers
// were read before 2026-12-24 (that read did not keep them). Nothing is saved, posted or sent. One small AI call an answer.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type { IntakeRead } from './intakeCards.ts';
import { type ExplainRead, nextQuestion } from './intakeInterview.ts';
import { decide } from './intakeInterviewDecide.ts';
import { explainFacts, shownWords } from './intakeInterviewExplain.ts';
import { type Deps, explainStep, type Loaded, replay, type StepRow, type Store } from './intakeInterviewServer.ts';
import { realDeps, supabaseStore } from './intakeInterviewWire.ts';

const MAX_SAY = 6;
type Try = { say?: unknown; open?: unknown; locale?: unknown; pay?: unknown };
/** The deposits given with the call, put where a read from today keeps them. Pure. */
export const withPay = (loaded: Loaded, pay: unknown): Loaded => {
   const p = pay as Pick<IntakeRead, 'pay_rows' | 'pay_seen'> | null | undefined;
   const { gcash } = loaded.ps.reads;
   if (!gcash || !Array.isArray(p?.pay_rows) || !Array.isArray(p?.pay_seen)) return loaded;
   return { ...loaded, ps: { ...loaded.ps, reads: { ...loaded.ps.reads, gcash: { ...gcash, pay_rows: p.pay_rows, pay_seen: p.pay_seen } } } };
};
export const tryOn = async (loaded: Loaded, deps: Pick<Deps, 'explain' | 'openQuestion'>, o: Try): Promise<Record<string, unknown>> => {
   const lang = o.locale === 'fil' ? 'fil' : 'en';
   if (o.open === true) {
      const r = replay({ ...loaded, iv: { ...(loaded.iv ?? { state: null, result: null, messenger: null, finished_at: null }), engine: loaded.iv?.engine ?? 1 } });
      const input = {
         facts: explainFacts(loaded.ps.answers, loaded.ps.reads, r.state, r.ev, loaded.ps.job ?? null),
         told: r.told.filter((t) => t.answered && !t.qid.startsWith('follow:betting_seen') && !t.qid.startsWith('photo:')),
         lang: lang as 'en' | 'fil'
      };
      return { input, question: await deps.openQuestion(input) };
   }
   // As if they had just tapped "That's not right" on the card: from the start, by the newest rules.
   const l: Loaded = {
      ...loaded,
      ps: { ...loaded.ps, user_id: 'try', status: 'open', answers: { ...loaded.ps.answers, mismatch: { v: 'not_right' } } },
      iv: { state: null, result: null, messenger: null, finished_at: null, engine: 2, asked: null },
      steps: []
   };
   const store = {
      ownOpen: () => Promise.resolve(l),
      takeAi: () => Promise.resolve(true),
      explainSave: (_id: string, _c: string, seq: number, explain: ExplainRead, extra: Record<string, unknown>) => {
         const s = l.steps.find((x) => x.seq === seq);
         if (s) s.server = { ...extra, explain };
         return Promise.resolve(explain);
      }
   } as unknown as Store;
   const said = (Array.isArray(o.say) ? o.say : []).filter((x): x is string => typeof x === 'string' && x.trim() !== '').slice(0, MAX_SAY);
   const turns: unknown[] = [];
   for (const [i, answer] of said.entries()) {
      const r = replay(l);
      const q = nextQuestion(r.state, r.ev, lang);
      if (q.done || !q.id.startsWith('follow:said_vs_shown')) break;
      const { text, options } = shownWords(q, null);
      const tapped = options.find((x) => x.label.toLowerCase() === answer.trim().toLowerCase() || x.id === answer.trim());
      const step: StepRow = {
         channel: 'app',
         seq: i + 1,
         qid: q.id,
         kind: q.kind,
         fact: null,
         raw: tapped ? null : answer.slice(0, 500),
         option_id: tapped?.id ?? null,
         ms: null,
         video_path: null,
         retakes: null,
         server: null,
         created_at: new Date(i).toISOString()
      } as StepRow;
      l.steps.push(step);
      const x = await explainStep(store, deps as Deps, 'try', l.ps.token, i + 1, lang);
      turns.push({ asked: text, options: options.map((y) => y.label), answer, read: x.explain, note: step.server?.note, paydays: step.server?.paydays, why: step.server?.why, fail: step.server?.fail });
   }
   const r = replay(l);
   const next = nextQuestion(r.state, r.ev, lang);
   const d = decide(r.state, r.decideEv);
   return {
      turns,
      next: next.done ? 'the end' : { id: next.id, asks: next.text, options: next.options.map((y) => y.label) },
      pay: { first: r.ev.provenPhp, explained: r.state.story.shownFix ?? r.state.story.lateFix ?? null, days: r.state.story.payDays ?? null },
      person: d.personWhy
   };
};
export const tryInterview = async (svc: SupabaseClient, id: string, o: Try): Promise<Record<string, unknown>> => {
   const l = await supabaseStore(svc).byId(id);
   return l ? { dry: true, ...(await tryOn(withPay(l, o.pay), realDeps(svc), o)) } : { error: 'not found' };
};
