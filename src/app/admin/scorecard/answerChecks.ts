import { sortLine, wordsBesideBank } from '@/app/admin/scorecard/moneyGoes';
import { accountsOf } from '@/lib/docAccounts';
import { type PayPaper, payPapersOf } from '@/lib/evidence/payPapers';
import { isPayLine, parseScanFacts, type ScanRow } from '@/lib/evidence/teamView';
import { LENDER_SEED, matchGambling, matchLender } from '@/lib/intake/interviewSignals';

import { namesMatch, sameName } from '../../../../supabase/functions/_shared/proofGaps';
import { hireDateOf, isCashIn, senderOf } from '../../../../supabase/functions/_shared/scanFacts';

// Answer checks (George 2026-12-15): what the papers on file say about three answers on Emma's list (5 time in the
// job, 6 side income, 7 rent). Each answered one gets ONE mark, shown under the answer:
//   proven     a paper says it
//   seen       the money history fits it
//   not_seen   (amber) a history that would show it is on file, and it is not there; or a COE says otherwise
//   said       (grey) everything else: only what they said, or what we found does not settle it
//
// One rule above all (2026-12-16): amber and green both need strong evidence, any doubt is grey. A wrong amber makes an
// honest borrower look like a liar, a wrong green makes a risky one look safe. So a line nobody can place (a person's
// name, a transfer with no name, cash, their own other account) never makes green, and its being there stops amber.
// Amber needs 31+ days and 10+ lines we read ourselves, every send on file looked through, and no history on file in
// someone else's name. The words stay neutral: a payment we cannot see is not a lie.
//
// Only income_documents keep their lines in the scorecard's load. A history sent at sign-up alone (document_scans: facts,
// no lines) cannot be looked through here, so it gives grey. What is a loan, a reversal or a refund is what the
// proof-of-income card already stored with each read (income_documents.metrics.not_income); a read from before that was
// stored is grey.
//
// Team only, display only: nothing here blocks, holds, rejects, grades, scores or changes a limit, and no status,
// count or stored number reads it. Pure: no I/O, no clock (`now` is passed in).

export type AnswerMark = 'proven' | 'seen' | 'not_seen' | 'said';
export type AnswerCheck = { mark: AnswerMark; text: string };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const peso = (n: number) => `₱${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
/** '2026-12-02' → '2 Dec'. */
const dayText = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
/** '2026-08-…' → 'Aug 2026'. */
const monthText = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const ms = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const isoOf = (at: number) => new Date(at).toISOString().slice(0, 10);
/** YYYY-MM-DD when it is a real day, else null. */
const dayOf = (v: unknown): string | null => {
   const s = /^\d{4}-\d{2}-\d{2}/.exec(str(v) ?? '')?.[0];
   return s && Number.isFinite(ms(s)) && isoOf(ms(s)) === s ? s : null;
};

/** "Not seen" needs at least this many days of history whose lines we read. */
export const AMBER_DAYS = 31;
/** … and at least this many lines: a wallet used three times a month says little about where the rent goes. */
export const AMBER_MIN_LINES = 10;
/** "Seen" needs at least this many. */
export const MONTH_OF_HISTORY_DAYS = 28;
/** Only a history that reaches this close to today counts. */
export const HISTORY_RECENT_DAYS = 90;
/** Rent: money out within this share of the amount they said. */
export const RENT_SLACK = 0.1;
/** Side income: seen at this share of what they said, a month. */
export const SIDE_SEEN_SHARE = 0.6;
/** Side income under this share of what they said counts as none seen. */
export const SIDE_NONE_SHARE = 0.01;

export type CheckDoc = {
   created_at: string;
   doc_type: string | null;
   decision?: string | null;
   verdict?: string | null;
   extracted?: unknown;
   metrics?: unknown;
};

type Line = { date: string; amount: number; text: string; i: number; t: { description: string; source_text: string } };
export type History = {
   paper: string;
   /** Sends of one paper (the same wallet, the same bank) share a key. */
   key: string;
   /** The send of its paper that covers the most days; the other ones are looked through too, never added to it. */
   main: boolean;
   /** In someone else's name: never evidence, only a reason for doubt. */
   other: boolean;
   from: string;
   to: string;
   /** The days whose lines we read: a hole of more than 14 days counts as none. */
   days: number;
   lines: Line[];
   metrics: Json;
   holder: string | null;
   /** When it was sent (ms). */
   at: number;
};

const HISTORY_TYPES = new Set(['gcash_history', 'maya_history', 'bank_statement']);
const PAPER: Record<string, string> = { gcash_history: 'GCash history', maya_history: 'Maya history', bank_statement: 'bank statement' };
/** A printed start or end within this many days of the nearest line is believed (quiet days at the edge). */
const EDGE_DAYS = 7;
/** A hole between two lines longer than this is days we did not see (a page not read, a date misread). */
const HOLE_DAYS = 14;
/** Long enough for any statement line; a runaway read never slows the page down. */
const MAX_TEXT = 200;

/** "Today" for the team: the Bangkok day. */
const bangkokDay = (now: number) => isoOf(now + 7 * 3_600_000);

/** Whose paper it must be: the name on their approved ID check, or (none) the words of their profile. */
export type PaperOwner = { idName: string } | string | null | undefined;
/**
 * A name on a paper that is clearly not theirs (masked words, "CA***A", say nothing). Against the ID name: the document
 * reader's own rule, so a relative with the same surname is somebody else. Against the profile: no word in common.
 */
const othersName = (name: string | null, own: PaperOwner) => {
   const seen = name?.replace(/\S*[*•]+\S*/g, ' ');
   return own && typeof own === 'object' ? !namesMatch(seen, own.idName) : sameName(seen, own) === false;
};

/**
 * Every money history whose lines we can look at: income_documents, not declined, readable, in pesos, whose main run of
 * lines reaches within 90 days of today. Lines dated after today are misread and left out; the rest is cut into runs at
 * every hole of more than 14 days, the longest run says how recent the history is (one misread date cannot make an old
 * one new), and only runs within those 90 days count. Own ones first, longest first. Pure.
 */
export function historiesToCheck(docs: readonly CheckDoc[] | null | undefined, now: number, ownName?: PaperOwner): History[] {
   const today = bangkokDay(now);
   const oldest = isoOf(ms(today) - HISTORY_RECENT_DAYS * DAY);
   const out: History[] = [];
   // Two accounts in one send are two histories; the send's metrics are its main account's, so the other has none.
   for (const d of (docs ?? []).flatMap((x) => (x ? accountsOf(x).map((a) => (a === x ? a : { ...a, metrics: null })) : []))) {
      if (!d.doc_type || !HISTORY_TYPES.has(d.doc_type) || d.decision === 'declined') continue;
      const e = obj(d.extracted);
      if (e.readable === false || (str(e.currency) ?? 'PHP').toUpperCase() !== 'PHP') continue;
      const lines: Line[] = list(e.transactions)
         .map((raw, i) => {
            const r = obj(raw);
            const t = {
               description: (str(r.description) ?? '').slice(0, MAX_TEXT),
               source_text: (str(r.source_text) ?? '').slice(0, MAX_TEXT)
            };
            return { date: dayOf(r.date) ?? '', amount: num(r.amount) ?? NaN, text: t.description || t.source_text, i, t };
         })
         .filter((l) => l.date && l.date <= today && Number.isFinite(l.amount));
      const runs: Array<{ from: string; to: string }> = [];
      for (const day of [...new Set(lines.map((l) => l.date))].sort()) {
         const run = runs[runs.length - 1];
         if (run && ms(day) - ms(run.to) <= HOLE_DAYS * DAY) run.to = day;
         else runs.push({ from: day, to: day });
      }
      const span = (r: { from: string; to: string }) => Math.round((ms(r.to) - ms(r.from)) / DAY) + 1;
      const longest = [...runs].sort((a, b) => span(b) - span(a) || b.to.localeCompare(a.to))[0];
      if (!longest || longest.to < oldest) continue;
      const kept = runs.filter((r) => r.to >= oldest);
      const first = kept[0];
      const last = kept[kept.length - 1];
      const read = lines.filter((l) => l.date >= first.from);
      const start = dayOf(e.period_start);
      const end = dayOf(e.period_end);
      if (start && start < first.from && ms(first.from) - ms(start) <= EDGE_DAYS * DAY) first.from = start;
      if (end && end > last.to && ms(end) - ms(last.to) <= EDGE_DAYS * DAY) last.to = end < today ? end : today;
      const holder = str(e.holder_name);
      out.push({
         paper: PAPER[d.doc_type],
         key: `${d.doc_type}:${d.doc_type === 'bank_statement' ? (str(e.institution) ?? '').toLowerCase() : ''}`,
         main: false,
         other: othersName(holder, ownName),
         from: first.from,
         to: last.to,
         days: kept.reduce((s, r) => s + span(r), 0),
         lines: read,
         metrics: obj(d.metrics),
         holder,
         at: Date.parse(d.created_at) || 0
      });
   }
   out.sort((a, b) => Number(a.other) - Number(b.other) || b.days - a.days || b.at - a.at);
   const seen = new Set<string>();
   for (const h of out) {
      h.main = !h.other && !seen.has(h.key);
      if (h.main) seen.add(h.key);
   }
   return out;
}

const papersText = (hs: readonly History[]) => [...new Set(hs.map((h) => h.paper))].join(' and ');
const notTheirs = (hs: readonly History[]) => hs.find((h) => h.other) ?? null;
/** Enough of their own history to say something is not in it, and nothing of someone else's. */
const enoughForAmber = (hs: readonly History[]) =>
   !notTheirs(hs) && hs.some((h) => h.main && h.days >= AMBER_DAYS && h.lines.length >= AMBER_MIN_LINES);

/** The calendar months a history covers from the 1st to the last day, as 'YYYY-MM'. Pure. */
export function fullMonths(from: string, to: string): string[] {
   const out: string[] = [];
   let y = Number(from.slice(0, 4));
   let m = Number(from.slice(5, 7));
   if (from.slice(8, 10) !== '01') m += 1;
   for (;;) {
      if (m > 12) {
         y += 1;
         m = 1;
      }
      const last = isoOf(Date.UTC(y, m, 0));
      if (last > to) break;
      out.push(`${y}-${String(m).padStart(2, '0')}`);
      m += 1;
   }
   return out;
}

/** 'T12' → 11, the row it names (incomeDocs.ts writes T{row + 1} over extracted.transactions). */
const refIndex = (ref: unknown): number | null => {
   const m = /^T(\d+)$/.exec(String(ref ?? ''));
   return m ? Number(m[1]) - 1 : null;
};
const ownWords = (names: ReadonlyArray<string | null | undefined>) =>
   new Set(
      names
         .filter((n): n is string => !!n)
         .flatMap((n) => n.toLowerCase().split(/[^a-zñ]+/))
         .filter((w) => w.length > 1)
   );
/** Their own name in any order, with a middle initial, masked ("CA***A D.") or behind a bank ("MariBank Carla Demo"). */
const isOwnName = (name: string | null, own: ReadonlySet<string>): boolean => {
   const words = wordsBesideBank((name ?? '').replace(/•+/g, '*')).filter((w) => w.replace(/\*/g, '').length > 1);
   return (
      words.length > 0 &&
      words.every((w) => {
         if (own.has(w)) return true;
         if (!w.includes('*')) return false;
         const mask = new RegExp(`^${w.replace(/\*+/g, '.*')}$`);
         return [...own].some((o) => mask.test(o));
      })
   );
};

/** "Transfer to current account", "my wallet": an account, nobody's name. */
const ACCOUNT_WORDS = /\b(current|checking|payroll|wallet|card|credit|debit|ending|in|with|no|my|own|other|another)\b/gi;
/** Nothing is named but a bank, a wallet or an account. */
const onlyAnAccount = (name: string) => !/\d{7}/.test(name) && !wordsBesideBank(name.replace(ACCOUNT_WORDS, ' ')).length;

/** Lenders the shared list does not have, for these checks only (that list is also the interview's). */
const LENDERS = [...LENDER_SEED, 'Mr Cash', 'Welend', 'Moodeng', 'MoneyCat', 'Cash Express', 'Vamo', 'Uploan', 'Savii', 'Zippy Peso'];
const isLenderOrBet = (text: string) => !!matchLender(text, LENDERS) || !!matchGambling(text);
/** Words a lender's or a betting site's own name carries, and a person's does not. */
const LENDER_WORDS =
   /\b(credit|loans?|lend\w*|financ\w*|cash\w*|mr|inc|corp\w*|app|ph|pay\w*|bank|wallet|later|bingo\w*|casino|bet\w*|gaming|games?|plus|peso|online)\b/i;
/** "Sent GCash to Tala Santos": two names or more after "to", no company word among them. */
const isPersonsName = (text: string) => {
   const to = /\bto\s+([\p{L}.' -]+)/iu.exec(text)?.[1].trim() ?? '';
   return to.split(/\s+/).filter((w) => /\p{L}{2}/u.test(w)).length > 1 && !LENDER_WORDS.test(to);
};
/** Money that came back, or never went. */
const CAME_BACK = /\b(revers\w*|refund\w*|returned|chargeback|failed|cancel\w*|void\w*|bounced|rejected)\b/i;

// ── 7. Rent ────────────────────────────────────────────────────────────────────────────────────────────────
/** A line that names rent itself (moneyGoes files "rent" under bills, which would hide it). */
const RENT_WORDS = /\b(rent|rental|upa|renta|lease|landlord|landlady|boarding|bedspace|apartment)\b/i;
/** Renting something that is no home. */
const OTHER_RENTAL = /\b(car|van|motor\w*|bike|scooter|truck|grab|equipment|gown|costume|videoke|karaoke|sounds?|tent)\b/i;
/** A payment this far under or over what they said could still be it (with the water bill, a part paid in cash): no amber. */
const RENT_MAYBE = [0.85, 1.3] as const;

/** A rent paper older than this says what the rent was then: shown, never "proven". */
export const RENT_PAPER_DAYS = 120;

export type RentInput = {
   rent: { mode?: unknown; amount?: unknown } | null | undefined;
   /** "How do you pay it?" (borrower_evidence bills:rent_via): 'bank' | 'cash'. */
   via?: string | null;
   /** The rent receipt or agreement read (borrower_evidence bills:rent_paper), when one was sent. */
   paper?: Json | null;
   histories: readonly History[];
   ownName?: string | null;
   /** Whose paper it must be (the ID name first). Only for that, never for who they pay. */
   paperName?: PaperOwner;
   now: number;
};

type Out = { date: string; php: number; to: string | null; hidden: boolean; back: boolean };
/**
 * The money out of one paper (all its sends, a payment on two of them once), as rent could be in it. `to`: the one
 * recipient a payment can be followed by, "rent" when the line says so or the person it names; null = nobody we can name,
 * or their own name. `hidden`: money that went where this paper cannot follow it (cash, their own or a bank account, no
 * name). `back`: it was reversed, or came back within 10 days. Lenders and betting are left out. Pure.
 */
function moneyOut(sends: readonly History[], ownName: string | null | undefined): Out[] {
   const names = [ownName, ...sends.map((h) => h.holder)].filter((n): n is string => !!n);
   const own = ownWords(names);
   const lines = [...new Map(sends.flatMap((h) => h.lines.map((l) => [sendKey(h, l), l] as const))).values()];
   const out: Out[] = [];
   for (const l of lines) {
      if (l.amount >= 0) continue;
      const { kind, key, label } = sortLine(l.text, own);
      const named = kind === 'person' && (key.startsWith('person:9') || !onlyAnAccount(label));
      // "Tala Santos" can be a landlady, not the lender: never followed, but never "not seen" either.
      const unclear = isLenderOrBet(l.text);
      if (unclear && !isPersonsName(l.text)) continue;
      const mine = kind === 'own' || (named && isOwnName(label, own));
      const rent = RENT_WORDS.test(l.text) && !OTHER_RENTAL.test(l.text) && !mine && kind !== 'shops';
      // A person who shares a name with them can be family: not followed.
      const person = named && !mine && sameName(label, names.join(' ')) !== true;
      out.push({
         date: l.date,
         php: -l.amount,
         to: unclear ? null : rent ? 'rent' : person ? key : null,
         hidden: unclear || mine || kind === 'account' || kind === 'cash' || kind === 'transfer' || (kind === 'person' && !named),
         back: CAME_BACK.test(l.text)
      });
   }
   const byPeso = new Map<number, Out[]>();
   for (const o of out) byPeso.set(Math.round(o.php), [...(byPeso.get(Math.round(o.php)) ?? []), o]);
   for (const b of lines) {
      if (b.amount <= 0 || !byPeso.has(Math.round(b.amount))) continue;
      const from = senderOf(b.t);
      const sender = from ? sortLine(`Transfer to ${from}`, own).key : null;
      const sent = (byPeso.get(Math.round(b.amount)) ?? [])
         .filter((o) => !o.back && o.date <= b.date && ms(b.date) - ms(o.date) <= 10 * DAY)
         .filter((o) => CAME_BACK.test(b.text) || (o.to != null && o.to === sender))
         .sort((x, y) => Number(y.to === sender) - Number(x.to === sender) || y.date.localeCompare(x.date))[0];
      if (sent) sent.back = true;
   }
   return out;
}
/** One line of one paper, whichever of its sends it is on. */
const sendKey = (h: History, l: Line) => `${h.key}|${l.date}|${l.amount}|${l.text}`;

/** What went to one recipient that is the rent: one payment of about that size, or the two parts of one month. Pure. */
function rentPayments(outs: readonly Out[], to: string, said: number): Array<{ date: string; php: number; parts: boolean }> {
   const near = (php: number) => Math.abs(php - said) <= said * RENT_SLACK;
   const mine = outs.filter((o) => o.to === to && !o.back).sort((a, b) => a.date.localeCompare(b.date));
   const paid = mine.filter((o) => near(o.php)).map((o) => ({ date: o.date, php: o.php, parts: false }));
   for (const m of new Set(mine.map((o) => o.date.slice(0, 7)))) {
      const two = mine.filter((o) => o.date.startsWith(m));
      const sum = two.reduce((s, o) => s + o.php, 0);
      // Exactly two that month: among many payments to one person some pair always adds up.
      if (two.length === 2 && two.every((o) => !near(o.php) && o.php >= said * 0.2) && near(sum))
         paid.push({ date: two[1].date, php: sum, parts: true });
   }
   return paid.sort((a, b) => a.date.localeCompare(b.date));
}

/** The rent mark, or null when they pay no rent (or never said how much). Pure. */
export function rentCheck(input: RentInput): AnswerCheck | null {
   const mode = str(input.rent?.mode);
   const said = num(input.rent?.amount);
   if ((mode !== 'pay' && mode !== 'share') || !said || said <= 0) return null;
   const head = `Rent ${peso(said)}`;
   const grey = (why: string): AnswerCheck => ({ mark: 'said', text: `${head} · ${why}` });
   const paper = input.paper ?? null;
   /** A paper on file that is no proof (another name, old, another amount or none): said as such, unless the history shows the rent. */
   let note: string | null = null;
   if (paper && paper.readable === true) {
      const name = str(paper.kind) === 'agreement' ? 'rental agreement' : 'rent receipt';
      const printed = num(paper.amount) || null;
      const day = dayOf(paper.dated_on);
      const facts = `(${str(paper.name) ?? 'no name'}, ${day ? `${dayText(day)} ${day.slice(0, 4)}` : 'no date'})`;
      const another = othersName(str(paper.name), input.paperName ?? input.ownName);
      const old = day != null && input.now - ms(day) > RENT_PAPER_DAYS * DAY;
      // Nothing that says whose it is or from when: it could be anyone's.
      const bare = !str(paper.name) && !day;
      const fits = printed != null && Math.abs(printed - said) <= said * RENT_SLACK;
      if (fits && !another && !old && !bare) return { mark: 'proven', text: `${head} · Proven: a ${name} is on file ${facts}` };
      const amount = !printed ? ' with no amount' : fits ? '' : ` for ${peso(printed)}`;
      note = `${old ? 'An old' : 'A'} ${name}${amount} is on file${another ? ', in another name' : ''} ${facts}`;
   }
   // Every send is looked through, the sends of one paper together: each calendar month one of them covers has to show it.
   const own = input.histories.filter((h) => !h.other);
   const papers = own.filter((h) => h.main).map((h) => own.filter((x) => x.key === h.key));
   const outsOf = papers.map((sends) => moneyOut(sends, input.ownName));
   for (const [i, sends] of papers.entries()) {
      if (sends[0].days < MONTH_OF_HISTORY_DAYS) continue;
      const outs = outsOf[i];
      const months = [...new Set(sends.flatMap((h) => fullMonths(h.from, h.to)))];
      const found = [...new Set(outs.flatMap((o) => (o.to ? [o.to] : [])))]
         .map((to) => ({ to, paid: rentPayments(outs, to, said) }))
         .filter(({ paid }) => paid.length > 0 && months.every((m) => paid.some((p) => p.date.startsWith(m))));
      // Two people who each get that amount: which one is the rent, we cannot say. A line that says rent settles it.
      const one = found.find((f) => f.to === 'rent') ?? (found.length === 1 ? found[0] : null);
      if (!one) continue;
      const last = one.paid[one.paid.length - 1];
      return {
         mark: 'seen',
         text: `${head} · Seen in history: ${peso(last.php)} ${last.parts ? 'in two parts, the last' : 'out'} on ${dayText(last.date)}`
      };
   }
   if (note) return grey(note);
   // Cash rent leaves no line: not finding it is what they told us, not a mismatch.
   if (input.via === 'cash') return grey('Only what they said: paid in cash');
   // Anything that could be it, in any send: neither seen nor "not seen".
   const outs = outsOf.flat();
   const some = outs
      .filter((o) => o.php >= said * RENT_MAYBE[0] && o.php <= said * RENT_MAYBE[1])
      .sort((a, b) => Number(a.back) - Number(b.back) || b.date.localeCompare(a.date))[0];
   if (some)
      return grey(`Only what they said, but ${peso(some.php)} went out on ${dayText(some.date)}${some.back ? ' and came back' : ''}`);
   const parts = [...new Set(outs.flatMap((o) => (o.to ? [o.to] : [])))].flatMap((to) => rentPayments(outs, to, said)).pop();
   if (parts) return grey(`Only what they said, but ${peso(parts.php)} went out in two parts, the last on ${dayText(parts.date)}`);
   // By the week, two months at once, with the bills in it: a line that says rent, or one person who got about the rent in all.
   const worded = outs.filter((o) => o.to === 'rent' && !o.back).pop();
   if (worded) return grey(`Only what they said, but a line says rent: ${peso(worded.php)} on ${dayText(worded.date)}`);
   const most = [...new Set(outs.flatMap((o) => (o.to ? [o.to] : [])))]
      .map((to) => outs.reduce((s, o) => s + (o.to === to && !o.back ? o.php : 0), 0))
      .sort((a, b) => b - a)[0];
   if (most >= said * RENT_MAYBE[0])
      return grey(`Only what they said, but ${peso(most)} in all went to one person. Ask if that is the rent`);
   if (outs.reduce((s, o) => s + (o.hidden && !o.back ? o.php : 0), 0) >= said)
      return grey('Only what they said: money also goes to cash or other accounts');
   const other = notTheirs(input.histories);
   if (other) return grey(`Only what they said: a ${other.paper} on file is in another name (${other.holder})`);
   const main = own.filter((h) => h.main && h.days >= AMBER_DAYS);
   if (!main.length || !enoughForAmber(input.histories)) return grey('Only what they said');
   const looked = `${main[0].days} days of ${papersText(main)}`;
   // Only someone who told us it goes by bank or GCash can be missing from a history; nobody else was asked.
   if (input.via !== 'bank') return grey(`Only what they said: not in ${looked}. Ask how they pay it`);
   return { mark: 'not_seen', text: `${head} · Not seen in ${looked}` };
}

// ── 6. Side income ─────────────────────────────────────────────────────────────────────────────────────────
export type SideInput = {
   side: { has?: unknown; amount?: unknown; from?: unknown } | null | undefined;
   histories: readonly History[];
   /** Their work. Anything but "no work" means their main money is in the history and must be told apart first. */
   work: string | null;
   /** Net pay on their payslip(s): money in within 2% of one is pay. */
   payslipNets?: readonly number[];
   /** The employers on their payslip(s): what they send is pay. */
   employers?: readonly string[];
   ownName?: string | null;
};

/** Every payslip on file that is theirs, its several slips apart. */
const slipsOn = (docs: readonly CheckDoc[] | null | undefined, ownName?: PaperOwner) =>
   (docs ?? []).flatMap((d) => {
      if (d?.doc_type !== 'payslip' || d.decision === 'declined') return [];
      const e = obj(d.extracted);
      if (othersName(str(e.holder_name), ownName)) return [];
      const one = obj(e.payslip);
      const slips = list(e.slips).map(obj);
      const whole = { employer: str(one.employer), net: num(one.net_pay), end: dayOf(e.period_end), whole: true };
      return [
         ...(slips.length ? [{ ...whole, end: null }] : [whole]),
         ...slips.map((s) => ({ employer: str(s.employer) ?? whole.employer, net: num(s.net_pay), end: dayOf(s.period_end), whole: false }))
      ];
   });

/** Net pay on the payslips on file, each one once (several slips on one send too). Pure. */
export function payslipNets(docs: readonly CheckDoc[] | null | undefined, ownName?: PaperOwner): number[] {
   return [...new Set(slipsOn(docs, ownName).flatMap((s) => (s.net && s.net > 0 ? [s.net] : [])))];
}
/** The employers named on the payslips on file, each one once. Pure. */
export function payslipEmployers(docs: readonly CheckDoc[] | null | undefined, ownName?: PaperOwner): string[] {
   return [...new Set(slipsOn(docs, ownName).flatMap((s) => (s.employer && employerKey(s.employer) ? [s.employer] : [])))];
}

/** Pay too, though no "payroll" is printed. */
const EXTRA_PAY = /\b(13th|14th)[\s-]*(month|mo)\b|\bbonus\b/i;
const BANK_INTEREST = /\binterest\b/i;
/** Work that pays through an app or a freelance site. Not its wallet (GrabPay, ShopeePay: their own money) and not Wise (family too). */
const PLATFORM =
   /\b(upwork|fiverr|online\s?jobs|grab(?!\s?pay)\w*|food\s?panda|lalamove|angkas|joy\s?ride|move\s?it|maxim|borzo|toktok|shopee(?!\s?pay)\w*|lazada|tik\s?tok|carousell|paypal|payoneer|deel|preply|cambly|airbnb|adsense|paymongo|xendit)\b/i;
const CUSTOMER = /\b(customers?|clients?|buyers?|orders?|sales|merchant|payouts?|commissions?|bookings?)\b/i;
const COMPANY =
   /\b(inc|corp|corporation|company|ltd|opc|llc|enterprises?|trading|services?|store|shop|agency|manpower|foods?|solutions?|school|academy|college|clinic|hospital|salon|restaurant|cafe|bakery|catering|marketing|construction|logistics|coop|cooperative)\b/i;
/** Sent by someone for them, paid as a benefit, sold crypto, or borrowed: a company's name, but no side job. */
const NOT_WORK =
   /\b(western union|moneygram|remitly|worldremit|remittance|palawan|cebuana|lhuillier|padala|pawnshop|dswd|4ps|ayuda|tupad|sss|gsis|pag-?ibig|philhealth|insurance|pdax|g?crypto|coins|binance|usdc|loans?|lending|lender|financ(?:e|ing)|advance)\b/i;
const FAMILY_SENDS = /\b(western union|moneygram|remitly|worldremit|remittance|padala)\b/i;
/** This many different people paying in, none of them much of it, are customers; fewer can be family and friends. */
const MANY_PAYERS = 10;

const employerKey = (s: string | null) => {
   const key = (s ?? '')
      .toLowerCase()
      .replace(/\b(inc|corp|corporation|co|company|ltd|opc|incorporated|the)\b/g, '')
      .replace(/[^a-z0-9]/g, '');
   return NO_EMPLOYER.has(key) ? '' : key;
};
/** What a reader writes when the paper names no employer. */
const NO_EMPLOYER = new Set(
   'na n none nil null unknown employer employername companyname name blank notshown notprinted notindicated notstated notavailable notvisible notapplicable notspecified notprovided'.split(
      ' '
   )
);
/** The same employer or payer, however it is spelled out ("Northwind" / "Northwind Foods Inc"). Never two unknowns. */
const sameParty = (a: string | null, b: string | null) => {
   const [x, y] = [employerKey(a), employerKey(b)];
   return x.length > 3 && y.length > 3 && (x.startsWith(y) || y.startsWith(x));
};

type In = { l: Line; h: History; from: string | null; own: boolean; gone: boolean; passed: boolean };
/** The money in of one history: who sent it, whether it is their own money, and whether it is no income at all. Pure. */
function moneyIn(h: History, ownName: string | null | undefined): In[] | null {
   const m = h.metrics;
   // The card's own classification. income_in null = the card itself could not trust the read.
   if (!Array.isArray(m.not_income) || num(m.income_in) == null) return null;
   const holders = [ownName, h.holder].filter((n): n is string => !!n);
   const own = ownWords(holders);
   const refs = (loan: boolean) =>
      new Set(
         list(m.not_income)
            .map(obj)
            .flatMap((x) => ((x.kind === 'loan' || x.kind === 'reversal') === loan ? list(x.refs).map(refIndex) : []))
      );
   const gone = refs(true);
   const passed = refs(false);
   return h.lines
      .filter((l) => l.amount > 0)
      .map((l) => {
         const sender = senderOf(l.t);
         // "Bank transfer from BDO", "MariBank account ending in 1234": an account, most likely their own.
         const account = sender != null && onlyAnAccount(sender);
         return {
            l,
            h,
            from: account ? null : sender,
            own: account || isCashIn(l.t, holders) || isOwnName(sender, own),
            gone: gone.has(l.i) || isLenderOrBet(l.text) || CAME_BACK.test(l.text) || BANK_INTEREST.test(l.text),
            passed: passed.has(l.i)
         };
      });
}

/** The side income mark, or null when they said none (or no amount). Pure. */
export function sideCheck(input: SideInput): AnswerCheck | null {
   const side = input.side;
   const said = num(side?.amount);
   if (side?.has !== 'yes' || !said || said <= 0) return null;
   const head = `Says ${peso(said)} extra`;
   const grey = (why: string): AnswerCheck => ({ mark: 'said', text: `${head} · ${why}` });
   const mine = input.histories.filter((h) => !h.other);
   const long = mine.filter((h) => h.main && h.days >= MONTH_OF_HISTORY_DAYS);
   const other = notTheirs(input.histories);
   if (!long.length)
      return grey(other ? `Only what they said: a ${other.paper} on file is in another name (${other.holder})` : 'Only what they said');

   const split = mine.map((h) => ({ h, rows: moneyIn(h, input.ownName)?.filter((r) => !r.gone) ?? null }));
   const all = split.flatMap((s) => s.rows ?? []);
   // Their pay: a line that says so, one from an employer on their payslip, or the payslip's own net. A regular amount from
   // somebody is not enough: it can be the side job itself.
   const nets = (input.payslipNets ?? []).filter((n) => n > 0);
   const isNet = (r: In) => !r.own && nets.some((n) => Math.abs(r.l.amount - n) <= n * 0.02);
   const says = (r: In) => isPayLine(r.l.text) || (input.employers ?? []).some((e) => sameParty(e, r.from));
   const payers = [...new Set(all.flatMap((r) => (says(r) && r.from ? [r.from] : [])))];
   if (!payers.length) {
      const named = [...new Set(all.flatMap((r) => (isNet(r) && r.from ? [r.from] : [])))];
      if (named.length === 1) payers.push(named[0]);
   }
   // Everything the payer sends is pay (a bonus, a half of another size).
   const found = (r: In) => says(r) || payers.some((p) => sameParty(p, r.from) || p === r.from) || (isNet(r) && !r.from);
   const isPay = (r: In) => found(r) || EXTRA_PAY.test(r.l.text);
   const noJob = input.work === 'none';
   const payFound = noJob || all.some(found);

   // Who the rest comes from. Work = an app, a customer, a company, many payers. Everyone else could be family.
   const people = new Map<string, number>();
   const companyLike = (r: In) =>
      !NOT_WORK.test(r.l.text) && (PLATFORM.test(r.l.text) || CUSTOMER.test(r.l.text) || (r.from != null && COMPANY.test(r.from)));
   const named = list(side.from);
   const rest = all.filter((r) => !isPay(r));
   for (const r of rest)
      if (r.from && !r.own && !companyLike(r) && !NOT_WORK.test(r.l.text)) people.set(r.from, (people.get(r.from) ?? 0) + r.l.amount);
   const total = [...people.values()].reduce((s, n) => s + n, 0);
   const manyPayers = people.size >= MANY_PAYERS && Math.max(...people.values()) <= total * 0.25;
   const isWork = (r: In) =>
      !r.own &&
      (companyLike(r) || (manyPayers && r.from != null && people.has(r.from)) || (named.includes('family') && FAMILY_SENDS.test(r.l.text)));
   const months = (h: History) => Math.max(1, h.days / 30.4);
   const monthly = (rows: readonly In[]) => rows.reduce((s, r) => s + r.l.amount / months(r.h), 0);

   // Different papers (a wallet and a bank) are added up; two sends of one paper never are.
   const counted = rest.filter((r) => long.includes(r.h));
   // Money that only passed through (the card's own reading: in and out again, back and forth) is never counted as seen.
   const work = counted.filter((r) => isWork(r) && !r.passed);
   if (payFound && new Set(work.map((r) => r.l.date)).size > 1 && monthly(work) >= said * SIDE_SEEN_SHARE)
      return { mark: 'seen', text: `${head} · Seen in history: about ${peso(monthly(work))} a month` };

   const unsure = grey('Only what they said: can’t tell which money in is extra');
   const most = monthly(counted);
   const others = monthly(counted.filter((r) => !r.own));
   // Pay we cannot find could be any of it: no figure rather than a wrong one.
   if (!payFound) return unsure;
   if (others >= Math.max(100, said * 0.05) && most >= said * SIDE_SEEN_SHARE)
      return grey(`Other money comes in, about ${peso(others)} a month. Ask who sends it`);
   if (most >= said * SIDE_SEEN_SHARE) return unsure;
   // Every paper could be split, its pay found in it, and no shorter or older send holds other money.
   const inMain = new Set(counted.map((r) => sendKey(r.h, r.l)));
   const elsewhere = rest.filter((r) => !long.includes(r.h) && !inMain.has(sendKey(r.h, r.l))).reduce((s, r) => s + r.l.amount, 0);
   if (elsewhere >= 100) return grey(`Other money comes in on another paper, ${peso(elsewhere)} in all. Ask who sends it`);
   if (other) return grey(`Only what they said: a ${other.paper} on file is in another name (${other.holder})`);
   if (split.some((s) => !s.rows || (long.includes(s.h) && !noJob && !s.rows.some(found)))) return unsure;
   if (!enoughForAmber(input.histories)) return grey('Only what they said');
   // Never amber (2026-12-16): we don't ask how side money is paid, and cash or another account never shows here.
   if (most >= said * SIDE_NONE_SHARE) return { mark: 'said', text: `${head}, history shows at most ${peso(most)} a month` };
   return { mark: 'said', text: `${head}, not seen in the history` };
}

// ── 5. Time in the job ─────────────────────────────────────────────────────────────────────────────────────
export type JobBand = 'lt4' | '4to12' | 'gt12';
const BAND_WORDS: Record<JobBand, string> = { lt4: 'under 4 months', '4to12': '4 to 12 months', gt12: 'over a year' };
/** The fewest and the most months each answer means, and from how many months on a paper says something else altogether. */
const BAND: Record<JobBand, { floor: number; ceil: number; far: number }> = {
   lt4: { floor: 0, ceil: 4, far: 12 },
   '4to12': { floor: 4, ceil: 12, far: 24 },
   gt12: { floor: 12, ceil: Infinity, far: Infinity }
};
/** People round: a start date this many months off the answer still fits it. */
const BAND_SLACK = 1;
/** The fewest months between the first and the last pay of one employer that say anything. */
export const SAME_EMPLOYER_MONTHS = 2;
/** Two payslips further apart than this (four months) are not joined: they may have left in between, or a year was misread. */
export const PAYSLIP_GAP_DAYS = 125;
/** Payslips whose newest is older than this say nothing about the job they have now. */
export const PAYSLIP_RECENT_DAYS = 120;
/** Whole months from one day to another. Pure. */
const monthsBetween = (from: string, to: string) =>
   (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
   (Number(to.slice(5, 7)) - Number(from.slice(5, 7))) -
   (Number(to.slice(8, 10)) < Number(from.slice(8, 10)) ? 1 : 0);

export type JobInput = {
   band: JobBand | null;
   work: string | null;
   /** When they answered (an ISO time): the start date is held against the answer on THAT day. Null = today. */
   answeredAt?: string | null;
   docs: readonly CheckDoc[] | null | undefined;
   scans?: readonly ScanRow[] | null;
   /** borrower_evidence job_start:paper: a start date printed on a sign-up paper ({date, doc_type, …}). */
   paperRow?: Json | null;
   ownName?: PaperOwner;
   now: number;
};

const START_PAPER: Partial<Record<PayPaper['kind'], string>> = { coe: 'COE', contract: 'contract' };
const END_FIELD =
   /\b(end date|date end(?:ed)?|employment end|end of (?:employment|contract|service)|last (?:working )?day|separation|resign(?:ed|ation)?|until)\b/i;
const PERIOD_FIELD = /\b(employ\w*|service|period|tenure|contract|hired?|start\w*|inclusive|duration|remarks?)\b/i;
/** Printed anywhere on it: they have left. */
const HAS_LEFT = /\b(resigned|resignation|separated|terminated|retired|end of contract|no longer (?:employed|connected|with))\b/i;
/** A certificate issued longer ago than this says who employed them then. */
export const COE_DAYS = 120;
/** An answer this many months longer than the certificate could still be rounding: grey, not a warning. */
const BAND_SHORT = 3;
const STILL_THERE = /\b(present|current|date|now|ongoing|kasalukuyan)\b/i;
const NO_END = /^\W*$|^(n\/?a|none|not (?:shown|stated|printed|indicated|applicable))\b/i;
/** "… to December 2022", "was employed": an end is printed, though not as a date we can read. "to present" is none. */
const SOME_END =
   /\b(?:to|until|till|through)\s+(?:the\s+)?(?:\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|^\d{4}-\d{2}-\d{2}\s*[-–—]\s*[a-z\d]|\b(?:was|were) (?:formerly |previously )?(?:employed|connected|working)\b|\bformer(?:ly)?\b/i;
const PERIOD = /(\d{4}-\d{2}-\d{2})\s*(?:to|until|through|[-–—])\s*(\d{4}-\d{2}-\d{2})/i;

type Start = {
   date: string;
   end: string | null;
   someEnd: boolean;
   issued: string | null;
   paper: string;
   coe: boolean;
   employer: string | null;
   at: number;
};
/** A start date on a paper, the last day it prints, and whose it is. */
function startOn(d: CheckDoc, today: string): Start | null {
   const papers = payPapersOf(d.metrics).filter((p) => p.name_matches && START_PAPER[p.kind]);
   const paper = papers.find((p) => p.kind === 'coe') ?? papers[0];
   if (!paper) return null;
   const e = d.extracted as Parameters<typeof hireDateOf>[0];
   const fields = list(obj(d.extracted).fields)
      .map(obj)
      .map((f) => ({
         head: `${f.key ?? ''} ${f.label ?? ''}`.replace(/_/g, ' '),
         value: str(f.value) ?? '',
         printed: str(f.source_text) ?? ''
      }));
   const periods = fields.flatMap((f) => {
      const m = PERIOD_FIELD.test(f.head) ? PERIOD.exec(f.value) : null;
      return m && dayOf(m[1]) && dayOf(m[2]) ? [{ from: m[1], to: m[2] }] : [];
   });
   const date = hireDateOf(e, today) ?? periods.find((p) => p.from >= '1950' && p.from <= today)?.from ?? null;
   if (!date) return null;
   const ends = fields.flatMap((f) => (END_FIELD.test(f.head) && !STILL_THERE.test(f.value) ? [dayOf(f.value)] : []));
   const end = ends.find(Boolean) ?? periods[0]?.to ?? null;
   const someEnd = fields.some((f) =>
      HAS_LEFT.test(f.value) || HAS_LEFT.test(f.printed)
         ? true
         : END_FIELD.test(f.head)
           ? !NO_END.test(f.value) && !STILL_THERE.test(f.value) && !dayOf(f.value)
           : PERIOD_FIELD.test(f.head) &&
             [f.value, f.printed].some((t) => SOME_END.test(t) && !/\bto (?:the )?(?:present|date|now)\b/i.test(t))
   );
   // "Start date of contract" on a certificate is the term's first day, as on a contract.
   // "Date hired as regular employee": they may have worked there before that day.
   const term = fields.some((f) => /\b(contract|regular\w*)\b/i.test(`${f.head} ${f.printed}`) && f.value.startsWith(date));
   return {
      date,
      end,
      someEnd: someEnd && !end,
      issued: dayOf(paper.issued_on),
      paper: START_PAPER[paper.kind] as string,
      coe: paper.kind === 'coe' && !term,
      employer: paper.employer,
      at: Date.parse(d.created_at) || 0
   };
}

/** Is an employer named, and not just "N/A" or "not shown"? Pure. */
export const namesEmployer = (s: string | null): boolean => employerKey(s) !== '';

/** Does a work certificate (or contract) say the job is over: an end date gone by, "resigned", "was employed"? Pure. */
export function saysJobEnded(d: CheckDoc, today: string): boolean {
   const start = startOn(d, today);
   if (start) return (start.end != null && start.end < today) || start.someEnd;
   return list(obj(d.extracted).fields)
      .map(obj)
      .some((f) => HAS_LEFT.test(str(f.value) ?? '') || HAS_LEFT.test(str(f.source_text) ?? ''));
}

/**
 * A start date printed on a certificate of employment, else on a contract (a contract can be a renewal), the newest send
 * first. The income reader has no type of its own for those: a Documents send is one when the paper reader saved it as such
 * (metrics.pay_papers, the name matching) and the send is nothing else (doc_type other). Its own "effective on" is the day a
 * SALARY starts, never read as the job's start. Last a sign-up paper: the date the server kept, unless it came off a typed
 * paper (a payslip's "date hired", an SSS record); what paper it was is not known. Pure.
 */
function printedStart(input: JobInput, today: string): Start | null {
   const found = (input.docs ?? [])
      .filter((d) => d?.doc_type === 'other' && d.decision !== 'declined')
      .flatMap((d) => startOn(d, today) ?? [])
      .sort((a, b) => Number(b.coe) - Number(a.coe) || b.at - a.at);
   if (found.length) return found[0];
   const row = input.paperRow ?? null;
   const date = row && str(row.doc_type) === 'other' ? dayOf(row.date) : null;
   return date && date <= today
      ? { date, end: null, someEnd: false, issued: null, paper: 'their paper', coe: false, employer: null, at: 0 }
      : null;
}

/**
 * Pay from the employer on their newest payslip, back to the first one without a gap of more than four months. A slip that
 * names no employer is left out; one newer than the newest that does could be another job: nothing is said then. Pure.
 */
function payRun(input: JobInput, today: string): { employer: string; first: string; last: string } | null {
   const slips = [
      ...slipsOn(input.docs, input.ownName),
      ...(input.scans ?? []).flatMap((s) => {
         const p = s.doc_type === 'payslip' ? parseScanFacts(s.facts).payslip : null;
         return p ? [{ employer: p.employer, end: dayOf(p.period_end) }] : [];
      })
   ]
      .flatMap((s) => (s.end && s.end <= today ? [{ employer: s.employer, end: s.end }] : []))
      .sort((a, b) => b.end.localeCompare(a.end));
   const newest = slips.find((s) => employerKey(s.employer));
   if (!newest?.employer || ms(slips[0].end) - ms(newest.end) > 45 * DAY || ms(today) - ms(newest.end) > PAYSLIP_RECENT_DAYS * DAY)
      return null;
   let first = newest.end;
   for (const s of slips) {
      if (employerKey(s.employer) !== employerKey(newest.employer) || s.end >= first) continue;
      if (ms(first) - ms(s.end) > PAYSLIP_GAP_DAYS * DAY) break;
      first = s.end;
   }
   return { employer: newest.employer, first, last: newest.end };
}

/** The time-in-the-job mark, or null when they gave no band or do not work for pay. Pure. */
export function jobCheck(input: JobInput): AnswerCheck | null {
   const band = input.band ? BAND[input.band] : undefined;
   if (!input.band || !band || (input.work != null && input.work !== 'job' && input.work !== 'sell')) return null;
   const today = bangkokDay(input.now);
   const says = `Says ${BAND_WORDS[input.band]}`;
   const start = printedStart(input, today);
   const pay = payRun(input, today);
   if (start) {
      const at = input.answeredAt ? Date.parse(input.answeredAt) : NaN;
      const answered = Number.isFinite(at) ? bangkokDay(at) : today;
      const name = `${start.paper}${start.employer ? ` from ${start.employer}` : ''}`;
      const since = `${name} says since ${monthText(start.date)}`;
      const grey = (why: string): AnswerCheck => ({ mark: 'said', text: `${says} · ${why}` });
      if (start.end && start.end < today) return grey(`${name} says ${monthText(start.date)} to ${monthText(start.end)}, so it has ended`);
      if (start.someEnd) return grey(`${since}, and may have ended: look at the paper`);
      if (start.employer && pay && !sameParty(start.employer, pay.employer))
         return grey(`${since}, but the newest payslip is from ${pay.employer}`);
      if (start.date > answered) return grey(`${since}, after they answered`);
      if (start.issued && ms(today) - ms(start.issued) > COE_DAYS * DAY) return grey(`${since}, but it is from ${monthText(start.issued)}`);
      const months = monthsBetween(start.date, answered);
      if (months >= band.floor - BAND_SLACK && months <= band.ceil + BAND_SLACK) return { mark: 'proven', text: `Proven: ${since}` };
      // Only a COE speaks against an answer, and only clearly: a contract can be a renewal, and a few months over is rounding.
      if (start.coe && (months < band.floor - BAND_SHORT || months >= band.far)) return { mark: 'not_seen', text: `${says}, ${since}` };
      return grey(since);
   }
   // Pay from the same employer over several months: a floor only, never against a longer answer.
   const n = pay ? wholeMonths(pay.first, pay.last) : 0;
   if (pay && n >= SAME_EMPLOYER_MONTHS) {
      const text = `Pay from ${pay.employer} since ${monthText(pay.first)} (at least ${n} months)`;
      return n > band.ceil + BAND_SLACK ? { mark: 'said', text: `${says} · ${text}` } : { mark: 'seen', text };
   }
   return { mark: 'said', text: `${says} · Only what they said` };
}

/** Whole months from the first pay to the last, a short month counted whole (15 Aug to 15 Dec = 4, 31 Oct to 30 Nov = 1). */
const wholeMonths = (first: string, last: string) => Math.floor(((ms(last) - ms(first)) / DAY + 2) / 30.4);
