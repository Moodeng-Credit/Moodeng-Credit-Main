// Admin "Income check" (/admin/income-checks, spec section 4): turns what the database RPCs return into what
// the page shows. Pure: no React, no Supabase. Everything is read defensively — the income questions are still
// changing (new cards, new options, new band edges), so an unknown key or option is shown as plain text and
// never throws. The page shows the STORED result as it is (group, tier, holds, flags, call lines); nothing
// here works out a placement again.
//
// Words: the stored `group` (g1..g5) is the borrower's TIER and is shown as "Tier N · NAME" with the admin
// label helper of the ladder row (tierLabel); the stored `tier` is the income BAND (b10 = ₱10–14k) and is
// shown as "band". An id the ladder does not know is shown as it is.
//
// RPCs: admin_income_checks / admin_income_check (20261129200000_income_intake.sql) and
// admin_income_check_people / admin_income_checks_for_user (20261130130000_admin_income_check_fields.sql).
import { LADDER_GROUPS, type LadderGroupId } from '@/app/admin/ladderTiers';

import { tierLabel } from '@/app/admin/user/LadderRow';
import { CARD_COPY, cardTitle, UI } from '@/app/screen/intake/copy';
import {
   backupOptions,
   BAND_IDS,
   type BandId,
   bandOfPhp,
   BANDS,
   CARD_IDS,
   fullList,
   type IntakeAnswers,
   type IntakeReads,
   isCardId,
   isPayrollCard,
   MONEYIN_SAVED_CARD_IDS,
   onMoneyIn,
   onPayroll,
   OPTIONS,
   paybackOptions,
   PAYROLL_SAVED_CARD_IDS,
   SAVED_CARD_IDS,
   visibleCards
} from '@/lib/intake/cards';
import { HOLD_LABEL } from '@/lib/intake/evaluate';

// ── Raw shapes (as the RPCs return them; every field may be missing) ────────────────────────────────────
export type RawListRow = {
   id?: unknown;
   user_id?: unknown;
   finished_at?: unknown;
   said?: unknown;
   shown_php?: unknown;
   tier?: unknown;
   group?: unknown;
   left_over?: unknown;
   holds?: unknown;
   flags?: unknown;
   outcome?: unknown;
   team_status?: unknown;
};
export type RawPeople = {
   id?: unknown;
   user_id?: unknown;
   username?: unknown;
   display_name?: unknown;
   loan_access_status?: unknown;
   work?: unknown;
   files_removed_at?: unknown;
   team_decided_by?: unknown;
   team_decided_at?: unknown;
   ai_summary?: unknown;
   ai_flags?: unknown;
   proof_holder?: unknown;
};
export type RawDetail = {
   id?: unknown;
   user_id?: unknown;
   name?: unknown;
   status?: unknown;
   finished_at?: unknown;
   intake?: unknown;
   reads?: unknown;
   result?: unknown;
   files?: unknown;
   team_decision?: unknown;
   team_reason?: unknown;
   auto_check?: unknown;
};

// ── Small readers ───────────────────────────────────────────────────────────────────────────────────────
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown): number | null => {
   const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
   return Number.isFinite(n) ? n : null;
};
const strList = (v: unknown): string[] =>
   Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : x == null ? '' : plain(x))).filter((x) => x !== '') : [];
/** Any value as one short line of plain text. */
export const plain = (v: unknown): string => {
   if (v == null) return '—';
   if (typeof v === 'string') return v;
   if (typeof v === 'number' || typeof v === 'boolean') return String(v);
   try {
      const s = JSON.stringify(v);
      return s.length > 300 ? `${s.slice(0, 300)}…` : s;
   } catch {
      return String(v);
   }
};
const isBand = (v: unknown): v is BandId => typeof v === 'string' && (BAND_IDS as readonly string[]).includes(v);
const bandShort = (v: unknown): string | null => (isBand(v) ? BANDS[v].short : str(v));
const isGroup = (v: unknown): v is LadderGroupId => typeof v === 'string' && Object.prototype.hasOwnProperty.call(LADDER_GROUPS, v);
/** g3 → "Tier 3 · CORE" (the ladder row's admin label). Anything else is shown as it is; nothing = null. */
export const groupTierLabel = (v: unknown): string | null => (isGroup(v) ? tierLabel(v) : str(v));

export const peso = (n: number) => `${n < 0 ? '−' : ''}₱${Math.abs(Math.round(n)).toLocaleString('en-US')}`;

const TZ = 'Asia/Bangkok';
const dayKey = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: TZ });
/** "Today 14:05" / "Yesterday 09:10" / "28 Nov 16:40", Bangkok time. "—" when unknown. */
export const bkkWhen = (iso: unknown, now = Date.now()): string => {
   const ms = typeof iso === 'string' ? Date.parse(iso) : NaN;
   if (!Number.isFinite(ms)) return '—';
   const time = new Date(ms).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
   if (dayKey(ms) === dayKey(now)) return `Today ${time}`;
   if (dayKey(ms) === dayKey(now - 86_400_000)) return `Yesterday ${time}`;
   return `${new Date(ms).toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' })} ${time}`;
};

const optionLabel = (list: readonly { id: string; label: { en: string } }[], v: unknown): string =>
   typeof v === 'string' ? (list.find((o) => o.id === v)?.label.en ?? v) : plain(v);

// ── Labels ──────────────────────────────────────────────────────────────────────────────────────────────
export const WORK_LABEL: Record<string, string> = {
   job: 'Has a job',
   sell: 'Sells or freelances',
   family: 'Money from family',
   student: 'Student',
   none: 'Nothing right now'
};
export const workLabel = (v: unknown) => (typeof v === 'string' ? (WORK_LABEL[v] ?? v) : null);

const NOT_YET_LABEL: Record<string, string> = {
   student: 'student, no income of their own',
   nothing: 'nothing coming in right now',
   allowance: 'an allowance from parents',
   relatives_irregular: 'occasional help from relatives'
};
export const holdLabel = (code: string) => (HOLD_LABEL as Record<string, string>)[code] ?? code;
const TEAM_LABEL: Record<string, string> = { good: 'Good fit', not_fit: 'Not a fit', pending: 'Not decided' };
export const teamLabel = (v: string) => TEAM_LABEL[v] ?? v;

export type Tone = '' | 'good' | 'warn' | 'bad' | 'grey';
export type StatusKey = 'needs' | 'held' | 'passed' | 'notyet' | 'other';
/** The pill: what the rules said, and the team's decision once there is one. */
export const statusOf = (outcome: string | null, team: string): { key: StatusKey; label: string; tone: Tone } => {
   const decided = team !== 'pending';
   if (outcome === 'held') {
      if (!decided) return { key: 'needs', label: 'Needs a person', tone: 'warn' };
      return { key: 'held', label: `Held · ${teamLabel(team)}`, tone: team === 'good' ? 'good' : team === 'not_fit' ? 'bad' : '' };
   }
   if (outcome === 'result') {
      if (team === 'not_fit') return { key: 'passed', label: 'Passed · Not a fit', tone: 'bad' };
      return { key: 'passed', label: decided ? `Passed · ${teamLabel(team)}` : 'Passed', tone: team === 'good' ? 'good' : '' };
   }
   if (outcome === 'not_yet') return { key: 'notyet', label: decided ? `Not yet · ${teamLabel(team)}` : 'Not yet', tone: 'grey' };
   return { key: 'other', label: outcome ? outcome : 'No result', tone: 'grey' };
};

/** "@handle", else the display name, else a short account id. Never the phone or the email. */
export const handleOf = (p: RawPeople | undefined, userId: string | null, id: string): string => {
   const u = str(p?.username);
   if (u) return `@${u.replace(/^@/, '')}`;
   const d = str(p?.display_name);
   if (d) return d;
   if (userId) return `Account ${userId.slice(0, 8)}`;
   return `No account yet · ${id.slice(0, 8)}`;
};

// ── The list ────────────────────────────────────────────────────────────────────────────────────────────
export type IncomeCheckRow = {
   id: string;
   userId: string | null;
   handle: string;
   work: string | null;
   finishedAt: string | null;
   said: string | null;
   saidLabel: string | null;
   shownPhp: number | null;
   /** The band the proof shows differs from the band they said. */
   mismatch: boolean;
   /** The income band, short ("₱10–14k"). */
   tier: string | null;
   /** The stored id (g1..g5). */
   group: string | null;
   /** "Tier 2 · STARTER". */
   groupLabel: string | null;
   leftOver: number | null;
   holds: string[];
   flags: string[];
   outcome: string | null;
   team: string;
   status: { key: StatusKey; label: string; tone: Tone };
};

export const mismatchOf = (said: unknown, shownPhp: number | null) =>
   isBand(said) && shownPhp != null && shownPhp > 0 && bandOfPhp(shownPhp) !== said;

export const toListRow = (r: RawListRow, people?: RawPeople): IncomeCheckRow | null => {
   const id = str(r.id);
   if (!id) return null;
   const userId = str(r.user_id) ?? str(people?.user_id);
   const outcome = str(r.outcome);
   const team = str(r.team_status) ?? 'pending';
   const shownPhp = num(r.shown_php);
   return {
      id,
      userId,
      handle: handleOf(people, userId, id),
      work: workLabel(people?.work),
      finishedAt: str(r.finished_at),
      said: str(r.said),
      saidLabel: bandShort(r.said),
      shownPhp,
      mismatch: mismatchOf(r.said, shownPhp),
      tier: bandShort(r.tier),
      group: str(r.group),
      groupLabel: groupTierLabel(r.group),
      leftOver: num(r.left_over),
      holds: strList(r.holds),
      flags: strList(r.flags),
      outcome,
      team,
      status: statusOf(outcome, team)
   };
};

/** Rows from the RPC (any order the server chose is kept: needs-a-person first, then newest). */
export const toListRows = (rows: unknown, people: unknown): IncomeCheckRow[] => {
   const byId = new Map<string, RawPeople>();
   if (Array.isArray(people)) for (const p of people) if (isObj(p) && str(p.id)) byId.set(p.id as string, p as RawPeople);
   if (!Array.isArray(rows)) return [];
   return rows.flatMap((r) => {
      if (!isObj(r)) return [];
      const row = toListRow(r as RawListRow, byId.get(str(r.id) ?? ''));
      return row ? [row] : [];
   });
};

export type FilterKey = 'all' | 'needs' | 'held' | 'passed' | 'notyet';
export const FILTERS: Array<[FilterKey, string]> = [
   ['all', 'All'],
   ['needs', 'Needs a person'],
   ['held', 'Held'],
   ['passed', 'Passed'],
   ['notyet', 'Not yet']
];
export const inFilter = (row: IncomeCheckRow, f: FilterKey) =>
   f === 'all' ||
   (f === 'needs' && row.status.key === 'needs') ||
   (f === 'held' && row.outcome === 'held') ||
   (f === 'passed' && row.outcome === 'result') ||
   (f === 'notyet' && row.outcome === 'not_yet');
export const filterCounts = (rows: IncomeCheckRow[]): Record<FilterKey, number> => {
   const out: Record<FilterKey, number> = { all: 0, needs: 0, held: 0, passed: 0, notyet: 0 };
   for (const r of rows) for (const [k] of FILTERS) if (inFilter(r, k)) out[k] += 1;
   return out;
};

// ── One applicant ───────────────────────────────────────────────────────────────────────────────────────
export type AnswerLine = { card: string; title: string; value: string; note?: string };
export type DocView = {
   path: string;
   name: string;
   mime: string;
   kind: string;
   kindLabel: string;
   isImage: boolean;
   /** What the AI read, line by line. */
   lines: string[];
   /** Short tags: confidence-like states and the read's warnings. */
   tags: Array<{ t: string; tone: Tone }>;
   unreadable: boolean;
   halfMonth: boolean;
};
export type IncomeCheckDetail = {
   id: string;
   userId: string | null;
   handle: string;
   typedName: string | null;
   work: string | null;
   finishedAt: string | null;
   status: { key: StatusKey; label: string; tone: Tone };
   outcome: string | null;
   verdict: string;
   callLines: string[];
   moneyIn: { php: number | null; said: boolean; note: string };
   costs: { php: number | null; note: string };
   left: { php: number | null; tone: Tone; note: string };
   saidVsShown: string;
   mismatch: boolean;
   why: string;
   rule: string;
   helpCard: string | null;
   holds: Array<{ code: string; label: string }>;
   flags: string[];
   placement: Array<[string, string]>;
   answers: AnswerLine[];
   docs: DocView[];
   filesRemoved: string | null;
   gambling: Array<[string, string]> | null;
   gamblingShare: number | null;
   nameLine: string | null;
   story: { summary: string | null; flags: string[] };
   team: { label: string; reason: string | null; by: string | null; at: string | null; autoCheck: string | null };
};

const SMALL_LEFT = 4000;
const KNOWN_RESULT_KEYS = new Set([
   'said',
   'shown',
   'shownPhp',
   'tier',
   'group',
   'start',
   'mode',
   'holds',
   'flags',
   'leftOverPhp',
   'leftOverSum',
   'callLines',
   'outcome',
   'notYetReason',
   'mismatch',
   'appCard',
   'at'
]);

const asAnswers = (v: unknown): IntakeAnswers => (isObj(v) ? (v as IntakeAnswers) : {});
const asReads = (v: unknown): IntakeReads => (isObj(v) ? (v as IntakeReads) : {});

/** The proof card's noun for this person (team wording). */
const proofNoun = (work: unknown) => (work === 'job' ? 'payslip' : work === 'family' ? 'history' : 'proof');

const isHalfMonth = (r: Obj) => r.doc_type === 'payslip' && typeof r.period_days === 'number' && r.period_days >= 13 && r.period_days <= 16;

const READ_STATUS: Record<string, string> = {
   unreadable: 'Could not read it',
   timeout: 'The AI read did not finish in time',
   failed: 'The AI read failed'
};
const KNOWN_READ_KEYS = new Set([
   'path',
   'status',
   'readable',
   'doc_type',
   'monthly_php',
   'period_days',
   'shown_days',
   'currency',
   'warnings',
   'monthly_in',
   'betting',
   'senders',
   'regular',
   'amount_due',
   'due_date',
   'months_late'
]);
const DOC_TYPE: Record<string, string> = {
   payslip: 'Payslip',
   bank_statement: 'Bank statement',
   ewallet: 'E-wallet history',
   gcash: 'GCash history',
   bill: 'Bill',
   earnings: 'Earnings screen'
};

/** What the AI read from one upload, as plain lines (spec 4: figures, half-month, unreadable). */
export const readLines = (
   raw: unknown,
   card: string
): { lines: string[]; tags: Array<{ t: string; tone: Tone }>; unreadable: boolean; half: boolean } => {
   const lines: string[] = [];
   const tags: Array<{ t: string; tone: Tone }> = [];
   if (!isObj(raw)) return { lines: ['No AI read saved for this file'], tags, unreadable: false, half: false };
   const r = raw;
   const status = str(r.status);
   const readable = r.readable === true && (status === 'read' || status == null);
   if (!readable) {
      lines.push(READ_STATUS[status ?? ''] ?? (status ? `Read: ${status}` : 'Could not read it'));
      tags.push({ t: 'Not read', tone: 'bad' });
   }
   const docType = str(r.doc_type);
   if (docType) lines.push(`Looks like: ${DOC_TYPE[docType] ?? docType}`);
   const monthly = num(r.monthly_php);
   const half = readable && isHalfMonth(r) && monthly != null;
   const currency = str(r.currency);
   if (card !== 'bill') {
      if (monthly != null) {
         lines.push(
            half
               ? `Half a month (${r.period_days as number} days) → about ${peso(monthly)} a month (doubled)`
               : `→ ${peso(monthly)} a month`
         );
      } else if (readable) {
         lines.push(currency && currency.toUpperCase() !== 'PHP' ? `Amount is in ${currency}: not turned into pesos` : 'No monthly figure');
      }
      const covers = num(r.shown_days) ?? num(r.period_days);
      if (!half && covers != null) lines.push(`Covers ${covers} days`);
      const moneyIn = num(r.monthly_in);
      if (moneyIn != null && moneyIn !== monthly) lines.push(`Money in: ${peso(moneyIn)} a month`);
      if (isObj(r.betting) && num(r.betting.count)) {
         lines.push(`Betting: ${peso(num(r.betting.total_php) ?? 0)} in ${num(r.betting.count)} payments`);
         tags.push({ t: 'Betting seen', tone: 'warn' });
      }
      if (r.regular === true) lines.push('Comes regularly');
      if (r.regular === false) lines.push('Not regular');
      if (Array.isArray(r.senders) && r.senders.length) {
         const s = r.senders
            .filter(isObj)
            .map((x) => `${str(x.label) ?? 'someone'}${num(x.months) != null ? ` (${num(x.months)} mo)` : ''}`)
            .join(', ');
         if (s) lines.push(`Senders: ${s}`);
      }
   } else {
      const due = num(r.amount_due);
      if (due != null) lines.push(`Amount due ${peso(due)}`);
      if (str(r.due_date)) lines.push(`Due ${r.due_date as string}`);
      const late = num(r.months_late);
      if (late != null) {
         lines.push(late > 0 ? `${late} month${late === 1 ? '' : 's'} unpaid` : 'Nothing unpaid');
         if (late > 2) tags.push({ t: 'More than 2 months late', tone: 'bad' });
         else if (late > 0) tags.push({ t: 'A little late', tone: 'warn' });
      }
   }
   if (currency && currency.toUpperCase() !== 'PHP' && monthly == null && card === 'bill') lines.push(`Currency: ${currency}`);
   if (half) tags.push({ t: 'Half-month payslip', tone: 'warn' });
   for (const w of strList(r.warnings)) tags.push({ t: w, tone: 'warn' });
   // Keys added later by the reader: shown as they are.
   for (const [k, v] of Object.entries(r)) if (!KNOWN_READ_KEYS.has(k) && v != null) lines.push(`${k}: ${plain(v)}`);
   return { lines, tags, unreadable: !readable, half };
};

const KIND_LABEL: Record<string, string> = {
   proof: 'Proof of income',
   history: 'Money-in history',
   bill: 'Bill',
   gcash: 'GCash, last 30 days'
};
const KIND_CARD: Record<string, string> = { proof: 'proof', history: 'proof', bill: 'bill', gcash: 'gcash' };

export const docViews = (files: unknown, readsRaw: unknown): DocView[] => {
   if (!Array.isArray(files)) return [];
   const reads = isObj(readsRaw) ? readsRaw : {};
   const readList = Object.entries(reads).filter(([, v]) => isObj(v)) as Array<[string, Obj]>;
   const seenCard = new Set<string>();
   return files.flatMap((f) => {
      if (!isObj(f) || !str(f.path)) return [];
      const path = f.path as string;
      const kind = str(f.kind) ?? 'proof';
      const mine = readList.find(([, r]) => r.path === path);
      const card = mine?.[0] ?? KIND_CARD[kind] ?? kind;
      const mime = str(f.mime) ?? '';
      let lines: string[];
      let tags: Array<{ t: string; tone: Tone }> = [];
      let unreadable = false;
      let half = false;
      if (mine) {
         ({ lines, tags, unreadable, half } = readLines(mine[1], card === 'extra' ? 'proof' : card));
      } else if (seenCard.has(card) || readList.some(([k]) => k === card)) {
         lines = ['Read together with the first file of this step'];
      } else {
         lines = ['No AI read saved for this file'];
      }
      seenCard.add(card);
      return [
         {
            path,
            name: str(f.name) ?? path.split('/').pop() ?? 'file',
            mime,
            kind,
            kindLabel: card === 'extra' ? 'The other account (help us understand)' : (KIND_LABEL[kind] ?? kind),
            isImage: mime.startsWith('image/'),
            lines,
            tags,
            unreadable,
            halfMonth: half
         }
      ];
   });
};

const filesCount = (v: unknown) => {
   if (!isObj(v)) return plain(v);
   if (v.skipped === true) return 'Skipped (could not add a file)';
   const n = Array.isArray(v.files) ? v.files.length : 0;
   return `${n} file${n === 1 ? '' : 's'} sent`;
};
/** FULL LIST: hours a day as the chip said it (4 = "4 or less", 12 = "12 or more"). */
const hoursText = (n: number) => (n === 4 ? '4 hours or less' : n === 12 ? '12 hours or more' : `${n} hours`);
/** FULL LIST: the GScore they gave (a number, or "I don't know"); nothing when the card did not ask it. */
const gscoreText = (x: Obj) => (!('gscore' in x) ? '' : num(x.gscore) != null ? ` · GScore ${num(x.gscore)}` : x.gscore === null ? ' · GScore: doesn’t know' : '');
const yesNoLate = (v: unknown) => (v === 'yes' ? 'a payment is late' : v === 'no' ? 'on time' : plain(v));

/** One answer as plain words. Unknown shapes come back as plain text. */
export const answerValue = (card: string, v: unknown, a: IntakeAnswers, appCard: string | null, reads: IntakeReads = {}): string => {
   try {
      const x = isObj(v) ? v : ({} as Obj);
      switch (card) {
         case 'work':
            return optionLabel(OPTIONS.work, v);
         case 'famwho':
            return optionLabel(OPTIONS.famwho, v);
         case 'famoften':
            return optionLabel(OPTIONS.famoften, v);
         case 'famwhen':
            return optionLabel(OPTIONS.famwhen, v);
         case 'payday':
            return optionLabel(OPTIONS.payday, v);
         case 'worktime':
            return `${optionLabel(OPTIONS.worktime, x.type)}${num(x.days) != null ? ` · ${num(x.days)} days a week` : ''}${num(x.hours) != null ? ` · ${hoursText(num(x.hours) as number)} a day` : ''}`;
         // FULL LIST (signup_full_list): how long in this job, lending apps used before.
         case 'jobstart':
            return optionLabel(OPTIONS.jobstart, v);
         case 'apphist':
            if (x.used === 'no') return 'Never borrowed from a lending app';
            return `Borrowed from a lending app before · why not there now: ${optionLabel(OPTIONS.apphistwhy, x.why)}${gscoreText(x)}`;
         case 'sales':
            return num(v) != null ? `${peso(num(v) as number)} a month in sales` : plain(v);
         case 'band':
            return isBand(v) ? `${BANDS[v].label.en} a month` : plain(v);
         case 'side':
            if (x.has === 'no') return 'No';
            return `Yes: ${(Array.isArray(x.from) ? x.from : []).map((f) => optionLabel(OPTIONS.sidefrom, f)).join(', ') || '—'}${num(x.amount) != null ? `, about ${peso(num(x.amount) as number)} a month` : ''}`;
         case 'proof':
         case 'bill':
         case 'gcash':
            return filesCount(v);
         // SIGN-UP PAYROLL PATH (signup_payroll_path): the job, how they get paid, "Your pay", money to family.
         case 'jobkind':
            return `${optionLabel(OPTIONS.jobkind, x.v)} · ${str(x.company) ? (x.company as string) : '—'}`;
         case 'payroute': {
            const days = Array.isArray(x.days) ? (x.days as number[]).map((d) => (d === 31 ? 'last day' : String(d))).join(', ') : '';
            const into = x.where === 'bank' ? (str(x.account) ? (x.account as string) : 'a bank') : x.where === 'gcash' ? 'GCash' : x.where === 'maya' ? 'Maya' : 'cash';
            return `${num(x.amount) != null ? peso(num(x.amount) as number) : '—'} ${plain(x.when)}${days ? ` (${days})` : ''} into ${into} · from ${str(x.from) ? (x.from as string) : '—'}${str(x.was) ? ` · named ${x.was as string} first` : ''}`;
         }
         // "Who pays you?" and a client abroad's own card.
         case 'payer':
            return optionLabel(OPTIONS.payer, v);
         case 'abroad': {
            const days = Array.isArray(x.days) ? (x.days as number[]).map((d) => (d === 31 ? 'last day' : String(d))).join(', ') : '';
            const into =
               x.where === 'bank'
                  ? str(x.account)
                     ? (x.account as string)
                     : 'a bank'
                  : x.where === 'gcash'
                    ? 'GCash'
                    : x.where === 'maya'
                      ? 'Maya'
                      : 'cash';
            return `${optionLabel(OPTIONS.abroadvia, x.via)} from ${str(x.client) ? (x.client as string) : '—'} · ${num(x.amount) != null ? peso(num(x.amount) as number) : '—'} ${plain(x.when)}${days ? ` (${days})` : ''}, taken out to ${into}`;
         }
         case 'paymatch':
            return x.v === 'ok' ? 'Saw their pay found' : x.v === 'anyway' ? 'Pay not seen: went on anyway' : plain(v);
         case 'famsend':
            return x.has === 'no' ? 'No' : num(x.amount) != null ? `${peso(num(x.amount) as number)} a month` : plain(v);
         // Sellers and family money on the path: where the money comes in, and who sends it.
         case 'lands':
            return optionLabel(OPTIONS.lands, v);
         case 'famname':
            return plain(v);
         case 'mismatch':
         case 'mismatch2':
            return [
               optionLabel(OPTIONS.mismatch, x.v),
               num(x.kept) != null ? `keeps about ${peso(num(x.kept) as number)}` : null,
               Array.isArray(x.files) ? `${x.files.length} more file${x.files.length === 1 ? '' : 's'}` : null
            ]
               .filter(Boolean)
               .join(' · ');
         case 'rent':
            if (x.mode === 'none') return 'Doesn’t pay rent';
            return `${num(x.amount) != null ? peso(num(x.amount) as number) : '—'} a month${x.mode === 'share' ? ' · shares it' : x.mode === 'pay' ? '' : ` · ${plain(x.mode)}`}`;
         case 'bills':
            if (x.none === true) return 'No bills';
            return num(x.amount) != null ? `${peso(num(x.amount) as number)} a month` : plain(v);
         case 'billsby':
            return `${optionLabel(OPTIONS.billsby, x.who)}${str(x.other) ? ` · ${x.other as string}` : ''}`;
         case 'late':
            return `${optionLabel(OPTIONS.late, x.v)}${num(x.amount) != null ? ` · ${peso(num(x.amount) as number)}` : ''}`;
         case 'debts':
            if (x.has === 'no') return 'No one';
            return `${(Array.isArray(x.who) ? x.who : []).map((w) => optionLabel(OPTIONS.owe, w)).join(', ') || '—'}${num(x.monthly) != null ? ` · ${peso(num(x.monthly) as number)} a month` : ''} · ${yesNoLate(x.late)}`;
         case 'appdebt': {
            const list =
               appCard === 'rich'
                  ? OPTIONS.appwhyRich
                  : appCard === 'standard'
                    ? OPTIONS.appwhy
                    : [...OPTIONS.appwhyRich, ...OPTIONS.appwhy];
            return `Still owes ${num(x.total) != null ? peso(num(x.total) as number) : '—'} in total · ${appCard === 'rich' ? 'why add Moodeng' : 'why not borrow there again'}: ${optionLabel(list, x.why)}${gscoreText(x)}`;
         }
         case 'g1':
            return optionLabel(OPTIONS.g1, v);
         case 'g2':
            return optionLabel(OPTIONS.g2, v);
         case 'people':
            return optionLabel(OPTIONS.people, v);
         case 'purpose':
            return [
               optionLabel(OPTIONS.purpose, x.v),
               x.forWho ? optionLabel(OPTIONS.forwho, x.forWho) : null,
               str(x.other) ? `“${x.other as string}”` : null
            ]
               .filter(Boolean)
               .join(' · ');
         case 'payback':
            return optionLabel(paybackOptions(a, reads), v);
         case 'backup':
            return optionLabel(backupOptions(a), v);
         default:
            return plain(v);
      }
   } catch {
      return plain(v);
   }
};

const titleOf = (card: string, a: IntakeAnswers, reads: IntakeReads, appCard: string | null): string => {
   // FULL LIST: "How long in this job?" is a saved answer too (its plain title, no ** marks).
   if (card === 'jobstart') return a.work === 'sell' ? 'How long have you sold?' : 'How long in this job?';
   // PAYROLL PATH: the plain titles (the history card's own title there names a day counted from today).
   if (isPayrollCard(card) || (card === 'gcash' && (onPayroll(a, reads) || onMoneyIn(a, reads)))) return CARD_COPY[card as keyof typeof CARD_COPY].title.en;
   if (card === 'lands') return cardTitle('lands', a, 'en', reads).replace(/\*\*/g, '');
   if (!isCardId(card)) return card;
   if (card === 'appdebt' && appCard) return appCard === 'rich' ? UI.appTitleRich.en : CARD_COPY.appdebt.title.en;
   try {
      return cardTitle(card, a, 'en', reads);
   } catch {
      return CARD_COPY[card]?.title.en ?? card;
   }
};

/**
 * The cards on their final route (the server only counts answers there). Null when it can't be worked out
 * (answers of a shape the card list doesn't know yet): then every answer is shown as counted.
 */
export const routeCards = (a: IntakeAnswers, reads: IntakeReads): Set<string> | null => {
   try {
      return new Set(visibleCards(a, reads).map((c) => c.id));
   } catch {
      return null;
   }
};
/** Only the answers on their final route (unknown future cards are kept). */
const onRoute = (a: IntakeAnswers, route: Set<string> | null): IntakeAnswers => {
   if (!route) return a;
   return Object.fromEntries(Object.entries(a).filter(([k]) => !isCardId(k) || route.has(k))) as IntakeAnswers;
};
export const OFF_ROUTE_NOTE = 'Left behind: not on their final route, not counted';

/** Every answer in card order, then any card the page does not know yet. */
export const answerLines = (intake: unknown, readsRaw: unknown, appCard: string | null): AnswerLine[] => {
   const a = asAnswers(intake);
   const reads = asReads(readsRaw);
   const route = routeCards(a, reads);
   const keys = Object.keys(a);
   // FULL LIST: in the order they were asked then (with "How long in this job?", the bill after the loan's reason).
   // PAYROLL PATH: the job, the pay card, "Your pay" and money to family in the order asked.
   const payroll = onPayroll(a, reads);
   const ids: readonly string[] = payroll
      ? PAYROLL_SAVED_CARD_IDS.flatMap((c) => (c === 'abroad' ? [c, 'payday', 'band'] : [c]))
      : onMoneyIn(a, reads)
        ? MONEYIN_SAVED_CARD_IDS
        : fullList(reads)
        ? SAVED_CARD_IDS
        : CARD_IDS;
   const order = [...ids.filter((c) => keys.includes(c)), ...keys.filter((k) => !ids.includes(k))];
   return order
      .filter((card) => (a as Obj)[card] !== undefined && (a as Obj)[card] !== null)
      .map((card) => {
         const line: AnswerLine = { card, title: titleOf(card, a, reads, appCard), value: answerValue(card, (a as Obj)[card], a, appCard, reads) };
         if (card === 'appdebt')
            line.note =
               appCard === 'rich'
                  ? 'Asked the ₱20k+ version (“Other lending apps”)'
                  : appCard === 'standard'
                    ? 'Asked the standard version'
                    : undefined;
         if (route && isCardId(card) && !route.has(card)) line.note = OFF_ROUTE_NOTE;
         // PAYROLL PATH: never asked, worked out from "How do you get paid?".
         if (payroll && card === 'payday') line.note = 'Worked out from how they get paid';
         // The band: the take-home they said, scaled by the payslip's counted pay over its take-home once a payslip is
         // read (cards.ts payrollAnswers); a payslip read only later on the server can leave the take-home band here.
         if (payroll && card === 'band') line.note = 'Worked out from how they get paid (take-home, scaled by the payslip when read)';
         return line;
      });
};

const rentOf = (a: IntakeAnswers) => (a.rent ? (a.rent.mode === 'none' ? 0 : (num(a.rent.amount) ?? 0)) : null);
const billsOf = (a: IntakeAnswers) => (a.bills ? (a.bills.none ? 0 : (num(a.bills.amount) ?? 0)) : null);
const debtOf = (a: IntakeAnswers) => (a.debts?.has === 'yes' ? (num(a.debts.monthly) ?? 0) : 0);

const NAME_WORD = /[^\p{L}]+/u;
/** The name read on the income proof, against the name they typed (and the account's name). */
export const nameMatch = (holder: string | null, names: Array<string | null>): string | null => {
   if (!holder) return null;
   const words = (s: string) =>
      s
         .toLowerCase()
         .split(NAME_WORD)
         .filter((w) => w.length > 1);
   const h = new Set(words(holder));
   const theirs = names.filter((n): n is string => Boolean(n));
   if (!theirs.length) return `Name on the proof: ${holder}`;
   // Every word of a name they gave must be on the proof; a shared first name alone is only "partly".
   const full = theirs.some((n) => words(n).length > 0 && words(n).every((w) => h.has(w)));
   const some = theirs.some((n) => words(n).some((w) => h.has(w)));
   return `Name on the proof: ${holder} · ${full ? 'matches the name they gave' : some ? 'only partly matches the name they gave' : 'does not match the name they gave'}`;
};

export const toDetail = (raw: unknown, people?: unknown, now = Date.now()): IncomeCheckDetail | null => {
   if (!isObj(raw) || !str(raw.id)) return null;
   const d = raw as RawDetail;
   const p = (Array.isArray(people) ? people.find((x) => isObj(x) && x.id === d.id) : isObj(people) ? people : undefined) as
      | RawPeople
      | undefined;
   const id = d.id as string;
   const userId = str(d.user_id);
   const a = asAnswers(d.intake);
   const reads = asReads(d.reads);
   const res: Obj = isObj(d.result) ? d.result : {};
   const outcome = str(res.outcome);
   const team = str(d.team_decision) ?? 'pending';
   const status = statusOf(outcome, team);
   const said = res.said ?? a.band ?? null;
   const saidLabel = bandShort(said);
   const shownPhp = num(res.shownPhp);
   const bandLabel = bandShort(res.tier);
   const group = groupTierLabel(res.group);
   const start = num(res.start);
   const holds = strList(res.holds).map((code) => ({ code, label: holdLabel(code) }));
   const flags = strList(res.flags);
   const appCard = str(res.appCard);
   const noun = proofNoun(a.work);
   const mmRaw = isObj(res.mismatch) ? res.mismatch : null;
   // "The proof is right" on the help-us-understand card: they agree with the proof, no said-vs-shown flag (spec 3.8).
   const agreed = (mmRaw?.again ?? mmRaw?.answer) === 'proof_right';
   const bandsDiffer = mismatchOf(said, shownPhp);
   const mismatch = bandsDiffer && !agreed;
   const matchWords = mismatch ? ' ≠ mismatch' : bandsDiffer ? ' · they said the proof is right' : ' · matches';
   const counted = onRoute(a, routeCards(a, reads));

   // Three numbers
   const mid = isBand(said) ? BANDS[said].mid : null;
   const moneyIn =
      shownPhp != null
         ? {
              php: shownPhp,
              said: false,
              note: saidLabel ? `said ${saidLabel}${matchWords}` : `from the ${noun}`
           }
         : {
              php: outcome === 'not_yet' ? null : mid,
              said: mid != null && outcome !== 'not_yet',
              note:
                 outcome === 'not_yet'
                    ? 'no income of their own'
                    : saidLabel
                      ? `said ${saidLabel}, middle of it · ${noun} not read`
                      : 'not asked'
           };
   const rent = rentOf(counted);
   const bills = billsOf(counted);
   const debt = debtOf(counted);
   const costsPhp = rent != null || bills != null ? (rent ?? 0) + (bills ?? 0) + debt : null;
   const costNote =
      costsPhp == null
         ? debt
            ? `debts ${peso(debt)} · rent and bills not asked`
            : 'not asked'
         : [rent ? `rent ${peso(rent)}` : '', bills ? `bills ${peso(bills)}` : '', debt ? `debts ${peso(debt)}` : '']
              .filter(Boolean)
              .join(' + ') || 'nothing to pay';
   const leftPhp = num(res.leftOverPhp);
   // SIGN-UP FULL LIST: the sum behind it (evaluate.ts leftOverSum); with a payslip the costs come off its net pay.
   const sum = isObj(res.leftOverSum) ? res.leftOverSum : null;
   const offWhat = sum && num(sum.payPhp) != null ? ` · off ${sum.net === true ? 'net pay' : 'income'} ${peso(num(sum.payPhp) as number)}` : '';
   const leftTone: Tone = leftPhp == null ? '' : leftPhp <= 0 ? 'bad' : leftPhp < SMALL_LEFT ? 'warn' : '';

   // Sentences
   const notYet = NOT_YET_LABEL[str(res.notYetReason) ?? ''] ?? 'no income yet';
   const placeWords = group
      ? `${group}${bandLabel ? ` (band ${bandLabel})` : ''}${start != null ? `, first loan $${start}` : ''}`
      : 'no tier';
   let verdict =
      outcome === 'not_yet'
         ? `Not yet: ${notYet}.`
         : outcome === 'held'
           ? `Held for a person: ${holds.map((h) => h.label).join('; ') || 'no reason saved'}.`
           : outcome === 'result'
             ? `Rules placed them in ${placeWords}.`
             : outcome
               ? `Result: ${outcome}.`
               : 'No result saved yet.';
   if (team !== 'pending') verdict += ` Team: ${teamLabel(team)}.`;
   const saidVsShown =
      outcome === 'not_yet'
         ? 'No income of their own'
         : `Said ${saidLabel ?? '—'} → ${noun} ${shownPhp != null ? `shows ${peso(shownPhp)}` : 'not read'}${shownPhp != null && saidLabel ? matchWords : ''}`;
   const why =
      outcome === 'not_yet'
         ? `${workLabel(a.work) ?? 'No work'}, ${notYet} → not yet.`
         : `${saidVsShown} → band ${bandLabel ?? '—'} → ${group ?? 'no tier'}.${outcome === 'held' && holds.length ? ` Then held: ${holds.map((h) => h.label.toLowerCase()).join('; ')}.` : ''}`;
   const rule =
      outcome === 'not_yet'
         ? 'Students, people with nothing coming in, allowances and irregular help from relatives wait for now.'
         : 'Tier is the lower of what they said and what the proof shows; unproven income never raises it. Any hold → a person decides.';
   const mm = mmRaw;
   const mmAnswer = (v: unknown) => (v ? `“${optionLabel(OPTIONS.mismatch, v)}”` : '—');
   const helpCard = mm
      ? `Help us understand: said ${num(mm.saidPhp) != null ? `${peso(num(mm.saidPhp) as number)}+` : '—'}, proof ${num(mm.shownPhp) != null ? peso(num(mm.shownPhp) as number) : 'no figure'} → ${mmAnswer(mm.answer)}${mm.again ? `, then ${mmAnswer(mm.again)}` : ''}${num(mm.keptPhp) != null ? ` (keeps ${peso(num(mm.keptPhp) as number)})` : ''}`
      : null;

   // Placement, as stored
   const placement: Array<[string, string]> = [
      ['Outcome', outcome ?? '—'],
      ['Tier', group ?? '—'],
      ['Band', bandLabel ?? '—'],
      ['Said', saidLabel ?? '—'],
      ['Shown (band)', bandShort(res.shown) ?? '—'],
      ['First loan', start != null ? `$${start}` : '—'],
      ['Mode', str(res.mode) ?? '—'],
      [
         'Lending-app card',
         appCard === 'rich'
            ? '₱20k+ version (“Other lending apps”)'
            : appCard === 'standard'
              ? 'Standard version'
              : (appCard ?? 'Not asked')
      ],
      ['Placed', bkkWhen(res.at, now)]
   ];
   if (str(res.notYetReason)) placement.push(['Not-yet reason', notYet]);
   for (const [k, v] of Object.entries(res)) if (!KNOWN_RESULT_KEYS.has(k) && v != null) placement.push([k, plain(v)]);

   // Gambling
   const betRead = a.work === 'family' ? (reads as Obj).proof : (reads as Obj).gcash;
   const bet = isObj(betRead) && isObj(betRead.betting) && num(betRead.betting.count) ? betRead.betting : null;
   const income = shownPhp ?? mid;
   const share = bet && income ? (num(bet.total_php) ?? 0) / income : null;
   const gambling: Array<[string, string]> | null =
      bet || counted.g1 || counted.g2
         ? [
              ['Found in their history', bet ? `${peso(num(bet.total_php) ?? 0)} · ${num(bet.count)} payments` : 'Nothing found'],
              ['“About how much a month?”', counted.g1 ? optionLabel(OPTIONS.g1, counted.g1) : 'Not asked'],
              ['“Ever made you miss a bill?”', counted.g2 ? optionLabel(OPTIONS.g2, counted.g2) : 'Not asked']
           ]
         : null;

   const removed = str(p?.files_removed_at);
   const auto = isObj(d.auto_check) ? d.auto_check : null;
   return {
      id,
      userId,
      handle: handleOf(p, userId, id),
      typedName: str(d.name),
      work: workLabel(a.work ?? p?.work),
      finishedAt: str(d.finished_at),
      status,
      outcome,
      verdict,
      callLines: strList(res.callLines),
      moneyIn,
      costs: { php: costsPhp, note: costNote },
      left: {
         php: leftPhp,
         tone: leftTone,
         note:
            (leftPhp == null
               ? 'not worked out'
               : leftPhp <= 0
                 ? 'nothing left each month'
                 : leftTone === 'warn'
                   ? 'not much left each month'
                   : 'each month') + (leftPhp == null ? '' : offWhat)
      },
      saidVsShown,
      mismatch,
      why,
      rule,
      helpCard,
      holds,
      flags,
      placement,
      answers: answerLines(d.intake, d.reads, appCard),
      docs: docViews(d.files, d.reads),
      filesRemoved: removed,
      gambling,
      gamblingShare: share != null ? Math.round(share * 100) : null,
      nameLine: nameMatch(str(p?.proof_holder), [str(d.name), str(p?.display_name)]),
      story: { summary: str(p?.ai_summary), flags: strList(p?.ai_flags) },
      team: {
         label: teamLabel(team),
         reason: str(d.team_reason),
         by: str(p?.team_decided_by),
         at: str(p?.team_decided_at),
         autoCheck: auto
            ? `${str(auto.result) ?? 'checked'}${num(auto.score) != null ? ` · ${num(auto.score)}/100` : ''}${strList(auto.flags).length ? ` · ${strList(auto.flags).join('; ')}` : ''}`
            : null
      }
   };
};

/** The compact line on /admin/user/:id. */
export const userRowText = (r: RawListRow & { finished_at?: unknown }, now = Date.now()): string => {
   const s = statusOf(str(r.outcome), str(r.team_status) ?? 'pending');
   return [s.label, groupTierLabel(r.group), bandShort(r.tier) ? `band ${bandShort(r.tier)}` : null, bkkWhen(r.finished_at, now)]
      .filter(Boolean)
      .join(' · ');
};
