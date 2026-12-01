import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

// The borrower's side of the pace engine (spec 6f, migration 20261129150000_pace_engine.sql).
// public.my_pace() → { limit, quest }: `limit` is what they may ask for right now ("your limit"), `quest` is
// the one thing they can do to earn a little more (or null: no card). The server never sends anything else,
// and the app never shows anything about why. Every string here follows the spec's wording rule: only
// "earn more", never anything about being held back.
//
// my_pace() is a plain read (looking writes nothing). my_pace(true) is sent ONLY when the request form opens:
// it is the intent to ask and saves the borrower's state. Both are called with a plain rpc (POST), never a GET.

export type PaceQuestKind = 'chomp' | 'quiz';
export type PaceQuest = { id: string; kind: PaceQuestKind; available: boolean; opensAt: string | null };
export type PaceInfo = { limit: number | null; quest: PaceQuest | null };

/** public.my_pace()'s answer → PaceInfo. Anything unexpected → null (= today's behaviour, no cap, no card). */
export const parsePace = (res: unknown): PaceInfo | null => {
   if (!res || typeof res !== 'object') return null;
   const value = res as { limit?: unknown; quest?: unknown };
   const limit = value.limit == null ? Number.NaN : Number(value.limit);
   let quest: PaceQuest | null = null;
   if (value.quest && typeof value.quest === 'object') {
      const q = value.quest as { id?: unknown; kind?: unknown; available?: unknown; opens_at?: unknown };
      if (typeof q.id === 'string' && (q.kind === 'chomp' || q.kind === 'quiz')) {
         quest = {
            id: q.id,
            kind: q.kind,
            available: q.available === true,
            opensAt: typeof q.opens_at === 'string' && q.opens_at ? q.opens_at : null
         };
      }
   }
   return { limit: Number.isFinite(limit) && limit > 0 ? limit : null, quest };
};

/**
 * The limit to show and to cap a request at: the lower of what the app works out today and the server's
 * paced limit. No (or a broken) answer = the app's own number, unchanged. Never raises a limit, never
 * turns a real limit into 0 (an unverified borrower's 0 stays 0).
 */
export const capUsableLimit = (base: number, paceLimit: number | null | undefined): number => {
   if (paceLimit == null || !Number.isFinite(paceLimit) || paceLimit <= 0) return base;
   if (!(base > 0)) return base;
   return Math.min(base, paceLimit);
};

/** True when the server's number is below the app's own: the screen should not promise a next limit. */
export const isPaceCapping = (base: number, paceLimit: number | null | undefined): boolean => capUsableLimit(base, paceLimit) < base;

/**
 * What the borrower has in use right now, with the same rule as the request trigger
 * (app_private.pace_enforce_request): open requests from the last 7 days + funded loans not yet repaid.
 * Null when it can't be read (signed out, network): the caller then doesn't promise an amount.
 */
export const creditInUseFrom = (
   rows: Array<{ loan_amount?: unknown; loan_status?: unknown; repayment_status?: unknown; created_at?: unknown }>,
   now: number = Date.now()
): number =>
   rows.reduce((sum, row) => {
      const requested = row.loan_status === 'Requested' && Date.parse(String(row.created_at)) > now - 7 * 86_400_000;
      const lent = row.loan_status === 'Lent' && row.repayment_status !== 'Paid';
      return requested || lent ? sum + (Number(row.loan_amount) || 0) : sum;
   }, 0);

export async function fetchCreditInUse(): Promise<number | null> {
   if (!isSupabaseBrowserConfigured()) return null;
   try {
      const client = getSupabaseBrowserClient();
      const uid = (await client.auth.getSession()).data.session?.user.id;
      if (!uid) return null;
      const { data, error } = await client
         .from('loans')
         .select('loan_amount, loan_status, repayment_status, created_at')
         .eq('borrower_user_id', uid)
         .in('loan_status', ['Requested', 'Lent']);
      if (error || !Array.isArray(data)) return null;
      return creditInUseFrom(data as Array<Record<string, unknown>>);
   } catch {
      return null;
   }
}

/** What is free to borrow after a quest: the new limit minus what is in use. Null = not known. */
export async function freeAfterQuest(result: PaceCompleteResult): Promise<number | null> {
   if (!result.ok) return null;
   const inUse = await fetchCreditInUse();
   return inUse == null ? null : Math.max(Math.floor(result.limit - inUse), 0);
}

/** The rpc. Errors (old database without the function, network) → null, never thrown: the caller falls back. */
// `requesting` true ONLY when the borrower opens the request form (review 5): that call is the intent to ask and
// is the one that makes the paced limit stick. Everywhere else (dashboard, repay screen) the call is a plain
// read: looking writes nothing on the server.
export async function fetchMyPace(requesting = false): Promise<PaceInfo | null> {
   if (!isSupabaseBrowserConfigured()) return null;
   try {
      const client = getSupabaseBrowserClient();
      const { data, error } = requesting
         ? await client.rpc('my_pace' as never, { p_requesting: true } as never)
         : await client.rpc('my_pace' as never);
      if (error) return null;
      return parsePace(data);
   } catch {
      return null;
   }
}

/**
 * Before the request form opens: ask the server again (that call is what makes the paced limit stick),
 * then work out what is free to borrow from the fresh answer. `refresh` must resolve before `open` runs.
 */
export async function availableAfterFreshPace(
   refresh: () => Promise<PaceInfo | null>,
   base: number,
   used: number
): Promise<{ available: number; pace: PaceInfo | null }> {
   // The intent to ask, told to the server first (my_pace(true)); then the usual read, which now sees it.
   const asked = await fetchMyPace(true).catch(() => null);
   const pace = (await refresh().catch(() => null)) ?? asked;
   return { available: Math.max(capUsableLimit(base, pace?.limit) - used, 0), pace };
}

/** public.my_pace_bump()'s answer → what the quest on offer adds now (whole dollars), or null (no quest / unreadable). */
export const parsePaceBump = (res: unknown): number | null => {
   if (!res || typeof res !== 'object') return null;
   const bump = Number((res as { bump?: unknown }).bump);
   return Number.isFinite(bump) && bump >= 0 ? Math.floor(bump) : null;
};

/**
 * What the quest on offer would add right now (public.my_pace_bump, migration 20261202070000): the same caps as
 * finishing it. A plain read: writes nothing, establishes nothing. Errors (old database, network) → null.
 */
export async function fetchMyPaceBump(): Promise<number | null> {
   if (!isSupabaseBrowserConfigured()) return null;
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('my_pace_bump' as never);
      if (error) return null;
      return parsePaceBump(data);
   } catch {
      return null;
   }
}

// ── quest results ────────────────────────────────────────────────────────────────────────────────────────
export type PaceCompleteResult =
   | { ok: true; earned: number; limit: number; nextOpensAt: string | null }
   | { ok: false; reason: 'not_proven' | 'not_available' | 'wrong_quest' | 'used' | 'wrong' | 'tries_used' | 'error'; right?: number };

export const parseCompleteResult = (res: unknown): PaceCompleteResult => {
   if (!res || typeof res !== 'object') return { ok: false, reason: 'error' };
   const value = res as { ok?: unknown; earned?: unknown; limit?: unknown; next_opens_at?: unknown; reason?: unknown; right?: unknown };
   if (value.ok === true) {
      const limit = Number(value.limit);
      if (!Number.isFinite(limit) || limit <= 0) return { ok: false, reason: 'error' };
      return {
         ok: true,
         earned: Math.max(0, Number(value.earned) || 0),
         limit,
         nextOpensAt: typeof value.next_opens_at === 'string' ? value.next_opens_at : null
      };
   }
   const known = ['not_proven', 'not_available', 'wrong_quest', 'used', 'wrong', 'tries_used'] as const;
   const reason = known.find((r) => r === value.reason) ?? 'error';
   const right = Number(value.right);
   return { ok: false, reason, ...(Number.isFinite(right) ? { right } : {}) };
};

const rpcResult = async (name: string, args: Record<string, unknown>): Promise<PaceCompleteResult> => {
   if (!isSupabaseBrowserConfigured()) return { ok: false, reason: 'error' };
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc(name as never, args as never);
      if (error) return { ok: false, reason: 'error' };
      return parseCompleteResult(data);
   } catch {
      return { ok: false, reason: 'error' };
   }
};

/** Shark Chomp level 3 in this checked session (chomp_start's id). Call AFTER chomp_level_reward(3) answered. */
export const completeChompQuest = (session: string) => rpcResult('pace_complete_chomp', { p_session: session });

export type QuizQuestion = { id: number; question: string; options: string[] };
export type QuizStart = { ok: true; attempt: string; questions: QuizQuestion[] } | { ok: false; reason: 'not_available' | 'tries_used' | 'error' };

export const parseQuizStart = (res: unknown): QuizStart => {
   if (!res || typeof res !== 'object') return { ok: false, reason: 'error' };
   const value = res as { ok?: unknown; attempt?: unknown; questions?: unknown; reason?: unknown };
   if (value.ok !== true) {
      return { ok: false, reason: value.reason === 'tries_used' ? 'tries_used' : value.reason === 'not_available' ? 'not_available' : 'error' };
   }
   if (typeof value.attempt !== 'string' || !Array.isArray(value.questions)) return { ok: false, reason: 'error' };
   const questions: QuizQuestion[] = [];
   for (const raw of value.questions) {
      const q = raw as { id?: unknown; question?: unknown; options?: unknown };
      if (typeof q?.question !== 'string' || !Array.isArray(q.options) || q.options.length < 2) return { ok: false, reason: 'error' };
      questions.push({ id: Number(q.id), question: q.question, options: q.options.map((o) => String(o)) });
   }
   return questions.length ? { ok: true, attempt: value.attempt, questions } : { ok: false, reason: 'error' };
};

export async function startQuiz(): Promise<QuizStart> {
   if (!isSupabaseBrowserConfigured()) return { ok: false, reason: 'error' };
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('pace_quiz_start' as never);
      return error ? { ok: false, reason: 'error' } : parseQuizStart(data);
   } catch {
      return { ok: false, reason: 'error' };
   }
}

export const answerQuiz = (attempt: string, answers: number[]) => rpcResult('pace_quiz_answer', { p_attempt: attempt, p_answers: answers });

// ── the quiz screen's steps ──────────────────────────────────────────────────────────────────────────────
export type QuizState =
   | { step: 'loading' }
   | { step: 'question'; attempt: string; questions: QuizQuestion[]; index: number; answers: number[] }
   | { step: 'sending'; attempt: string; questions: QuizQuestion[]; answers: number[] }
   | { step: 'result'; result: PaceCompleteResult };

export type QuizAction =
   | { type: 'started'; start: QuizStart }
   | { type: 'pick'; option: number }
   | { type: 'back' }
   | { type: 'answered'; result: PaceCompleteResult }
   | { type: 'restart' };

export const QUIZ_INITIAL: QuizState = { step: 'loading' };

/** One question per step; the last pick sends all answers at once (0-based, in the order given). */
export function quizReducer(state: QuizState, action: QuizAction): QuizState {
   switch (action.type) {
      case 'started':
         if (state.step !== 'loading') return state;
         return action.start.ok
            ? { step: 'question', attempt: action.start.attempt, questions: action.start.questions, index: 0, answers: [] }
            : { step: 'result', result: { ok: false, reason: action.start.reason } };
      case 'pick': {
         if (state.step !== 'question') return state;
         const options = state.questions[state.index]?.options.length ?? 0;
         if (!Number.isInteger(action.option) || action.option < 0 || action.option >= options) return state;
         const answers = [...state.answers.slice(0, state.index), action.option];
         if (state.index + 1 >= state.questions.length) {
            return { step: 'sending', attempt: state.attempt, questions: state.questions, answers };
         }
         return { ...state, index: state.index + 1, answers };
      }
      case 'back':
         if (state.step !== 'question' || state.index === 0) return state;
         return { ...state, index: state.index - 1, answers: state.answers.slice(0, state.index - 1) };
      case 'answered':
         return state.step === 'sending' ? { step: 'result', result: action.result } : state;
      case 'restart':
         return QUIZ_INITIAL;
      default:
         return state;
   }
}

// ── Manila time ──────────────────────────────────────────────────────────────────────────────────────────
// The server's day is Manila (UTC+8, no daylight saving). A fixed en-US formatter in that zone gives the
// weekday and time; the Filipino weekday names are our own (ICU's fil data is not on every phone).
const FIL_DAYS: Record<string, string> = {
   Sun: 'Linggo',
   Mon: 'Lunes',
   Tue: 'Martes',
   Wed: 'Miyerkules',
   Thu: 'Huwebes',
   Fri: 'Biyernes',
   Sat: 'Sabado'
};

/** "Tue 3:00 PM" (en) / "Martes 3:00 PM" (fil), in Manila time. Null when the time can't be read. */
export function formatManilaDayTime(value: string | null | undefined, language: 'en' | 'fil' = 'en'): string | null {
   if (!value) return null;
   const text = value
      .trim()
      .replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, '$1T$2')
      .replace(/(\.\d{3})\d+/, '$1')
      .replace(/([+-]\d{2})$/, '$1:00');
   const at = Date.parse(text);
   if (!Number.isFinite(at)) return null;
   const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila',
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
   }).formatToParts(new Date(at));
   const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
   const day = get('weekday');
   const time = `${get('hour')}:${get('minute')} ${get('dayPeriod').toUpperCase()}`;
   return `${language === 'fil' ? (FIL_DAYS[day] ?? day) : day} ${time}`;
}

// ── words ────────────────────────────────────────────────────────────────────────────────────────────────
// Filipino: written by Claude, NEEDS A NATIVE SPEAKER CHECK before switching the engine on (spec section 7).
export type PaceLanguage = 'en' | 'fil';

export const PACE_COPY = {
   en: {
      questTitle: 'Do one thing, earn a higher limit',
      questChomp: 'Win 3 rounds of Shark Chomp.',
      questQuiz: 'Answer 3 quick money questions.',
      start: 'Start',
      nextOpens: (when: string) => `Next one opens ${when}`,
      nextOpensSoon: 'Next one opens soon',
      earned: (earned: number, limit: number) => `You earned +$${earned}. Your limit is now $${limit}.`,
      done: (limit: number) => `Done! Your limit is $${limit}.`,
      request: (amount: number) => `Request $${amount}`,
      wrong: 'Not quite. Try again.',
      triesUsed: 'Try again tomorrow.',
      tryAgain: 'Try again',
      ok: 'OK',
      notNow: 'This one is not open right now.',
      error: 'Something went wrong. Please try again.',
      back: 'Back',
      home: 'Back to home',
      questionOf: (n: number, total: number) => `Question ${n} of ${total}`,
      checking: 'Checking…',
      loading: 'Loading…'
   },
   fil: {
      questTitle: 'Gumawa ng isang bagay, kumita ng mas mataas na limit',
      questChomp: 'Manalo ng 3 round sa Shark Chomp.',
      questQuiz: 'Sagutin ang 3 mabilis na tanong tungkol sa pera.',
      start: 'Simulan',
      nextOpens: (when: string) => `Magbubukas ang susunod sa ${when}`,
      nextOpensSoon: 'Magbubukas na ang susunod',
      earned: (earned: number, limit: number) => `Kumita ka ng +$${earned}. $${limit} na ang limit mo.`,
      done: (limit: number) => `Tapos na! $${limit} ang limit mo.`,
      request: (amount: number) => `Mag-request ng $${amount}`,
      wrong: 'Hindi pa tama. Subukan ulit.',
      triesUsed: 'Subukan ulit bukas.',
      tryAgain: 'Subukan ulit',
      ok: 'OK',
      notNow: 'Hindi pa ito bukas ngayon.',
      error: 'May nagkamali. Pakisubukan ulit.',
      back: 'Bumalik',
      home: 'Bumalik sa home',
      questionOf: (n: number, total: number) => `Tanong ${n} sa ${total}`,
      checking: 'Sinusuri…',
      loading: 'Naglo-load…'
   }
} as const;

export const paceCopy = (language: string | undefined) => PACE_COPY[language === 'fil' ? 'fil' : 'en'];

/**
 * What the result card says and its ONE button: "Request $X" (X = what is free now), or "OK" back to the
 * dashboard, or "Try again".
 */
export type PaceResultButton = { kind: 'request'; label: string; amount: number } | { kind: 'ok'; label: string } | { kind: 'retry'; label: string };
export type PaceResultView = { title: string; button: PaceResultButton };

/**
 * `available` = what is free to borrow right now (new limit minus credit in use). "Request $X" only when
 * something was earned AND something is free (known); otherwise "OK".
 */
export function paceResultView(result: PaceCompleteResult, language: PaceLanguage, available?: number | null): PaceResultView {
   const t = PACE_COPY[language];
   const ok: PaceResultButton = { kind: 'ok', label: t.ok };
   if (result.ok) {
      const amount = available == null ? 0 : Math.floor(Math.min(available, result.limit));
      if (result.earned > 0) {
         return { title: t.earned(result.earned, result.limit), button: amount > 0 ? { kind: 'request', label: t.request(amount), amount } : ok };
      }
      return { title: t.done(result.limit), button: ok };
   }
   if (result.reason === 'wrong') return { title: t.wrong, button: { kind: 'retry', label: t.tryAgain } };
   if (result.reason === 'tries_used') return { title: t.triesUsed, button: ok };
   if (result.reason === 'not_available' || result.reason === 'wrong_quest' || result.reason === 'used') return { title: t.notNow, button: ok };
   return { title: t.error, button: { kind: 'retry', label: t.tryAgain } };
}

/** The request form, opened with this amount filled in (RequestBoard reads ?amount= and clamps it). */
export const requestFormHref = (amount: number) => `/request-board?applyLoan=1&amount=${Math.max(0, Math.floor(amount))}`;
/** Shark Chomp in quest mode: clearing level 3 completes the quest. */
export const CHOMP_QUEST_HREF = '/game?quest=1';
export const QUIZ_QUEST_HREF = '/money-quiz';
