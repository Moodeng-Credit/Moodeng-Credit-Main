// The AI calls of the goals → evidence → answer check (goalCheck.ts says what it is and holds everything without an AI).
//
//   witness     Gemini, twice at the same time: the clips (it only knows the questions) and the papers with the photos
//               (it knows nothing). The papers also get their usual second read by the main AI (copyGeminiGraded):
//               a request of its own with other instructions; here its numbers are compared with the first.
//   challenger  the main AI (mainAi.ts), text only. No answer: Gemini is asked once from the same text.
//   judge       Gemini with the usual grading rules. It gets a clip or the papers again only when something about them is
//               in doubt. Job photos and the certificate always, because judging them needs the job they typed.
//               Asked three times at once, like the usual grade: one judge alone gave the same person 79, 86 and 96.
//
// Gives back what gradeWithGemini gives back, so everything after the grade is the same code. "Made by AI" can turn
// someone down by itself, so the witness and every judge must say it. The health answer is the worse of two reads.
// Any step failing, or running out of time, throws: the caller then grades the usual way (preScreening.ts).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { chatTokens, geminiTokens, logAiUsage } from './aiUsage.ts';
import { withToday } from './aiToday.ts';
import { geminiFetch } from './geminiModel.ts';
import {
   fitIncomeFiles,
   GEMINI_MODEL,
   type GeminiAnswer,
   type GeminiFile,
   type GeminiQuestion,
   type GeminiResult,
   gradeSystem,
   MAX_INLINE_BYTES,
   parseGeminiJson,
   toClipCheck,
   toIncomeRead
} from './geminiPreScreen.ts';
import {
   agreedGoals,
   agreedRulings,
   bigMoneyFlag,
   challengerPrompt,
   checkFlags,
   clipWitnessPrompt,
   GOAL_CHECK_KEY,
   type GoalCheck,
   goalCheckOnValue,
   goalResults,
   OPEN,
   notProof,
   PASSES_THROUGH,
   GOALS,
   judgePrompt,
   paperAfterLook,
   paperDifferences,
   paperWitnessPrompt,
   type Problem,
   provenProblems,
   ruled,
   type Sources
} from './goalCheck.ts';
import type { IncomeProofRead } from './incomeDocs.ts';
import { aiName, chatFetch, geminiOnly } from './mainAi.ts';
import { moneyReasonLine } from './moneyReason.ts';
import { paperAnswersForAi } from './paperAnswers.ts';
import { type PhotoCheck, toMedical, toPhotoCheck, worstMedical } from './prescreenV2.ts';

/** All steps together. The usual grade may take 75 s and a retry waits 140 s for both (videoRetry.ts): both ways must fit. */
export const TOTAL_MS = 60_000;
const WITNESS_MS = 35_000;
const CHALLENGER_MS = 15_000;
const JUDGE_MS = 35_000;
const JUDGES = 3;
/** No answer yet: the same question is asked once more and the first answer wins. A normal answer takes 5 to 9 s (2026-12-22). */
export const slowAfter = { witness: 15_000, judge: 12_000 };
/** How much longer than the witness the second read of the papers may take. */
const SECOND_READ_MS = 8_000;
/** The name DeepSeek is asked for; with Gemini as main AI, mainAi.ts sends Gemini's own. */
const CHALLENGER_MODEL = 'deepseek-v4-pro';

/** Never throws: missing or unreadable = off. */
export async function loadGoalCheck(svc: SupabaseClient): Promise<boolean> {
   try {
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', GOAL_CHECK_KEY).maybeSingle();
      return goalCheckOnValue((data as { value?: unknown } | null)?.value);
   } catch {
      return false;
   }
}

type Json = Record<string, unknown>;
type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
type Input = Parameters<typeof import('./geminiPreScreen.ts').gradeWithGemini>[1];

const base64 = (bytes: Uint8Array) => {
   let s = '';
   for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
   return btoa(s);
};
const media = (f: { mime: string; bytes: Uint8Array }, fallback: string): Part => ({ inlineData: { mimeType: f.mime || fallback, data: base64(f.bytes) } });
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x): x is Json => !!x && typeof x === 'object') : []);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** What is left of the time, at most `cap`. */
const timer = (until: number) => (cap: number) => {
   const left = until - Date.now();
   if (left < 4_000) throw new Error('goal check: out of time');
   return AbortSignal.timeout(Math.min(cap, left));
};

const askGemini = (key: string, feature: string, system: string, parts: Part[], signal: () => AbortSignal, again = true): Promise<Json> =>
   sendGemini(key, feature, geminiBody(system, parts), signal, again);

/** Written out once: the judges all get the same words and files. */
const geminiBody = (system: string, parts: Part[]): string =>
   JSON.stringify({
      systemInstruction: { parts: [{ text: withToday(system) }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 6000, thinkingConfig: { thinkingLevel: 'low' } }
   });

/**
 * Slow is per call, not for everyone. Only for a call that says nothing for `ms`: one that fails before that fails as
 * always. The one left over is stopped. Google's paid fast lane was tried 2026-12-22: our keys get the normal one.
 */
export const askTwiceIfSlow = <T>(run: (stop: AbortSignal) => Promise<T>, ms: number): Promise<T> =>
   new Promise((resolve, reject) => {
      const calls: AbortController[] = [];
      let open = 0;
      let done = false;
      const end = (act: () => void) => {
         if (done) return;
         done = true;
         clearTimeout(wait);
         act();
         calls.forEach((c) => c.abort());
      };
      const start = () => {
         const ctrl = new AbortController();
         calls.push(ctrl);
         open += 1;
         run(ctrl.signal).then(
            (v) => end(() => resolve(v)),
            (err) => {
               open -= 1;
               if (!open) end(() => reject(err));
            }
         );
      };
      const wait = setTimeout(start, ms);
      start();
   });

async function sendGemini(key: string, feature: string, body: string, signal: () => AbortSignal, again = true): Promise<Json> {
   const res = await geminiFetch(key, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: signal(),
      body
   });
   if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
   const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
   logAiUsage(feature, GEMINI_MODEL, geminiTokens(json));
   const reply = (json.candidates?.[0]?.content?.parts ?? []).map((p) => (p.thought ? '' : (p.text ?? ''))).join('');
   try {
      return parseGeminiJson(reply) as Json;
   } catch (err) {
      if (!again) throw err;
      return await sendGemini(key, feature, body, signal, false);
   }
}

/** Our question or key is refused, or the quota is used up: the same AI says the same again. */
const REFUSED = [400, 401, 402, 403, 404, 429];

/**
 * Step 3a, words only, through the one door for chat questions (mainAi.ts): Gemini or DeepSeek, whichever is the main AI.
 * No good answer = Gemini is asked once from the same words, unless it was Gemini itself that refused. `by` = who
 * gave the answer that is used.
 */
async function challenge(key: string, chatKey: string | undefined, system: string, input: unknown, signal: () => AbortSignal): Promise<{ doubts: Json; by: GoalCheck['challenger'] }> {
   const user = JSON.stringify(input);
   let by: GoalCheck['challenger'] = (await geminiOnly()) ? 'gemini' : 'deepseek';
   let refused = false;
   try {
      const res = await chatFetch({
         method: 'POST',
         headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chatKey ?? ''}` },
         signal: signal(),
         body: JSON.stringify({
            model: CHALLENGER_MODEL,
            thinking: { type: 'disabled' },
            max_tokens: 2000,
            temperature: 0.2,
            response_format: { type: 'json_object' },
            messages: [
               { role: 'system', content: withToday(system) },
               { role: 'user', content: user }
            ]
         })
      });
      by = aiName(res) === 'Gemini' ? 'gemini' : 'deepseek';
      if (!res.ok) {
         refused = REFUSED.includes(res.status);
         throw new Error(`${by} ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
      }
      const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      logAiUsage('goal_challenger', CHALLENGER_MODEL, chatTokens(json));
      const doubts = parseGeminiJson(json.choices?.[0]?.message?.content ?? '') as Json;
      if (!Array.isArray(doubts?.problems)) throw new Error(`${by}: no answer`);
      return { doubts, by };
   } catch (err) {
      if (by === 'gemini' && refused) throw err;
      console.warn('goal check: no answer on what does not fit, asking Gemini once', err instanceof Error ? err.message : err);
   }
   const doubts = await askGemini(key, 'goal_challenger', system, [{ text: user }], signal, false);
   if (!Array.isArray(doubts?.problems)) throw new Error('goal check: nobody looked for what does not fit');
   return { doubts, by: 'gemini' };
}

/** A paper read as plain lines, so words can be found in it. */
const readLines = (read: Json | IncomeProofRead, lines: string[] = []): string =>
   [
      ...Object.entries(read).flatMap(([k, v]) => {
         if (v == null || v === '' || k === 'ai_made' || k === 'readable') return [];
         return [`${k.replace(/_/g, ' ')}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`];
      }),
      ...lines
   ].join('\n');

const within = <T>(work: Promise<T | null> | null | undefined, ms: number): Promise<T | null> => {
   if (!work) return Promise.resolve(null);
   let t: ReturnType<typeof setTimeout> | undefined;
   return Promise.race([work.catch(() => null), new Promise<null>((r) => (t = setTimeout(() => r(null), ms)))]).finally(() => clearTimeout(t));
};

export type GoalInput = Input & {
   /** Passed on to the main AI's door (mainAi.ts), like every chat question; not used when Gemini is the main AI. */
   chatKey?: string;
   /** The usual second read of the same papers by the main AI, already on its way. */
   secondPaperRead?: Promise<IncomeProofRead | null> | null;
};

export async function gradeByGoals(key: string, input: GoalInput): Promise<GeminiResult & { check: GoalCheck }> {
   const started = Date.now();
   const signal = timer(started + TOTAL_MS);
   const system = gradeSystem(input.incomeDefinitions === true);
   const witness = (feature: string, prompt: string, parts: Part[]) => {
      const body = geminiBody(prompt, parts);
      return askTwiceIfSlow((stop) => sendGemini(key, feature, body, () => AbortSignal.any([signal(WITNESS_MS), stop])), slowAfter.witness);
   };
   const answerOf = (q: GeminiQuestion): GeminiAnswer | undefined => input.answers.find((a) => a.q === q.id);
   const size = (f?: { bytes: Uint8Array } | null) => f?.bytes.length ?? 0;

   const clips = input.questions.flatMap((q) => {
      const a = answerOf(q);
      const file = a?.video ?? a?.audio;
      return a && file && !a.text?.trim() ? [{ q, file, sound: !a.video }] : [];
   });
   const photos = input.questions.flatMap((q) => {
      const a = answerOf(q);
      const file = a?.photo ?? a?.doc;
      return file ? [{ q, file }] : [];
   });
   const photoBytes = photos.reduce((n, p) => n + size(p.file), 0);
   if (clips.reduce((n, c) => n + size(c.file), 0) > MAX_INLINE_BYTES || photoBytes > MAX_INLINE_BYTES) throw new Error('goal check: files too big to send');
   // The clips go in their own request, so more papers fit than in the usual one.
   const papers: GeminiFile[] = input.incomeFiles.slice(0, fitIncomeFiles(input.incomeFiles.map(size), MAX_INLINE_BYTES - photoBytes));
   if (input.incomeFiles.length && !papers.length) throw new Error('goal check: files too big to send');
   const clipParts = (c: (typeof clips)[number]): Part[] => [
      { text: `${c.sound ? 'Sound only' : 'Clip'}, question "${c.q.id}": ${c.q.text}` },
      media(c.file, c.sound ? 'audio/wav' : 'video/mp4')
   ];
   const paperParts = papers.flatMap((f, i): Part[] => [{ text: `paper ${i + 1} of ${papers.length}:` }, media(f, 'image/jpeg')]);
   const photoParts = photos.flatMap((p): Part[] => [{ text: `photo, question "${p.q.id}":` }, media(p.file, 'image/jpeg')]);

   // ── the evidence, each source on its own ───────────────────────────────────────────────────────
   const [clipSaid, paperSaid] = await Promise.all([
      clips.length ? witness('goal_witness_clips', clipWitnessPrompt(system), clips.flatMap(clipParts)) : null,
      papers.length || photos.length ? witness('goal_witness_papers', paperWitnessPrompt(system), [...paperParts, ...photoParts]) : null
   ]);
   const clipSeen = new Map(list(clipSaid?.clips).map((c) => [String(c.q), c]));
   if (clips.length && !clips.some((c) => clipSeen.has(c.q.id))) throw new Error('goal check: the witness wrote nothing down');
   const paper = papers.length ? toIncomeRead(paperSaid?.read) : null;
   if (papers.length && !paper) throw new Error('goal check: the papers were not read');
   const paperLines = (Array.isArray(paperSaid?.lines) ? paperSaid.lines : []).flatMap((l) => (text(l) ? [text(l)!.slice(0, 160)] : [])).slice(0, 25);
   const photoSaid = new Map(list(paperSaid?.photos).map((p) => [String(p.q), p]));
   const secondPaper = papers.length ? await within(input.secondPaperRead, SECOND_READ_MS) : null;

   const transcripts: GeminiResult['transcripts'] = {};
   const seen: GeminiResult['seen'] = {};
   const sources: Sources = {};
   for (const q of input.questions) {
      const a = answerOf(q);
      const clip = clips.find((c) => c.q.id === q.id);
      const w = clipSeen.get(q.id);
      transcripts[q.id] = clip ? text(w?.transcript) : a?.photo || a?.doc ? null : text(a?.text);
      seen[q.id] = clip && !clip.sound ? toClipCheck(w?.seen) : null;
      if (transcripts[q.id]) sources[`${clip ? 'video' : 'typed'}:${q.id}`] = transcripts[q.id]!;
      const s = seen[q.id];
      if (s)
         sources[`camera:${q.id}`] = [s.note, s.person_visible === false ? 'no face on camera' : '', s.one_person === false ? 'someone else is there' : '', s.reading ? 'reading from a script' : '']
            .filter(Boolean)
            .join('. ');
      const shows = text(photoSaid.get(q.id)?.shows);
      if (shows) sources[`photo:${q.id}`] = shows;
   }
   if (paper?.readable) sources.paper = readLines(paper, paperLines);
   else if (input.lockedPdfRead) sources.paper = readLines(input.lockedPdfRead);
   sources.account = readLines({ name: input.name, other_names: (input.otherNames ?? []).join(', '), ...(input.aboutYou ?? {}) });
   if (input.paperAnswers?.length) sources['typed:about_their_papers'] = input.paperAnswers.join('\n');

   // ── what does not fit ──────────────────────────────────────────────────────────────────────────
   const hasMedical = input.questions.some((q) => q.kind === 'medical');
   const toChallenge = {
      goals: GOALS,
      asked: Object.fromEntries(input.questions.map((q) => [q.id, q.text])),
      sources,
      ...(hasMedical ? { medical_choice: input.questions.flatMap((q) => (q.kind === 'medical' ? [answerOf(q)?.extra ?? {}] : [])) } : {})
   };
   const { doubts, by: challenger } = await challenge(key, input.chatKey, challengerPrompt(hasMedical), toChallenge, () => signal(CHALLENGER_MS));
   const { kept, dropped } = provenProblems(doubts.problems, sources);
   const problems: Problem[] = [...paperDifferences(paper, secondPaper).slice(0, 3), ...kept];

   // ── a second look at that, then the answer ─────────────────────────────────────────────────────
   const places = new Set(problems.flatMap((p) => [p.one.where, p.other.where]));
   const clipsAgain = clips.filter((c) => places.has(`video:${c.q.id}`) || places.has(`camera:${c.q.id}`));
   // Also a paper that would not read, and one that looks made by an AI: never settled by one look.
   const papersAgain = papers.length > 0 && ([...places].some((p) => p.startsWith('paper')) || !paper?.readable || paper.ai_made === true);
   let room = MAX_INLINE_BYTES - photoBytes - (papersAgain ? papers.reduce((n, f) => n + size(f), 0) : 0);
   const clipsSent = clipsAgain.filter((c) => size(c.file) <= room && ((room -= size(c.file)), true));
   const again = new Set(clipsSent.map((c) => c.q.id));
   const toJudge = geminiBody(judgePrompt(system), [
      {
         text: JSON.stringify({
            name: input.name,
            ...(input.otherNames?.length ? { other_names: input.otherNames } : {}),
            ...(input.aboutYou ? { about_you: input.aboutYou } : {}),
            questions: input.questions.map((q) => {
               const a = answerOf(q);
               const clip = clips.find((c) => c.q.id === q.id);
               return {
                  q: q.id,
                  ...(q.kind && q.kind !== 'text' && q.kind !== 'video' ? { kind: q.kind } : {}),
                  question: q.text,
                  ...(q.alt ? { alt: q.alt } : {}),
                  good_answer: q.good ?? '',
                  typed: !clip && !a?.photo && !a?.doc && (Boolean(a?.text?.trim()) || q.kind === 'text'),
                  answer: transcripts[q.id] ?? (a?.photo ? 'photo below' : a?.doc ? 'file below' : null),
                  ...(clip?.sound ? { sound_only: true } : {}),
                  ...(seen[q.id] ? { seen: seen[q.id] } : {}),
                  ...(again.has(q.id) ? { clip: 'attached below, listen again' } : {}),
                  ...(a?.extra ?? {})
               };
            }),
            income_files: papers.length,
            ...(paper ? { papers: { ...paper, lines: paperLines, ...(papersAgain ? { files: 'attached below, read them again' } : {}) } } : {}),
            ...(input.lockedPdfRead ? { locked_pdf_read: input.lockedPdfRead } : {}),
            ...paperAnswersForAi(input.paperAnswers ?? []),
            ...(input.examples.length ? { team_examples: input.examples } : {}),
            goals: GOALS,
            to_check: problems
         })
      },
      ...clipsSent.flatMap(clipParts),
      ...photoParts,
      ...(papersAgain ? paperParts : [])
   ]);
   const asked = await Promise.allSettled(Array.from({ length: JUDGES }, () => askTwiceIfSlow((stop) => sendGemini(key, 'goal_judge', toJudge, () => AbortSignal.any([signal(JUDGE_MS), stop])), slowAfter.judge)));
   const judges = asked.flatMap((r) => (r.status === 'fulfilled' && list(r.value.answers).length ? [r.value] : []));
   // One judge alone is what made the score jump: at least two, or the usual way.
   if (judges.length < 2) {
      const why = asked.find((r): r is PromiseRejectedResult => r.status === 'rejected')?.reason;
      throw why ?? new Error('goal check: the judges gave no score');
   }
   const answersOf = judges.map((j) => list(j.answers));

   const heardFirst: Record<string, string> = {};
   for (const c of clipsSent) {
      const now = answersOf.map((answers) => text(answers.find((x) => x.q === c.q.id)?.transcript)).find((t) => t);
      const before = transcripts[c.q.id];
      if (!now || now === before) continue;
      if (before) heardFirst[c.q.id] = before;
      transcripts[c.q.id] = now;
   }
   const photoSeen: GeminiResult['photoSeen'] = {};
   for (const p of photos) {
      const checks = answersOf.map((answers) => toPhotoCheck(answers.find((x) => x.q === p.q.id)?.seen)).filter((c): c is PhotoCheck => !!c);
      photoSeen[p.q.id] = checks.length ? { ...checks[0], ai_made: checks.every((c) => c.ai_made === true) && photoSaid.get(p.q.id)?.ai_made === true } : null;
   }
   const incomeOf = (j: Json) => (j.income ?? null) as Json | null;
   const reread = papersAgain ? judges.map((j) => toIncomeRead(incomeOf(j)?.read)) : [];
   const income = paper ? { ...paperAfterLook(paper, reread), ai_made: paper.ai_made === true && reread.length > 0 && reread.every((r) => r?.ai_made === true) } : null;
   const found = ruled(problems, agreedRulings(judges.map((j) => j.rulings)));
   // The PDF opened with their password counts too: no AI here sees that file, only its numbers.
   const moneyReads = [paper, secondPaper, income, (input.lockedPdfRead ?? null) as Partial<IncomeProofRead> | null];
   const bigMoney = bigMoneyFlag(moneyReads);
   const goals = goalResults(found, agreedGoals(judges.map((j) => j.goals)), doubts.missing);
   const reason = (secondPaper?.money ?? (input.lockedPdfRead as Partial<IncomeProofRead> | null | undefined)?.money) || null;
   const slip = [paper, input.lockedPdfRead].some((r) => r?.doc_type === 'payslip');
   return {
      transcripts,
      seen,
      photoSeen,
      medical: hasMedical ? worstMedical([...judges.map((j) => toMedical(j.medical)), toMedical(doubts.medical)]) : null,
      income,
      papersRead: papers.length,
      reads: judges.map((j, i) => {
         const flags = checkFlags(j.flags, found);
         const said = incomeOf(j);
         return {
            summary: j.summary,
            // Once, and first: only the first few flags are kept.
            flags:
               i !== 0
                  ? flags
                  : [
                       ...(bigMoney && !judges.some((x) => JSON.stringify(x.flags ?? []).includes('fit them')) ? [bigMoney] : []),
                       // The one question that settles where the money is from. Only for a lot of money: a busy small shop is not held for it.
                       ...(bigMoney && reason?.ask ? [`${OPEN}${reason.ask}`] : []),
                       ...flags
                    ],
            repay_chance: j.repay_chance,
            reasons: j.reasons,
            income: said ? { score: said.score, note: said.note } : null,
            answers: answersOf[i].map((x) => ({ q: x.q, score: x.score, note: x.note }))
         };
      }),
      check: {
         // A payslip still shows their own pay, whatever else goes through the account.
         ...(reason ? { money: { kind: reason.kind, line: moneyReasonLine(reason), ask: reason.ask } } : {}),
         goals: bigMoney && !slip ? notProof(goals, ['income', 'repay'], PASSES_THROUGH) : goals,
         problems: found,
         dropped,
         challenger,
         ...(papers.length ? { papers_read_twice: secondPaper?.readable === true } : {}),
         looked_again: [...clipsSent.map((c) => `video:${c.q.id}`), ...(papersAgain ? ['paper'] : [])],
         ...(Object.keys(heardFirst).length ? { heard_first: heardFirst } : {}),
         judges: judges.length,
         ms: Date.now() - started
      }
   };
}
