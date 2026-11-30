// Statement step (spec 3.11 update): what the team sees. One compact line on the loan request card and on
// the pre-screening card, and the statement's input to the would-auto-approve line (6i). Switch off (or the
// borrower not asked) → no line and no change to the verdict, so every card goes out exactly as before.
//   🧾 30 days: ₱11,800 in · 29/30 days · betting ₱0 · other lenders ₱1,200
//   🧾 partial: ₱6,200 in · 17/30 days · betting ₱0 · other lenders ₱0
//   🧾 no statement — passbook photo        🧾 no statement — none        🧾 no fresh statement (old app)
//   suffixes: · 🔒 opened with the standard password | · 🔒 password typed by borrower | · 🔒 could not open
//             · ⚠️ other name on it   · photo of a screen
// Pure functions first (vitest imports this file); the loaders take any Supabase client.

export type StatementRow = {
   id?: string;
   status: 'open' | 'complete' | 'partial' | 'no_statement' | 'alternative' | string;
   income_in_php?: number | null;
   days_covered?: number | null;
   bet_total_php?: number | null;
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
};

const ALT_WORDS: Record<string, string> = {
   passbook: 'passbook photo',
   remittance: 'remittance receipts',
   atm_receipts: 'ATM receipts',
   employer_chat_deposits: 'employer chat + deposits',
   none: 'none'
};
const peso = (n: number | null | undefined) => `₱${Math.max(0, Math.round(Number(n) || 0)).toLocaleString('en-US')}`;

/** The one line. `fresh` false (required, nothing recent on file) → the old-app line. Pure. */
export const statementTeamLine = (row: StatementRow | null, fresh: boolean): string => {
   if (!row || !fresh) return '🧾 no fresh statement (old app)';
   if (row.status === 'no_statement' || row.status === 'alternative') {
      return `🧾 no statement — ${ALT_WORDS[row.alternative ?? 'none'] ?? 'none'}`;
   }
   const head = row.status === 'complete' ? '🧾 30 days' : row.status === 'partial' ? '🧾 partial' : '🧾 not finished';
   const bet = `betting ${peso(row.bet_total_php)}${(row.bet_days ?? 0) > 0 ? ` on ${row.bet_days} days` : ''}`;
   const parts = [`${head}: ${peso(row.income_in_php)} in`, `${Math.min(30, row.days_covered ?? 0)}/30 days`, bet, `other lenders ${peso(row.lender_out_php)}`];
   const suffix: string[] = [];
   if (row.unlock === 'standard') suffix.push('🔒 opened with the standard password');
   else if (row.unlock === 'typed') suffix.push(row.unlock_surname_match === false ? '🔒 password typed by borrower (not their surname)' : '🔒 password typed by borrower');
   else if (row.unlock === 'failed') suffix.push('🔒 could not open');
   if (row.holder_match === false) suffix.push(row.holder_said_mine ? '⚠️ other name on it (they say it is theirs)' : '⚠️ other name on it');
   if (row.route === 'photo') suffix.push('photo of a screen');
   if (row.page_capped) suffix.push('long PDF: first 12 pages read');
   return [...parts, ...suffix].join(' · ');
};

/** The statement's part of the would-auto-approve check (repeatAutoEligible). Null = switch off: not evaluated. Pure. */
export type StatementElig = { fresh: boolean; status: string | null; betHold: boolean; betTotal: number; lenderOut: number };
export const statementEligOf = (row: StatementRow | null, fresh: boolean): StatementElig => ({
   fresh: Boolean(row) && fresh,
   status: row?.status ?? null,
   betHold: Boolean(row?.bet_hold),
   betTotal: Math.max(0, Number(row?.bet_total_php) || 0),
   lenderOut: Math.max(0, Number(row?.lender_out_php) || 0)
});
/** The reasons it adds (never a reject; a person decides). Pure. */
export const statementReasons = (s: StatementElig | null | undefined): string[] => {
   if (!s) return [];
   if (!s.fresh || s.status !== 'complete') return [s.fresh && s.status === 'partial' ? 'only a partial 30-day history' : 'no fresh 30-day history'];
   const out: string[] = [];
   if (s.betHold) out.push('betting over the line in their history');
   else if (s.betTotal > 0) out.push('betting in their history');
   if (s.lenderOut > 0) out.push('repays other lenders');
   return out;
};

// ── loaders (service role) ───────────────────────────────────────────────────────────────────────────────
// deno-lint-ignore no-explicit-any
type Svc = any;
export type RequestStatement = { required: boolean; fresh: boolean; row: StatementRow | null; line: string | null; elig: StatementElig | null };
const NONE: RequestStatement = { required: false, fresh: false, row: null, line: null, elig: null };

/**
 * For one loan request: link the borrower's fresh statement to it and return the team line + the eligibility
 * input. Not required (switch off, not on the test list, Indonesia) or any failure → no line, nothing changes.
 * Never throws.
 */
export const statementForRequest = async (svc: Svc, userId: string | null, loanId: string | null): Promise<RequestStatement> => {
   if (!userId) return NONE;
   try {
      const { data, error } = await svc.rpc('statement_link_loan', { p_user: userId, p_loan: loanId });
      if (error || !data || data.required !== true) return NONE;
      const row = (data.statement ?? null) as StatementRow | null;
      const fresh = data.fresh === true;
      return { required: true, fresh, row, line: statementTeamLine(row, fresh), elig: statementEligOf(row, fresh) };
   } catch (err) {
      console.error('statement: request line skipped', err instanceof Error ? err.message : err);
      return NONE;
   }
};

/** For the pre-screening card: the newest statement given at registration for that pre-screening. Never throws. */
export const statementForPreScreening = async (svc: Svc, preScreeningId: string): Promise<string | null> => {
   try {
      const { data: mode } = await svc.from('telegram_bot_settings').select('value').eq('key', 'statement_required').maybeSingle();
      const v = String((mode as { value?: string } | null)?.value ?? 'off').trim().toLowerCase();
      if (v !== 'on' && v !== 'test') return null;
      const { data } = await svc
         .from('borrower_statements')
         .select('status, income_in_php, days_covered, bet_total_php, bet_days, bet_hold, lender_out_php, holder_match, holder_said_mine, unlock, unlock_surname_match, route, alternative, page_capped, submitted_at')
         .eq('pre_screening_id', preScreeningId)
         .neq('status', 'open')
         .order('submitted_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      return data ? statementTeamLine(data as StatementRow, true) : null;
   } catch {
      return null;
   }
};
