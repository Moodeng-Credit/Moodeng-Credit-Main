// Pure helpers for the admin "Limit history" and "Pre-funding AI check" cards on /admin/user/:id (2026-12-06).
// Data: public.admin_limit_history(p_user) and public.admin_risk_verdicts(p_user, p_limit). Team only: these
// texts may say tier, step, spin and the like. Times are Bangkok time.

export type HistoryClaim = {
   amount: number;
   claimed_amount?: number | null;
   source: string;
   earned_at: string | null;
   claimed_at: string | null;
   from_limit?: number | null;
   to_limit?: number | null;
};
export type HistorySpin = {
   kind: string | null;
   drawn: number | null;
   bonus: number | null;
   from_limit: number | null;
   to_limit: number | null;
   applied_at: string | null;
   unlocks_at: string | null;
   held_reason?: string | null;
};
export type HistoryHold = {
   reason: string;
   detail: string | null;
   result: string | null;
   created_at: string | null;
   resolved_at: string | null;
};
export type HistoryLoan = {
   id: string;
   tracking_id: string | null;
   amount: number | null;
   limit_when_requested: number | null;
   limit_at_repayment: number | null;
   funded_at: string | null;
   due_date: string | null;
   repaid_at: string | null;
   refunded_at: string | null;
   held_hours: number | null;
   repayment_status: string | null;
   on_time: boolean | null;
   in_grace: boolean | null;
   counts_from: string | null;
   progression: { kind: string; from_limit: number | null; to_limit: number | null; created_at: string | null } | null;
   spins: HistorySpin[];
   claims: HistoryClaim[];
   extras: { kind: string; amount: number | null; created_at: string | null }[];
   sure: { kind: string; reason: string | null; amount: number | null; created_at: string | null }[];
   grace: { would_step: number | null; paid: number | null; halves_after: number | null } | null;
   holds: HistoryHold[];
   pace: { quest: string; bump: number | null; limit_from: number | null; limit_to: number | null; note: string | null }[];
   /** The team's limit actions whose audit row names this loan. */
   team: HistoryEvent[];
   earned: boolean;
   decided_none: boolean;
   why_nothing: string | null;
};
export type HistoryEvent = {
   at: string | null;
   kind: string;
   amount: number | null;
   from_limit: number | null;
   to_limit: number | null;
   note: string | null;
   by: string | null;
};
export type LimitHistory = {
   now: {
      stored_limit: number | null;
      effective_limit: number | null;
      pending_claims: number | null;
      earned_limit: number | null;
      paused: boolean;
      deployed_at: string | null;
   } | null;
   loans: HistoryLoan[];
   events: HistoryEvent[];
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number | null => {
   if (v == null || v === '') return null;
   const n = Number(v);
   return Number.isFinite(n) ? n : null;
};
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

export const isMissingFunction = (error: { code?: string; message?: string }): boolean =>
   error.code === '42883' || error.code === 'PGRST202' || /could not find the function|does not exist/i.test(error.message ?? '');

const parseEvents = (v: unknown): HistoryEvent[] =>
   objs(v)
      .filter((e) => typeof e.kind === 'string')
      .map((e) => ({
         at: str(e.at),
         kind: e.kind as string,
         amount: num(e.amount),
         from_limit: num(e.from_limit),
         to_limit: num(e.to_limit),
         note: str(e.note),
         by: str(e.by)
      }));

export const parseLimitHistory = (res: unknown): LimitHistory | null => {
   if (!isObj(res)) return null;
   const now = isObj(res.now)
      ? {
           stored_limit: num(res.now.stored_limit),
           effective_limit: num(res.now.effective_limit),
           pending_claims: num(res.now.pending_claims),
           earned_limit: num(res.now.earned_limit),
           paused: res.now.paused === true,
           deployed_at: str(res.now.deployed_at)
        }
      : null;
   const loans = objs(res.loans)
      .filter((l) => typeof l.id === 'string')
      .map(
         (l): HistoryLoan => ({
            id: l.id as string,
            tracking_id: str(l.tracking_id),
            amount: num(l.amount),
            limit_when_requested: num(l.limit_when_requested),
            limit_at_repayment: num(l.limit_at_repayment),
            funded_at: str(l.funded_at),
            due_date: str(l.due_date),
            repaid_at: str(l.repaid_at),
            refunded_at: str(l.refunded_at),
            held_hours: num(l.held_hours),
            repayment_status: str(l.repayment_status),
            on_time: bool(l.on_time),
            in_grace: bool(l.in_grace),
            counts_from: str(l.counts_from),
            progression:
               isObj(l.progression) && typeof l.progression.kind === 'string'
                  ? {
                       kind: l.progression.kind,
                       from_limit: num(l.progression.from_limit),
                       to_limit: num(l.progression.to_limit),
                       created_at: str(l.progression.created_at)
                    }
                  : null,
            spins: objs(l.spins).map((s) => ({
               kind: str(s.kind),
               drawn: num(s.drawn),
               bonus: num(s.bonus),
               from_limit: num(s.from_limit),
               to_limit: num(s.to_limit),
               applied_at: str(s.applied_at),
               unlocks_at: str(s.unlocks_at),
               held_reason: str(s.held_reason)
            })),
            claims: objs(l.claims).map((c) => ({
               amount: num(c.amount) ?? 0,
               claimed_amount: num(c.claimed_amount),
               source: str(c.source) ?? 'claim',
               earned_at: str(c.earned_at),
               claimed_at: str(c.claimed_at),
               from_limit: num(c.from_limit),
               to_limit: num(c.to_limit)
            })),
            extras: objs(l.extras).map((e) => ({ kind: str(e.kind) ?? 'extra', amount: num(e.amount), created_at: str(e.created_at) })),
            sure: objs(l.sure).map((e) => ({
               kind: str(e.kind) ?? 'sure',
               reason: str(e.reason),
               amount: num(e.amount),
               created_at: str(e.created_at)
            })),
            grace: isObj(l.grace)
               ? { would_step: num(l.grace.would_step), paid: num(l.grace.paid), halves_after: num(l.grace.halves_after) }
               : null,
            holds: objs(l.holds).map((h) => ({
               reason: str(h.reason) ?? 'held',
               detail: str(h.detail),
               result: str(h.result),
               created_at: str(h.created_at),
               resolved_at: str(h.resolved_at)
            })),
            pace: objs(l.pace).map((q) => ({
               quest: str(q.quest) ?? 'quest',
               bump: num(q.bump),
               limit_from: num(q.limit_from),
               limit_to: num(q.limit_to),
               note: str(q.note)
            })),
            team: parseEvents(l.team),
            earned: l.earned === true,
            decided_none: l.decided_none === true,
            why_nothing: str(l.why_nothing)
         })
      );
   return { now, loans, events: parseEvents(res.events) };
};

/** "$15", "$1.50", "$?" */
export const money = (value: number | null | undefined): string => {
   if (value == null || !Number.isFinite(Number(value))) return '$?';
   const n = Number(value);
   return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
};
const plus = (value: number | null | undefined): string => `+${money(value ?? 0)}`;
const range = (from: number | null | undefined, to: number | null | undefined): string =>
   from != null && to != null && from !== to ? ` (${money(from)} → ${money(to)})` : '';

const bkkParts = (iso: string, withTime: boolean): string | null => {
   const date = new Date(iso);
   if (Number.isNaN(date.getTime())) return null;
   const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Bangkok',
      month: 'short',
      day: 'numeric',
      ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' as const } : {})
   }).formatToParts(date);
   const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
   return withTime ? `${get('month')} ${get('day')} ${get('hour')}:${get('minute')}` : `${get('month')} ${get('day')}`;
};
/** Bangkok time, "Nov 15 22:26". */
export const bkkShort = (iso: string | null | undefined): string => (iso ? (bkkParts(iso, true) ?? '—') : '—');
/** Bangkok date, "Nov 15". */
export const bkkDay = (iso: string | null | undefined): string => (iso ? (bkkParts(iso, false) ?? '—') : '—');

/** How long they held the loan: "39.1 hours" under a day, else "1.6 days". */
export const heldText = (hours: number | null | undefined): string => {
   if (hours == null || !Number.isFinite(hours) || hours < 0) return '—';
   if (hours < 24) return `${Number(hours.toFixed(1))} hours`;
   const days = Number((hours / 24).toFixed(1));
   return `${days} ${days === 1 ? 'day' : 'days'}`;
};

export type PaidMark = { icon: string; label: string; tone: 'good' | 'warn' | 'bad' | 'default' };
/** On time ✅, grace 🟡, late ⚠️, refunded ↩️, open ⏳. */
export const paidMark = (loan: Pick<HistoryLoan, 'refunded_at' | 'repaid_at' | 'on_time' | 'in_grace'>): PaidMark => {
   if (loan.refunded_at) return { icon: '↩️', label: 'refunded', tone: 'default' };
   if (!loan.repaid_at) return { icon: '⏳', label: 'open', tone: 'default' };
   if (loan.on_time) return { icon: '✅', label: 'on time', tone: 'good' };
   if (loan.in_grace) return { icon: '🟡', label: 'grace', tone: 'warn' };
   return { icon: '⚠️', label: 'late', tone: 'bad' };
};

const SOURCE_WORD: Record<string, string> = {
   step: 'step',
   spin: 'spin',
   repay: 'repaid',
   game: 'game',
   sure: 'sure path',
   bank: 'saved +$1',
   streak: 'streak',
   daily: 'daily spin'
};
const sourceWord = (source: string): string => SOURCE_WORD[source] ?? source.replace(/_/g, ' ');

/** limit_sure_events.reason of a +$1 won in the bakery game: not the old sure path. */
const BAKERY = 'bakery';
/** A plain raise needs no word; a +$1 that only went to the bank does (" banked"). */
const sureKind = (kind: string): string => (kind === 'bump' ? '' : ` ${kind.replace(/_/g, ' ')}`);

const claimTail = (claim: HistoryClaim | undefined): string =>
   !claim ? '' : claim.claimed_at ? ` (claimed ${bkkDay(claim.claimed_at)})` : ' (waiting to be claimed)';

/**
 * What a loan earned, one line each: "+$1 step (claimed Dec 6)", "spin +$0", "+$1 repaid (claimed Dec 6)",
 * "spin +$3 waiting, opens Dec 8 10:00", "grace: +$1 (half of $2)". A step or spin and its claim are one raise,
 * so the claim is folded into the step's line.
 */
export const earnedLines = (loan: HistoryLoan): string[] => {
   const lines: string[] = [];
   const claims = [...loan.claims];
   const takeClaim = (source: string): HistoryClaim | undefined => {
      const i = claims.findIndex((c) => c.source === source);
      return i >= 0 ? claims.splice(i, 1)[0] : undefined;
   };
   const p = loan.progression;
   if (loan.grace) {
      const paid = loan.grace.paid ?? 0;
      const half = loan.grace.would_step != null ? ` (half of ${money(loan.grace.would_step)})` : '';
      lines.push(paid > 0 ? `grace: ${plus(paid)}${half}${claimTail(takeClaim('step'))}` : `grace: nothing paid, half saved${half}`);
   } else if (p && p.kind === 'step') {
      const amount = p.from_limit != null && p.to_limit != null ? p.to_limit - p.from_limit : null;
      lines.push(`${plus(amount)} step${claimTail(takeClaim('step'))}`);
   }
   if (loan.spins.length) {
      for (const spin of loan.spins) {
         const amount =
            spin.from_limit != null && spin.to_limit != null ? spin.to_limit - spin.from_limit : (spin.drawn ?? 0) + (spin.bonus ?? 0);
         const bonus = spin.bonus ? ` (incl. +$${spin.bonus} saved)` : '';
         if (!spin.applied_at) {
            const opens = spin.unlocks_at ? `, opens ${bkkShort(spin.unlocks_at)}` : '';
            lines.push(`spin ${plus(amount)} waiting${opens}${spin.held_reason ? ` (${spin.held_reason})` : ''}`);
         } else {
            lines.push(`spin ${plus(amount)}${bonus}${amount > 0 ? claimTail(takeClaim('spin')) : ''}`);
         }
      }
   } else if (p && p.kind === 'spin') {
      const amount = p.from_limit != null && p.to_limit != null ? p.to_limit - p.from_limit : null;
      lines.push(`spin ${plus(amount)}${claimTail(takeClaim('spin'))}`);
   }
   for (const claim of claims) lines.push(`${plus(claim.amount)} ${sourceWord(claim.source)}${claimTail(claim)}`);
   // limit_budget_extras is the month-cap record of a raise written elsewhere too (a claim, a pace quest, the
   // team's audit row): folded into that line, shown on its own only when nothing else recorded the raise.
   for (const extra of loan.extras) {
      const recorded =
         loan.claims.some((c) => c.source === extra.kind) ||
         (extra.kind === 'quest' && loan.pace.length > 0) ||
         (extra.kind === 'admin' && loan.team.length > 0);
      if (recorded) continue;
      lines.push(
         extra.kind === 'admin'
            ? `${plus(extra.amount)} by the team`
            : `${plus(extra.amount)} ${sourceWord(extra.kind)} (counted in the month)`
      );
   }
   for (const row of loan.team) {
      const amount = row.amount != null && row.amount !== 0 ? ` ${row.amount > 0 ? '+' : '−'}${money(Math.abs(row.amount))}` : '';
      lines.push(`${eventLabel(row.kind)}${amount}${row.by ? ` by ${row.by}` : ''}${row.note ? ` (${row.note})` : ''}`);
   }
   for (const event of loan.sure) {
      const amount = event.amount ? ` ${plus(event.amount)}` : '';
      lines.push(
         event.reason === BAKERY
            ? `bakery game${sureKind(event.kind)}${amount}`
            : `sure path: ${event.kind.replace(/_/g, ' ')}${amount}${event.reason ? ` · ${event.reason}` : ''}`
      );
   }
   for (const quest of loan.pace) {
      lines.push(`pace ${quest.quest} ${plus(quest.bump)}${range(quest.limit_from, quest.limit_to)}`);
   }
   return lines;
};

const HOLD_WORD: Record<string, string> = {
   paused: 'growth paused',
   not_approved: 'not approved',
   not_deployed: 'new growth not switched on',
   failed: 'an error',
   team_checked: 'allowed by the team',
   held: 'held'
};

/**
 * Why a loan earned nothing, from public.admin_limit_history's why_nothing code. Only what the saved rows
 * and the loan show; anything the database did not save reads "unknown" (never a guess from today's numbers).
 */
export const whyNothingText = (
   loan: Pick<
      HistoryLoan,
      'why_nothing' | 'held_hours' | 'counts_from' | 'amount' | 'limit_when_requested' | 'limit_at_repayment' | 'decided_none'
   >,
   deployedAt?: string | null
): string | null => {
   const code = loan.why_nothing;
   if (!code) return null;
   switch (code) {
      case 'not_repaid':
         return 'not repaid yet';
      case 'refunded':
         return 'refunded: no growth';
      case 'before_deploy':
         return `old system${deployedAt ? ` (repaid before ${bkkShort(deployedAt)})` : ''}: any raise was not saved per loan`;
      case 'not_deployed':
         return 'nothing yet: new growth not switched on';
      case 'too_early':
         return loan.held_hours != null && loan.held_hours < 48
            ? 'nothing: under 48h'
            : `nothing: repaid before it counted (from ${bkkShort(loan.counts_from)})`;
      case 'late':
         return 'nothing: paid late';
      case 'not_full_limit': {
         const limit = loan.limit_when_requested ?? loan.limit_at_repayment;
         return `nothing: not the full limit (${money(loan.amount)} of ${money(limit)})`;
      }
      case 'unknown':
         return loan.decided_none ? 'nothing: reason unknown (growth ran, reason not saved)' : 'nothing: reason unknown';
      default:
         return `held: ${HOLD_WORD[code] ?? code.replace(/_/g, ' ')}`;
   }
};

/** "paused · resolved Dec 2 (applied)" for each hold row. */
export const holdLines = (loan: Pick<HistoryLoan, 'holds'>): string[] =>
   loan.holds.map(
      (h) =>
         `${HOLD_WORD[h.reason] ?? h.reason.replace(/_/g, ' ')}${h.detail ? ` (${h.detail})` : ''} · ${
            h.resolved_at ? `resolved ${bkkDay(h.resolved_at)}${h.result ? ` (${h.result})` : ''}` : 'still open'
         }`
   );

const EVENT_WORD: Record<string, string> = {
   claim_game: 'Game',
   claim_spin: 'Spin',
   claim_daily: 'Daily spin',
   claim_streak: 'Streak',
   claim_sure: 'Sure path',
   claim_step: 'Step',
   claim_bank: 'Saved +$1',
   claim_repay: 'Repaid',
   daily_spin: 'Daily spin',
   extra_game: 'Month cap room (game)',
   extra_admin: 'Month cap room (team)',
   extra_repay: 'Month cap room (repaid)',
   credit_limit_raised_manual: 'Raised by hand',
   credit_limit_reset_fast_repay: 'Reset (fast repay)',
   credit_limit_corrected: 'Limit corrected',
   limit_corrected: 'Limit corrected',
   credit_level_shift: 'Level shift',
   limit_ceiling_set: 'Top set'
};
export const eventLabel = (kind: string): string => {
   if (EVENT_WORD[kind]) return EVENT_WORD[kind];
   if (kind.startsWith('pace_')) return `Pace quest ${kind.slice(5)}`;
   if (kind.startsWith('sure_')) return `Sure path ${kind.slice(5).replace(/_/g, ' ')}`;
   if (kind.startsWith('claim_')) return kind.slice(6).replace(/_/g, ' ');
   return kind.replace(/_/g, ' ');
};

/** "Raised by hand +$1 ($15 → $16) · they paid early · by emma". Without the time (shown in its own column). */
export const eventText = (event: HistoryEvent): string => {
   const amount = event.amount != null && event.amount !== 0 ? ` ${event.amount > 0 ? '+' : '−'}${money(Math.abs(event.amount))}` : '';
   const bakery = event.kind.startsWith('sure_') && event.note === BAKERY;
   return [
      `${bakery ? `Bakery game${sureKind(event.kind.slice(5))}` : eventLabel(event.kind)}${amount}${range(event.from_limit, event.to_limit)}`,
      bakery ? null : event.note,
      event.by ? `by ${event.by}` : null
   ]
      .filter(Boolean)
      .join(' · ');
};

// ---- Pre-funding AI check (public.risk_verdicts) ----

export type CheckStatus = 'ok' | 'watch' | 'stop' | 'none';
export type RiskVerdictRow = {
   id: string;
   stage: string;
   loan_id: string | null;
   tracking_id: string | null;
   loan_amount: number | null;
   verdict: string;
   rule_verdict: string | null;
   checks: { key: string; title: string; status: CheckStatus; lines: string[] }[];
   ai: { verdict: string | null; summary: string; worries: string[]; ask_on_call: string[] } | null;
   model: string | null;
   created_at: string | null;
   by: string | null;
};

/** Said over a saved check whose request is no longer in their loans (deleted or removed): its words are from that day. */
export const OLD_CHECK = 'Old check: that request is gone. Their next request gets a new check by itself.';

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : []);

export const parseRiskVerdicts = (res: unknown): RiskVerdictRow[] =>
   (Array.isArray(res) ? res.filter(isObj) : [])
      .filter((v) => typeof v.id === 'string')
      .map((v) => ({
         id: v.id as string,
         stage: str(v.stage) ?? 'manual',
         loan_id: str(v.loan_id),
         tracking_id: str(v.tracking_id),
         loan_amount: num(v.loan_amount),
         verdict: str(v.verdict) ?? 'careful',
         rule_verdict: str(v.rule_verdict),
         checks: objs(v.checks).map((c) => ({
            key: str(c.key) ?? '',
            title: str(c.title) ?? str(c.key) ?? 'Check',
            status: (['ok', 'watch', 'stop', 'none'].includes(String(c.status)) ? c.status : 'none') as CheckStatus,
            lines: strings(c.lines)
         })),
         ai: isObj(v.ai)
            ? {
                 verdict: str(v.ai.verdict),
                 summary: str(v.ai.summary) ?? '',
                 worries: strings(v.ai.worries),
                 ask_on_call: strings(v.ai.ask_on_call)
              }
            : null,
         model: str(v.model),
         created_at: str(v.created_at),
         by: str(v.by)
      }));

export const VERDICT: Record<string, { icon: string; label: string; tone: 'good' | 'warn' | 'bad' }> = {
   go: { icon: '🟢', label: 'Go', tone: 'good' },
   careful: { icon: '🟡', label: 'Careful', tone: 'warn' },
   stop: { icon: '🔴', label: 'Stop', tone: 'bad' }
};
export const CHECK_ICON: Record<CheckStatus, string> = { ok: '✅', watch: '🟡', stop: '🔴', none: '⚪' };
export const STAGE_WORD: Record<string, string> = {
   pre_call: 'Before the call',
   pre_fund: 'Before funding',
   manual: 'Run again by hand'
};

/** Checks to show first: stop, then watch; the plain ✅ ones after. */
export const sortedChecks = (checks: RiskVerdictRow['checks']): RiskVerdictRow['checks'] => {
   const rank: Record<CheckStatus, number> = { stop: 0, watch: 1, none: 2, ok: 3 };
   return [...checks].sort((a, b) => rank[a.status] - rank[b.status]);
};

/** A check's lines as one text: some end with a full stop of their own. Pure. */
export const joinLines = (lines: readonly string[]): string => lines.map((l) => l.trim().replace(/\.+$/, '')).join('. ');
