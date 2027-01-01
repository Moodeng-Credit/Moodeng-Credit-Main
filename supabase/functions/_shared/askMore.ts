// Ask again until it is settled (George, 2026-12-24: "it upsets me that the AI doesn't notice this and doesn't … send more").
// What was wrong: the AI's questions died. On a paper it read the answers once and whatever was still open went to the team
// only (10 of 15 re-reads that month). On a loan request it wrote questions for a call that no longer happens (39 questions
// on 16 of 33 requests, not one call after). And what our own code found not adding up was never asked at all.
//
//   rounds            after they answer, what is still open is asked again: up to `ask_rounds` rounds for one paper.
//   request questions when a loan request goes out, the open points about THEIR papers, pay and debts are asked in the app.
//
// They land on a paper they sent (income_documents.questions), so every screen, the Messenger bot and the re-read with their
// answers work as they are. Nothing here messages anyone, holds a loan or decides. A person still decides after the last round.
// Switches (telegram_bot_settings): ask_rounds = 1 to 4 (no row = 3; 1 = as before) · request_questions = on | off (no row = on).
// Pure, except askOnRequest at the end.
import type { Doubts } from './notAddingUp.ts';
import { splitAsks, wantedLine, withWanted } from './paperAskWords.ts';

export const ASK_ROUNDS_SWITCH = 'ask_rounds';
export const REQUEST_QUESTIONS_SWITCH = 'request_questions';
export const ASK_ROUNDS = 3;
export const askRounds = (value: string | null | undefined): number => {
   const v = String(value ?? '').trim().toLowerCase();
   if (v === 'off') return 1;
   const n = Number(v);
   return Number.isInteger(n) && n >= 1 ? Math.min(4, n) : ASK_ROUNDS;
};
export const requestQuestionsOn = (value: string | null | undefined): boolean => String(value ?? '').trim().toLowerCase() !== 'off';

/**
 * One thing a question is about, when it is about several (or about one loan): its name as the paper prints it, the amount next to it, and
 * what we want to know. left = how much is still owed · what = what it is for. The page shows one small box for each; the question's words say
 * the same for everywhere else (Messenger, an older page). The answer comes back in words, like every other: "SSS Loan (₱905): ₱4,500 left".
 */
export type AskItem = { label: string; amount: number; want: 'left' | 'what' };
/** More than this is asked in words. */
export const ASK_ITEMS_MAX = 6;
/** Names of at most 36 letters: six answers have to fit in the 500 letters of one. Every one of them, or none: a list that leaves something out would look complete. Pure. */
export const askItems = (lines: ReadonlyArray<{ label: string; php: number }>, want: AskItem['want']): { items?: AskItem[] } =>
   lines.length >= 1 && lines.length <= ASK_ITEMS_MAX && lines.every((l) => l.label.trim() && l.php > 0)
      ? { items: lines.map((l) => ({ label: cut(l.label), amount: Math.round(l.php), want })) }
      : {};
const cut = (s: string) => (s.trim().length > 36 ? `${s.trim().slice(0, 35).trimEnd()}…` : s.trim());

/** Same shape as incomeDocs.ts BorrowerQuestion; not imported, so this file stays light. */
export type AskQuestion = { id: string; team: string; en: string; local: string | null; kind: 'text' | 'file' | 'photo'; items?: AskItem[] };
type Asked = { id: string; en?: string | null; team?: string | null };

/** The round these questions are in: 1, or the highest rN_ among their ids. Pure. */
export const roundOf = (questions: readonly Asked[]): number =>
   Math.max(1, ...questions.map((q) => Number(/^r(\d+)_/.exec(q.id)?.[1] ?? 1)));

const COMMON = new Set('a an and are can could did do does for from have how in is it me my of on or please send show that the this to us was we what when where which who why will with you your kindly also'.split(' '));
const words = (s: string) => new Set(s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter((w) => w.length > 1 && !COMMON.has(w)));
/** Mostly the same words: the same question put another way. Pure. */
export const sameAsk = (a: string, b: string): boolean => {
   const [x, y] = [words(a), words(b)];
   if (!x.size || !y.size) return false;
   const both = [...x].filter((w) => y.has(w)).length;
   return both / Math.min(x.size, y.size) >= 0.7;
};

/** Never put to a borrower: what only the team can check, and words that accuse or alarm. */
const NEVER =
   /\b(passwords?|passcode|m?pin|otp|gambl\w*|casino|bets?|betting|games?|fraud\w*|fake\w*|tamper\w*|edited|suspicio\w*|reject\w*|scor(?:e|ed|ing)|vpn|wi-?fi|ip address|household|another account|multiple accounts?|faces?|identity|government[- ]issued|valid id|live on camera)\b/i;
export const mayAsk = (q: Pick<AskQuestion, 'en' | 'local' | 'team'>): boolean => ![q.en, q.local ?? '', q.team].some((t) => NEVER.test(t));

/** What is new among `next`: allowed, not asked before in other words, and not twice. Pure. */
export const freshQuestions = <Q extends AskQuestion>(next: readonly Q[], before: readonly Asked[]): Q[] => {
   const asked = before.flatMap((q) => [q.en, q.team]).filter((t): t is string => Boolean(t));
   const out: Q[] = [];
   for (const q of next) {
      if (!q.en || !mayAsk(q) || before.some((b) => b.id === q.id)) continue;
      if ([...asked, ...out.map((o) => o.en)].some((t) => sameAsk(q.en, t) || sameAsk(q.team, t))) continue;
      out.push(q);
   }
   return out;
};

/**
 * The next round on one paper: what the AI still asks after reading their answers. Null = nothing new, or the rounds are
 * used up. The new questions reopen the paper, and the answers are read again like the first ones. Pure.
 */
export const nextRound = <Q extends AskQuestion>(asked: readonly Q[], still: readonly Q[], max: number): { questions: Q[]; added: Q[]; round: number; answers_reviewed_at: null } | null => {
   const round = roundOf(asked) + 1;
   if (round > max) return null;
   // New ids first: the AI numbers its questions from q1 on every read, so an id says nothing about what was asked.
   // One about help with paying keeps its name behind the round (aboutHelp), or its answer would not be known as one.
   const added = freshQuestions(still.map((q, i) => ({ ...q, id: aboutHelp(q) ? `r${round}_${q.id}` : `r${round}_q${i + 1}` })), asked).slice(0, 2);
   return added.length ? { questions: [...asked, ...added], added, round, answers_reviewed_at: null } : null;
};

/**
 * A question about other money: side income, a partner or family who helps (notAddingUp.ts otherMoney). What they say there
 * is for the team only. The AI that reads a paper again can approve it, so it never gets these answers. Pure.
 */
export const aboutHelp = (q: { id: string }): boolean => /^(r\d+_)?d_help_/.test(q.id);
const FOLLOWS = new Set(['help_partner', 'help_agree', 'help_side']);
/** What to ask next once they answered one of those on this paper: "do they know about this loan?" only after "she earns …". Pure. */
export const followUps = (doubts: Doubts | null, asked: readonly Asked[]): Doubts['lines'] =>
   asked.some(aboutHelp) ? (doubts?.lines ?? []).filter((l) => FOLLOWS.has(l.key) && l.borrower) : [];

/** Their answers our own papers speak against (notAddingUp.ts `debts_answer`). Pure. */
export const againstPapers = (doubts: Doubts | null): Doubts['lines'] => (doubts?.lines ?? []).filter((l) => l.key === 'debts_answer');

// ── at the loan request ────────────────────────────────────────────────────────────────────────────────────
/** What the risk check's AI wrote for the borrower (riskVerdict.ts ask_borrower), as clean questions. Pure. */
export const toAskBorrower = (raw: unknown): AskQuestion[] =>
   (Array.isArray(raw) ? raw : [])
      .flatMap((x): AskQuestion[] => {
         const q = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
         const text = (v: unknown) => (typeof v === 'string' && v.trim() && v.trim().length <= 220 ? v.trim() : null);
         const en = text(q.en);
         return en ? [{ id: '', team: en, en, local: text(q.local), kind: q.kind === 'file' ? 'file' : 'text' }] : [];
      })
      .filter(mayAsk)
      .slice(0, 2);

/** At most this many at one request: they have a form behind them already. */
export const REQUEST_MAX = 3;
/** What our code found first (its words are fixed), then the AI's. Ids say where each came from. Pure. */
export const requestQuestions = (doubts: Doubts | null, ai: readonly AskQuestion[], before: readonly Asked[]): AskQuestion[] => {
   const ours = (doubts?.lines ?? []).flatMap((l): AskQuestion[] =>
      l.borrower ? [{ id: `d_${l.key}`, team: `${l.text} ${l.ask}`.slice(0, 300), ...l.borrower, kind: l.borrower.kind ?? 'text' }] : []
   );
   const first = freshQuestions(ours, before);
   const rest = freshQuestions(ai.map((q, i) => ({ ...q, id: `l_q${i + 1}` })), [...before, ...first]);
   return [...first, ...rest].slice(0, REQUEST_MAX);
};

/** A send we can still ask about: read, undecided or approved by itself, and recent enough to count for a loan. The app shows
 *  what was asked for two weeks after asking (questions_asked_at). Pure. */
export const OPEN_DAYS = 90;
export type OpenDoc = { id: string; created_at: string; status: string | null; verdict: string | null; decision: string | null; decided_by: string | null; questions: unknown; answers: unknown; checks?: unknown };
export const openForQuestions = (d: OpenDoc, now: number): boolean =>
   d.status === 'done' &&
   d.verdict !== 'resend' &&
   (d.decision == null || (d.decision === 'approved' && String(d.decided_by ?? '').startsWith('auto'))) &&
   now - Date.parse(d.created_at) < OPEN_DAYS * 86_400_000;

/** The app only shows the questions of the newest send for each paper of the form, and the newest from anywhere else
 *  (app_private.my_income_doc_questions): asked on an older one, nobody would see it. `docs` newest first. Pure. */
export type PaperSend = { doc_id: string; paper: string | null };
export const shownDocs = <D extends { id: string }>(docs: readonly D[], sends: readonly PaperSend[]): D[] => {
   const paperOf = new Map(sends.map((s) => [s.doc_id, s.paper ?? '']));
   const seen = new Set<string>();
   return docs.filter((d) => {
      const paper = paperOf.get(d.id) ?? '';
      if (seen.has(paper)) return false;
      seen.add(paper);
      return true;
   });
};

/** `wanted` = papers the AI would like: for the team, never asked (paperAskWords.ts). */
export type RequestAsk = { asked: AskQuestion[]; wanted?: AskQuestion[]; why: 'asked' | 'off' | 'nothing' | 'no_open_paper' | 'failed' };
/** The lines under the risk check: what was asked, or what the team has to ask because the app could not. Pure. */
export const requestAskLines = (r: RequestAsk): string[] => {
   const wanted = wantedLine(r.wanted ?? []);
   if (!r.asked.length) return wanted ? [wanted] : [];
   const head = r.why === 'asked' ? '💬 Asked them in the app (their answers come here):' : '💬 Not asked: no open paper of theirs to ask it on. Please ask them:';
   return [head, ...r.asked.map((q) => `• ${q.en}`), ...(wanted ? [wanted] : [])];
};

// deno-lint-ignore no-explicit-any
type Svc = any;
/**
 * Puts the request's questions on their newest open paper. dry = only say what would be asked. Never throws: a request must
 * always go out.
 */
export const askOnRequest = async (
   svc: Svc,
   input: { userId: string; doubts: Doubts | null; ai: readonly AskQuestion[]; dry?: boolean; now?: number }
): Promise<RequestAsk> => {
   try {
      const [{ data: sw, error: swError }, { data: rows, error }] = await Promise.all([
         svc.from('telegram_bot_settings').select('value').eq('key', REQUEST_QUESTIONS_SWITCH).maybeSingle(),
         svc
            .from('income_documents')
            .select('id, created_at, status, verdict, decision, decided_by, questions, answers, checks')
            .eq('user_id', input.userId)
            .order('created_at', { ascending: false })
            .limit(12)
      ]);
      if (swError || error) throw new Error((swError ?? error).message);
      if (!requestQuestionsOn(sw?.value)) return { asked: [], why: 'off' };
      const docs = (rows ?? []) as OpenDoc[];
      const { data: sends, error: sendsError } = docs.length
         ? await svc.from('paper_sends').select('doc_id, paper, created_at').in('doc_id', docs.map((d) => d.id)).order('created_at', { ascending: true })
         : { data: [], error: null };
      if (sendsError) throw new Error(sendsError.message);
      const before = docs.flatMap((d) => (Array.isArray(d.questions) ? (d.questions as AskQuestion[]) : []));
      const { ask: ai, team } = splitAsks(input.ai);
      const more = team.length ? { wanted: team } : {};
      const asked = requestQuestions(input.doubts, ai, before);
      if (!asked.length) return { asked, ...more, why: 'nothing' };
      const doc = shownDocs(docs, (sends ?? []) as PaperSend[]).find((d) => openForQuestions(d, input.now ?? Date.now()));
      if (!doc) return { asked, ...more, why: 'no_open_paper' };
      if (input.dry) return { asked, ...more, why: 'asked' };
      const own = Array.isArray(doc.questions) ? (doc.questions as AskQuestion[]) : [];
      const save = svc.from('income_documents').update({ questions: [...own, ...asked], answers_reviewed_at: null, ...(team.length ? { checks: withWanted(doc.checks as never, team) } : {}) }).eq('id', doc.id);
      // Decided meanwhile = closed: the team has it.
      const { data: saved, error: saveError } = await (doc.decision == null ? save.is('decision', null) : save.eq('decision', 'approved')).select('id').maybeSingle();
      if (saveError) throw new Error(saveError.message);
      return { asked, ...more, why: saved ? 'asked' : 'no_open_paper' };
   } catch (err) {
      console.error('request questions failed', err instanceof Error ? err.message : err);
      return { asked: [], why: 'failed' };
   }
};
