// Statement step (spec 3.11 update): what the team sees. One compact line on the loan request card and on
// the pre-screening card, and the statement's input to the would-auto-approve line (6i). Switch off (or the
// borrower not asked) → no line and no change to the verdict, so every card goes out exactly as before.
//   🧾 30 days: ₱11,800 in · 29/30 days · betting ₱0 · other lenders ₱1,200
//   🧾 partial: ₱6,200 in · 17/30 days · betting ₱0 · other lenders ₱0
//   🧾 no statement — passbook photo        🧾 no statement — none        🧾 no fresh statement (old app)
//   🧾 could not check   (the switch is on but the statement could not be read: never a missing line)
//   suffixes: · 🔒 opened with the standard password | · 🔒 password typed by borrower | · 🔒 could not open
//             · ⚠️ other name on it   · photo of a screen
//   "betting ₱0" is only said when every photo was read line by line for betting; else "2 of 3 photos couldn’t be
//   checked for gambling" stands in its place (photoGambling.ts).
// Pure functions first (vitest imports this file); the loaders take any Supabase client.
import { type BettingFacts, bettingNotes, bettingView, clashOf, madeUpOnFile, type MarkedFile, stampedFile, unusedPhotoNotes } from './photoGambling.ts';
import { addDays, manilaToday, RECENT_DAYS } from './statementCoverage.ts';

export type StatementRow = BettingFacts & {
   id?: string;
   status: 'open' | 'complete' | 'partial' | 'no_statement' | 'alternative' | string;
   income_in_php?: number | null;
   days_covered?: number | null;
   date_to?: string | null;
   bet_days?: number | null;
   bet_hold?: boolean | null;
   lender_out_php?: number | null;
   holder_match?: boolean | null;
   holder_said_mine?: boolean | null;
   unlock?: 'standard' | 'typed' | 'failed' | string | null;
   unlock_surname_match?: boolean | null;
   route?: string | null;
   alternative?: string | null;
   page_capped?: boolean | null;
   submitted_at?: string | null;
   /** statement_mark problems; 'read_failed' = we could not check their files and they went on (a person looks). */
   problems?: string[] | null;
};

const ALT_WORDS: Record<string, string> = {
   passbook: 'passbook photo',
   remittance: 'remittance receipts',
   atm_receipts: 'ATM receipts',
   employer_chat_deposits: 'employer chat + deposits',
   none: 'none'
};
const peso = (n: number | null | undefined) => `₱${Math.max(0, Math.round(Number(n) || 0)).toLocaleString('en-US')}`;

/**
 * Complete by a month that ended before the last week (last month's statement, or a list with nothing after that day:
 * statementCoverage monthShown and historyUntil): the day it ends, else null. Any other complete statement shows the week
 * before it was sent. Pure.
 */
export const monthOnlyEnd = (s: { status: string; date_to?: string | null; submitted_at?: string | null }): string | null =>
   s.status === 'complete' && s.date_to && s.submitted_at && s.date_to < addDays(manilaToday(Date.parse(s.submitted_at)), -(RECENT_DAYS - 1)) ? s.date_to : null;

/** What such a statement is called: "last month's statement" only when it ends with a month. Pure. */
export const monthOnlyWords = (end: string): string => (addDays(end, 1).endsWith('-01') ? 'Last month’s statement' : 'A month up to that day');

/** The one line. `fresh` false (required, nothing recent on file) → the old-app line. Pure. */
export const statementTeamLine = (row: StatementRow | null, fresh: boolean): string => {
   if (!row || !fresh) return '🧾 no fresh statement (old app)';
   // They gave files but our read kept failing (outage): not "no statement", the files are waiting for a person.
   const photos = unusedPhotoNotes(row);
   if (row.status === 'no_statement' && Array.isArray(row.problems) && row.problems.includes('read_failed'))
      return [STATEMENT_COULD_NOT_CHECK, ...photos].join(' · ');
   if (row.status === 'no_statement' || row.status === 'alternative') {
      return [`🧾 no statement — ${ALT_WORDS[row.alternative ?? 'none'] ?? 'none'}`, ...photos].join(' · ');
   }
   const head = row.status === 'complete' ? '🧾 30 days' : row.status === 'partial' ? '🧾 partial' : '🧾 not finished';
   const notes = bettingNotes(bettingView(row));
   const bet = notes.instead ?? `betting ${peso(row.bet_total_php)}${(row.bet_days ?? 0) > 0 ? ` on ${row.bet_days} days` : ''}`;
   const clash = clashOf(row);
   const parts = [`${head}: ${clash ? 'money in not counted' : `${peso(row.income_in_php)} in`}`, `${Math.min(30, row.days_covered ?? 0)}/30 days`, bet, ...notes.more, `other lenders ${peso(row.lender_out_php)}`];
   const suffix: string[] = [];
   if (row.unlock === 'standard') suffix.push('🔒 opened with the standard password');
   else if (row.unlock === 'typed') suffix.push(row.unlock_surname_match === false ? '🔒 password typed by borrower (not their surname)' : '🔒 password typed by borrower');
   else if (row.unlock === 'failed') suffix.push('🔒 could not open');
   if (row.holder_match === false) suffix.push(row.holder_said_mine ? '⚠️ other name on it (they say it is theirs)' : '⚠️ other name on it');
   if (row.route === 'photo') suffix.push('photo of a screen');
   const ends = monthOnlyEnd(row);
   if (ends) suffix.push(`${monthOnlyWords(ends).replace(/^./, (c) => c.toLowerCase())}, nothing after ${ends}`);
   if (row.page_capped) suffix.push('long PDF: not every page read for amounts, all pages checked for gambling names');
   const madeUp = madeUpOnFile(row);
   return [...(clash ? [`🔴 ${clash}`] : []), ...(madeUp ? [`🔴 ${madeUp}`] : []), ...(stampedFile(row) ? ['🔴 AI stamp on a file, maybe a photo enhancer: ask for the original photo'] : []), [...parts, ...suffix].join(' · ')].join('\n');
};

/** The statement's part of the would-auto-approve check (repeatAutoEligible). Null = switch off: not evaluated. Pure. */
export type StatementElig = {
   fresh: boolean;
   status: string | null;
   betHold: boolean;
   betTotal: number;
   lenderOut: number;
   /** A listed name with no amount, a name only the AI calls betting, photos nobody checked. Left out when none. */
   betFound?: boolean;
   betMaybe?: boolean;
   betUnchecked?: boolean;
   /** Two histories of theirs that can't both be true. Left out when not. */
   clash?: boolean;
   /** An AI stamp on one of the files. Left out when not. */
   stamp?: boolean;
   /** A day or an address on it that can't be real. Left out when not. */
   madeUp?: boolean;
};
export const statementEligOf = (row: StatementRow | null, fresh: boolean): StatementElig => {
   const bet = bettingView(row ?? {});
   return {
      fresh: Boolean(row) && fresh,
      status: row?.status ?? null,
      betHold: Boolean(row?.bet_hold),
      betTotal: Math.max(0, Number(row?.bet_total_php) || 0),
      lenderOut: Math.max(0, Number(row?.lender_out_php) || 0),
      ...(!bet.total && bet.names.length ? { betFound: true } : {}),
      ...(bet.maybe.length ? { betMaybe: true } : {}),
      ...(bet.unchecked ? { betUnchecked: true } : {}),
      ...(clashOf(row ?? {}) ? { clash: true } : {}),
      ...(stampedFile(row ?? {}) ? { stamp: true } : {}),
      ...(madeUpOnFile(row ?? {}) ? { madeUp: true } : {})
   };
};
/** The reasons it adds (never a reject; a person decides). Pure. */
export const statementReasons = (s: StatementElig | null | undefined): string[] => {
   if (!s) return [];
   const first = [...(s.clash ? ['two histories of one bank that can’t both be true'] : []), ...(s.madeUp ? ['a name, a date or an address on their history that can’t be real'] : []), ...(s.stamp ? ['an AI stamp on a file of their history'] : [])];
   if (!s.fresh || s.status !== 'complete') return [...first, s.fresh && s.status === 'partial' ? 'only a partial 30-day history' : 'no fresh 30-day history'];
   const out: string[] = [...first];
   if (s.betHold) out.push('betting over the line in their history');
   else if (s.betTotal > 0 || s.betFound) out.push('betting in their history');
   if (s.betMaybe) out.push('maybe betting in their history');
   if (s.betUnchecked) out.push('photos not checked for gambling');
   if (s.lenderOut > 0) out.push('repays other lenders');
   return out;
};

// ── loaders (service role) ───────────────────────────────────────────────────────────────────────────────
// deno-lint-ignore no-explicit-any
type Svc = any;
export type RequestStatement = { required: boolean; fresh: boolean; row: StatementRow | null; line: string | null; elig: StatementElig | null };
const NONE: RequestStatement = { required: false, fresh: false, row: null, line: null, elig: null };

/** The team line when the switch is on for this borrower but their statement could not be read. */
export const STATEMENT_COULD_NOT_CHECK = '🧾 could not check';
/** Could not check, for a request: the line, and "no fresh 30-day history" for the would-auto-approve check (a person looks). */
const COULD_NOT_CHECK: RequestStatement = {
   required: true,
   fresh: false,
   row: null,
   line: STATEMENT_COULD_NOT_CHECK,
   elig: statementEligOf(null, false)
};

/**
 * Is the step switched on for this borrower (telegram_bot_settings statement_required: 'on', or 'test' with
 * them in statement_test_users)? Used only when the statement itself could not be read, so the card says
 * "could not check" instead of leaving the line out. A switch that cannot be read counts as on (better one
 * line too many than a silently missing one). Indonesia is not known here: the database decides that, and
 * this is only reached when the database could not answer. Never throws.
 */
export const statementSwitchOnFor = async (svc: Svc, userId: string | null): Promise<boolean> => {
   try {
      const { data, error } = await svc.from('telegram_bot_settings').select('key, value').in('key', ['statement_required', 'statement_test_users']);
      if (error || !Array.isArray(data)) return true;
      const get = (k: string) => (data as Array<{ key?: string; value?: unknown }>).find((r) => r.key === k)?.value;
      const mode = String(get('statement_required') ?? 'off').trim().toLowerCase();
      if (mode === 'on') return true;
      if (mode !== 'test') return false;
      try {
         const list = JSON.parse(String(get('statement_test_users') ?? '[]'));
         return Array.isArray(list) && Boolean(userId) && list.map(String).includes(String(userId));
      } catch {
         return false;
      }
   } catch {
      return true;
   }
};

/**
 * The photos' marks for a statement that came without its files (statement_link_loan leaves them out). When they can't
 * be read, a statement that is not a file counts as photos nobody checked: never a "₱0" on a guess. Never throws.
 */
const withPhotoMarks = async (svc: Svc, row: StatementRow | null): Promise<StatementRow | null> => {
   if (!row?.id || Array.isArray(row.files) || (row.status !== 'complete' && row.status !== 'partial')) return row;
   try {
      const { data, error } = await svc.from('borrower_statements').select('files').eq('id', row.id).maybeSingle();
      const files = (data as { files?: MarkedFile[] } | null)?.files;
      if (!error && Array.isArray(files)) return { ...row, files };
      console.error('statement: photo marks could not be read', error?.message ?? 'no files');
   } catch (err) {
      console.error('statement: photo marks could not be read', err instanceof Error ? err.message : String(err));
   }
   return row.route === 'file' ? row : { ...row, gambling_unchecked: 1 };
};

/**
 * For one loan request: link the borrower's fresh statement to it and return the team line + the eligibility
 * input. Not required (switch off, not on the test list, Indonesia) → no line, nothing changes. When the
 * database could not answer (an error, or an answer that is not the expected shape) and the switch is on for
 * them → "🧾 could not check" (fix round 2026-11-30, review: never a silently missing line). Never throws.
 */
export const statementForRequest = async (svc: Svc, userId: string | null, loanId: string | null): Promise<RequestStatement> => {
   if (!userId) return NONE;
   const couldNot = async (why: string) => {
      console.error('statement: request statement could not be read', why);
      return (await statementSwitchOnFor(svc, userId)) ? COULD_NOT_CHECK : NONE;
   };
   try {
      const { data, error } = await svc.rpc('statement_link_loan', { p_user: userId, p_loan: loanId });
      if (error) return await couldNot(error.message ?? String(error));
      if (!data || typeof data !== 'object' || typeof (data as { required?: unknown }).required !== 'boolean') return await couldNot('unexpected answer');
      if (data.required !== true) return NONE;
      const row = await withPhotoMarks(svc, (data.statement ?? null) as StatementRow | null);
      const fresh = data.fresh === true;
      return { required: true, fresh, row, line: statementTeamLine(row, fresh), elig: statementEligOf(row, fresh) };
   } catch (err) {
      return await couldNot(err instanceof Error ? err.message : String(err));
   }
};

/** For the pre-screening card: the newest statement given at registration for that pre-screening. Never throws. */
export const statementForPreScreening = async (svc: Svc, preScreeningId: string): Promise<string | null> => {
   try {
      const { data: mode } = await svc.from('telegram_bot_settings').select('value').eq('key', 'statement_required').maybeSingle();
      const v = String((mode as { value?: string } | null)?.value ?? 'off').trim().toLowerCase();
      if (v !== 'on' && v !== 'test') return null;
      const { data, error } = await svc
         .from('borrower_statements')
         .select('status, income_in_php, days_covered, date_to, bet_total_php, bet_days, bet_names, bet_hold, files, lender_out_php, holder_match, holder_said_mine, unlock, unlock_surname_match, route, alternative, page_capped, submitted_at, problems')
         .eq('pre_screening_id', preScreeningId)
         .neq('status', 'open')
         .order('submitted_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      // The switch is on but the statement could not be read: say so (fix round 2026-11-30, review).
      if (error) return STATEMENT_COULD_NOT_CHECK;
      return data ? statementTeamLine(data as StatementRow, true) : null;
   } catch {
      return STATEMENT_COULD_NOT_CHECK;
   }
};
