import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { withToday } from './aiToday.ts';
import { geminiTokens, logAiUsage } from './aiUsage.ts';
import { GEMINI_MODEL } from './geminiModel.ts';
import { aiCalibration, type SignalRow, signalStats } from './signalReport.ts';
import { sendTelegramMessage } from './telegram.ts';

// The AI brain's weekly learning (George, 2026-12-01). Every Monday (loan-weekly-digest event
// 'ai_brain_learn', pg_cron 'ai-brain-learn'):
//   1. what really happened to finished loans, per signal (loan_signal_rows → signalStats; numbers only,
//      never a borrower's words),
//   2. how good the AI's predictions were, counting ONLY reads made before the loan was funded
//      (loan_signal_rows' ai_chance_pct, and public.ai_review_outcomes for the borrower reads),
//   3. the AI proposes at most MAX_NEW lessons, each backed by at least MIN_LOANS finished loans,
//   4. they are saved as 'proposed' and posted to the team chat. Nothing reaches a prompt until someone
//      approves it in Admin → AI brain (status 'live').

export const MIN_LOANS = 8;
export const MAX_NEW = 5;
export const ADMIN_BRAIN_URL = 'https://moodeng.app/admin/ai-brain';

export type ReviewOutcome = { repay_chance: number | null; verdict: string | null; outcome: string };
export type Lesson = { id: string; lesson: string; status: string; area: string };
export type Proposal = { area: string; lesson: string; n: number; why: string };

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

/** The AI borrower reads vs outcomes: per verdict and per predicted band. Pure. */
export const reviewCalibration = (rows: ReviewOutcome[]) => {
   const done = rows.filter((r) => r.outcome && r.outcome !== 'not_due');
   const onTime = (list: ReviewOutcome[]) => pct(list.filter((r) => r.outcome === 'on_time').length, list.length);
   const byVerdict = ['lend', 'careful', 'hold']
      .map((v) => {
         const list = done.filter((r) => r.verdict === v);
         return { verdict: v, loans: list.length, onTimePct: onTime(list) };
      })
      .filter((x) => x.loans);
   const bands: Array<[string, number, number]> = [
      ['80-100', 80, 101],
      ['60-79', 60, 80],
      ['0-59', 0, 60]
   ];
   const byBand = bands
      .map(([label, lo, hi]) => {
         const list = done.filter((r) => r.repay_chance != null && r.repay_chance >= lo && r.repay_chance < hi);
         const predicted = list.length ? Math.round(list.reduce((a, r) => a + Number(r.repay_chance), 0) / list.length) : 0;
         return { band: label, loans: list.length, predicted, onTimePct: onTime(list) };
      })
      .filter((x) => x.loans);
   return { loans: done.length, byVerdict, byBand };
};

/** What the learning AI sees: aggregates only. Pure. */
export const learnInput = (rows: SignalRow[], reviews: ReviewOutcome[], lessons: Lesson[]) => {
   const stats = signalStats(rows);
   return {
      finished_loans: stats.done,
      overall_on_time_pct: stats.overall,
      outcomes: {
         on_time: rows.filter((r) => r.outcome === 'on_time').length,
         paid_just_after_due: rows.filter((r) => r.outcome === 'just_after').length,
         late: rows.filter((r) => r.outcome === 'late').length,
         unpaid: rows.filter((r) => r.outcome === 'unpaid').length
      },
      signals: stats.groups.map((g) => ({
         signal: g.name,
         groups: g.stats.map((s) => ({
            group: s.label,
            finished: s.finished,
            on_time_pct: s.onTimePct,
            missed: s.missed,
            unpaid: s.unpaid,
            fast_repays: s.fast
         }))
      })),
      prescreen_and_doc_prediction: aiCalibration(rows),
      borrower_review_prediction: reviewCalibration(reviews),
      lessons_now: lessons
         .filter((l) => l.status !== 'retired')
         .map((l) => ({ id: l.id, status: l.status, area: l.area, lesson: l.lesson }))
   };
};

export const LEARN_SYSTEM = `You improve the AI that reviews borrowers for Moodeng Credit (small 30-day loans of $10 to $80 to Filipino workers). Each week you get numbers about finished loans: how often each group of borrowers repaid on time, and how well our AI's predictions matched what happened.

Write LESSONS the borrower-review AI should apply when it judges the next borrower. A lesson is one plain sentence, at most 200 characters, that would change a judgment, with the numbers in it. Example: "Borrowers whose first loan came within 3 days of signup repaid on time 61% vs 85% overall (n=18): lower repay_chance by about 10 points."

Rules:
- Only from a group with at least ${MIN_LOANS} finished loans. Say n.
- Only when the gap is real: at least 15 points from the overall on-time rate, or a clear miss in the AI's own predictions (for example it said 85% and 60% happened).
- Few finished loans were missed so far: be modest, prefer "lower a little" over "reject".
- Never repeat or reword a lesson in lessons_now. If the numbers now contradict a lesson in lessons_now, list its id in retire with why.
- At most ${MAX_NEW} lessons. If nothing is clear, return none. That is a fine answer.
- area: "repay" (repay chance), "tier" (income tier), "prescreen" (first check) or "lending" (anything else).

Reply with JSON only: {"lessons":[{"area":"repay","lesson":"","n":0,"why":""}],"retire":[{"id":"","why":""}],"note":""}`;

/** Model JSON → safe proposals (enough loans, short, new). Pure. */
export const toProposals = (
   raw: unknown,
   existing: Lesson[]
): { lessons: Proposal[]; retire: Array<{ id: string; why: string }>; note: string } => {
   const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
   const known = new Set(existing.map((l) => l.lesson.trim().toLowerCase()));
   const areas = ['repay', 'tier', 'prescreen', 'lending'];
   const lessons: Proposal[] = [];
   for (const item of Array.isArray(r.lessons) ? r.lessons : []) {
      const x = (item ?? {}) as Record<string, unknown>;
      const lesson = typeof x.lesson === 'string' ? x.lesson.trim() : '';
      const n = Number(x.n);
      if (lesson.length < 5 || lesson.length > 400 || !(n >= MIN_LOANS) || known.has(lesson.toLowerCase())) continue;
      known.add(lesson.toLowerCase());
      lessons.push({
         area: typeof x.area === 'string' && areas.includes(x.area) ? x.area : 'lending',
         lesson,
         n: Math.round(n),
         why: typeof x.why === 'string' ? x.why.trim().slice(0, 300) : ''
      });
      if (lessons.length >= MAX_NEW) break;
   }
   const ids = new Set(existing.filter((l) => l.status === 'live').map((l) => l.id));
   const retire = (Array.isArray(r.retire) ? r.retire : [])
      .map((item) => (item ?? {}) as Record<string, unknown>)
      .filter((x) => typeof x.id === 'string' && ids.has(x.id))
      .map((x) => ({ id: x.id as string, why: typeof x.why === 'string' ? x.why.trim().slice(0, 300) : '' }));
   return { lessons, retire, note: typeof r.note === 'string' ? r.note.trim().slice(0, 400) : '' };
};

/** The team chat message. Pure. */
export const learnMessage = (
   input: ReturnType<typeof learnInput>,
   proposals: Proposal[],
   retire: Array<{ id: string; why: string }>,
   existing: Lesson[],
   note: string
): string => {
   const lines = [`🧠 AI brain: this week's learning`, `Finished loans: ${input.finished_loans} (${input.overall_on_time_pct}% on time).`];
   const cal = input.prescreen_and_doc_prediction;
   if (cal) lines.push(`Pre-screen / income-doc AI said ${cal.predicted}% on average; ${cal.actual}% happened (${cal.loans} loans).`);
   const rv = input.borrower_review_prediction;
   if (rv.loans) {
      lines.push(`Borrower-review AI: ${rv.byBand.map((b) => `said ${b.predicted}% → ${b.onTimePct}% (${b.loans})`).join(' · ')}`);
   } else {
      lines.push('Borrower-review AI: no finished loan yet that it read before funding.');
   }
   lines.push('');
   if (proposals.length) {
      lines.push(`New lessons to approve (${proposals.length}):`);
      proposals.forEach((p, i) => lines.push(`${i + 1}. ${p.lesson} (n=${p.n})`));
   } else {
      lines.push('No new lessons this week: nothing clear enough yet.');
   }
   if (retire.length) {
      lines.push('', 'The numbers no longer back these live lessons:');
      for (const x of retire) {
         const l = existing.find((e) => e.id === x.id);
         if (l) lines.push(`• ${l.lesson}${x.why ? ` (${x.why})` : ''}`);
      }
   }
   if (note) lines.push('', note);
   lines.push('', `Approve or retire: ${ADMIN_BRAIN_URL}`);
   return lines.join('\n');
};

const askGemini = async (svc: SupabaseClient, data: unknown): Promise<unknown> => {
   const { data: key } = await svc.rpc('gemini_api_key');
   if (typeof key !== 'string' || !key) throw new Error('no Gemini key');
   const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
         systemInstruction: { parts: [{ text: withToday(LEARN_SYSTEM) }] },
         contents: [{ role: 'user', parts: [{ text: `THIS WEEK'S NUMBERS (JSON):\n${JSON.stringify(data)}` }] }],
         generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
            maxOutputTokens: 2500,
            thinkingConfig: { thinkingLevel: 'medium' }
         }
      })
   });
   if (!res.ok) throw new Error(`Gemini ${res.status}`);
   const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
   logAiUsage('ai_brain_learn', GEMINI_MODEL, geminiTokens(json));
   const out = (json.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought)
      .map((p) => p.text ?? '')
      .join('');
   return JSON.parse(out || '{}');
};

/** The weekly run. dry: nothing saved or posted; returns what it would do. */
export const runBrainLearn = async (svc: SupabaseClient, opts: { dry?: boolean } = {}) => {
   const [{ data: rows, error: rowsError }, { data: reviews }, { data: lessons }] = await Promise.all([
      svc.rpc('loan_signal_rows'),
      svc.rpc('ai_review_outcomes'),
      svc.from('ai_brain_lessons').select('id, lesson, status, area').in('area', ['lending', 'tier', 'repay', 'prescreen'])
   ]);
   if (rowsError) throw new Error(rowsError.message);
   const existing = (lessons ?? []) as Lesson[];
   const input = learnInput((rows ?? []) as SignalRow[], (reviews ?? []) as ReviewOutcome[], existing);
   const { lessons: proposals, retire, note } = toProposals(await askGemini(svc, input), existing);
   const message = learnMessage(input, proposals, retire, existing, note);
   if (opts.dry) return { ok: true, dry: true, proposals, retire, message };

   if (proposals.length) {
      const { error } = await svc
         .from('ai_brain_lessons')
         .insert(
            proposals.map((p) => ({
               area: p.area,
               lesson: p.lesson,
               evidence: { n: p.n, why: p.why, week_of: new Date().toISOString().slice(0, 10) },
               status: 'proposed',
               source: 'weekly'
            }))
         );
      if (error) throw new Error(error.message);
   }
   const { data: chat } = await svc.from('telegram_bot_settings').select('value').eq('key', 'loans_due_chat_id').maybeSingle();
   if (chat?.value) await sendTelegramMessage(chat.value as string, message);
   return { ok: true, proposals: proposals.length, retire: retire.length, posted: Boolean(chat?.value) };
};
