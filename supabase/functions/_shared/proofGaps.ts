// What exactly is missing from someone's proof of income (George 2026-12-02: "it needs to identify what is
// missing correctly" — not a generic "send more": half the payslip, the other dates of the month, the bank
// account the money really comes from).
//
// The AI reads the files; this file only works out, from facts the reads stored, what to ask for. Rules:
// - Ask-only: nothing here changes an income figure, a tier, a hold or a score.
// - Unknown is not missing: an item is made only when a stored fact shows the gap (dates with a year, a
//   payslip with its pay period, a bank named on the deposits). Otherwise the caller uses the generic
//   whole-month ask (wholeMonthProof.ts). A wrong "send Nov 15–30" is worse than a generic one.
// - At most 2 items, most useful first: one Messenger round asks 2–3 questions.

export type GapCode = 'too_old' | 'payslip_other_half' | 'history_dates' | 'history_hole' | 'own_transfer' | 'bank_source' | 'not_their_name';

export type GapItem = {
   code: GapCode;
   /** For the team card, plain English. */
   team: string;
   /** What we send the borrower. */
   en: string;
   fil: string;
};

/** Money that came in from one bank or wallet account (GCash shows the bank, never the sender's name). */
export type BankIn = { source: string; ending: string | null; php: number; count: number };

/** The facts one read stored (IntakeRead / a /documents read), only what this file needs. */
export type GapDoc = {
   kind: 'payslip' | 'history';
   holder: string | null;
   /** YYYY-MM-DD, null when the document didn't show a full date. */
   period_start: string | null;
   period_end: string | null;
   /** How many days the document covers, when its dates weren't kept (older reads keep only this). */
   period_days?: number | null;
   /** History only: the first and last dated line, the longest stretch with no lines (days), money in. */
   from?: string | null;
   to?: string | null;
   longest_gap?: { from: string; to: string; days: number } | null;
   money_in?: number | null;
   bank_in?: BankIn[];
   /** The largest single amounts in, with their text (older reads keep only these 3). */
   largest_in?: Array<{ php: number; date?: string | null; text: string }>;
};

export type GapInput = {
   /** YYYY-MM-DD in Manila. */
   today: string;
   /** The name on their Moodeng account (or the name they gave). */
   name: string | null;
   docs: GapDoc[];
};

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const t = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Nov 14". Pure. */
export const day = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
const lastDayOf = (d: string) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate();

/** Name words of 3+ letters, lowercased, accents removed. Pure. */
const nameWords = (x: string) =>
   x
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z]+/)
      .filter((w) => w.length >= 3);

/** A line's text names this person: 2+ of their name words, not just a shared surname (family). Pure. */
export const strongName = (text: string, name: string | null | undefined): boolean => {
   if (!name) return false;
   const mine = [...new Set(nameWords(name))];
   const there = new Set(nameWords(text));
   return mine.length >= 2 && mine.filter((w) => there.has(w)).length >= 2;
};

/** Do the two names share a word of 3+ letters? Null when either is missing. Pure (same rule as the interview). */
export const sameName = (a: string | null | undefined, b: string | null | undefined): boolean | null => {
   if (!a || !b) return null;
   const x = nameWords(a);
   const y = new Set(nameWords(b));
   if (!x.length || !y.size) return null;
   return x.some((w) => y.has(w));
};

/** Name words of 2+ letters, for namesMatch. */
const nameTokens = (name: string | null | undefined) =>
   new Set(
      (name ?? '')
         .toLowerCase()
         .normalize('NFD')
         .replace(/[̀-ͯ]/g, '')
         .split(/[^a-z]+/)
         .filter((t) => t.length > 1)
   );
/**
 * The document reader's rule for a paper against the name on their ID: two words in common (or the only word of a
 * one-word name), so a relative with the same surname is somebody else. True when either name is missing. Pure.
 */
export const namesMatch = (a: string | null | undefined, b: string | null | undefined): boolean => {
   const x = nameTokens(a);
   const y = nameTokens(b);
   if (!x.size || !y.size) return true;
   const shared = [...x].filter((t) => y.has(t)).length;
   return shared >= Math.min(2, x.size, y.size);
};

const BANKS =
   'bdo|bpi|vybe|metrobank|unionbank|landbank|land bank|pnb|security bank|rcbc|gotyme|go tyme|seabank|maribank|maya|cimb|china ?bank|eastwest|psbank|ps bank|uno ?bank|tonik|ownbank|komo|bank of commerce|aub|robinsons bank|sterling bank|dbp|paymongo|shopeepay|coins\\.ph|grabpay';
const SOURCE_RE = new RegExp(`\\b(received gcash from|received from|cash ?-?in from|instapay from|transfer from|fund transfer from)\\s+(?:the\\s+)?(${BANKS})\\b`, 'i');
const ENDING_RE = /\b(?:account|acct\.?|a\/c)?\s*(?:ending(?: in)?|ending with|no\.?\s*\*+|\*{2,})\s*#?(\d{3,4})\b/i;
const PRETTY: Record<string, string> = { vybe: 'BPI', 'go tyme': 'GoTyme', gotyme: 'GoTyme', maribank: 'MariBank', seabank: 'SeaBank', 'land bank': 'Landbank' };

/**
 * Money in from bank / wallet accounts, by account (bank + last digits), from the lines of a history.
 * Lines that don't name a bank are left out. Pure.
 */
export const bankInOf = (lines: Array<{ amount: number; description: string }>): BankIn[] => {
   const by = new Map<string, BankIn>();
   for (const l of lines) {
      if (!(l.amount > 0)) continue;
      const m = SOURCE_RE.exec(l.description);
      if (!m) continue;
      const raw = m[2].toLowerCase().replace(/\s+/g, ' ');
      const source = PRETTY[raw] ?? (raw.length <= 4 ? raw.toUpperCase() : raw.replace(/\b\w/g, (c) => c.toUpperCase()));
      const ending = ENDING_RE.exec(l.description)?.[1] ?? null;
      const key = `${source}|${ending ?? ''}`;
      const b = by.get(key) ?? { source, ending, php: 0, count: 0 };
      b.php += l.amount;
      b.count += 1;
      by.set(key, b);
   }
   return [...by.values()].map((b) => ({ ...b, php: Math.round(b.php) })).sort((a, b) => b.php - a.php);
};

/** The longest stretch with no dated line inside [from, to], or null (under 7 days). Pure. */
export const longestGapOf = (dates: string[]): { from: string; to: string; days: number } | null => {
   const ds = [...new Set(dates.filter((d) => ISO.test(d)))].sort();
   let best: { from: string; to: string; days: number } | null = null;
   for (let i = 1; i < ds.length; i++) {
      const days = Math.round((t(ds[i]) - t(ds[i - 1])) / DAY) - 1;
      if (days >= 7 && (!best || days > best.days)) best = { from: iso(t(ds[i - 1]) + DAY), to: iso(t(ds[i]) - DAY), days };
   }
   return best;
};

const item = (code: GapCode, team: string, en: string, fil: string): GapItem => ({ code, team, en, fil });

/** "Nov 1–15", "Oct 26–Nov 10". Pure. */
export const cutoffLabel = (a: string, b: string) => (a.slice(0, 7) === b.slice(0, 7) ? `${day(a)}–${Number(b.slice(8, 10))}` : `${day(a)}–${day(b)}`);

/**
 * The other cut-off of a one-cut-off payslip (YYYY-MM-DD dates). Paid on the 15th and 30th (1–15 / 16–end): the
 * other half of the same month. Any other cut-off (every two weeks, the 11th–24th…): the payslip right after it,
 * or right before when the next isn't out yet. Pure.
 */
export const otherCutoff = (s: string, e: string, today: string): { from: string; to: string } => {
   const ym = s.slice(0, 7);
   const sd = Number(s.slice(8, 10));
   const ed = Number(e.slice(8, 10));
   const len = Math.round((t(e) - t(s)) / DAY) + 1;
   return sd === 1 && ed >= 14 && ed <= 16 && e.slice(0, 7) === ym
      ? { from: `${ym}-16`, to: `${ym}-${lastDayOf(s)}` }
      : sd >= 15 && sd <= 17 && ed >= 28 && e.slice(0, 7) === ym
        ? { from: `${ym}-01`, to: `${ym}-15` }
        : t(e) + len * DAY <= t(today)
          ? { from: iso(t(e) + DAY), to: iso(t(e) + len * DAY) }
          : { from: iso(t(s) - len * DAY), to: iso(t(s) - DAY) };
};

/** What is missing, most useful first, at most 2. Pure. */
export const proofGaps = (input: GapInput): GapItem[] => {
   const today = input.today;
   const out: GapItem[] = [];
   const docs = input.docs;
   const payslips = docs.filter((d) => d.kind === 'payslip');
   const histories = docs.filter((d) => d.kind === 'history');

   // 1. Too old: the newest thing they sent ends more than 45 days ago.
   const ends = docs.map((d) => d.to ?? d.period_end).filter((d): d is string => !!d && ISO.test(d));
   const newest = ends.sort().pop();
   if (newest && t(today) - t(newest) > 45 * DAY) {
      out.push(
         item(
            'too_old',
            `Newest proof ends ${day(newest)} — asked for the latest month`,
            `Your proof ends on ${day(newest)}. Please send the latest month, up to today.`,
            `Hanggang ${day(newest)} lang ang proof mo. Paki-send ang pinakabagong buwan, hanggang ngayon.`
         )
      );
   }

   // 2. One payslip of a twice-a-month pay: ask for the other cut-off, with its dates. Not when the proof is
   //    too old: the latest month is the ask, and an old payslip's other cut-off is old too (2026-12-02).
   const old = out.some((i) => i.code === 'too_old');
   const halves = payslips.filter((p) => p.period_start && p.period_end && ISO.test(p.period_start) && ISO.test(p.period_end));
   const short = halves.filter((p) => (t(p.period_end!) - t(p.period_start!)) / DAY + 1 <= 17);
   if (!old && short.length === 1 && halves.length === 1) {
      const p = short[0];
      const s = p.period_start!;
      const e = p.period_end!;
      const other = otherCutoff(s, e, today);
      const span = cutoffLabel;
      const label = span(other.from, other.to);
      out.push(
         item(
            'payslip_other_half',
            `Payslip covers ${span(s, e)} only (one cut-off) — asked for ${label}`,
            `Your payslip is for ${span(s, e)}. Please also send your payslip for the other cut-off, ${label}.`,
            `Ang payslip mo ay para sa ${span(s, e)}. Paki-send din ang payslip mo sa kabilang cut-off, ${label}.`
         )
      );
   } else if (!old && payslips.length === 1 && !halves.length && payslips[0].period_days != null && payslips[0].period_days <= 17) {
      // One payslip for about half a month, dates not kept: ask for the other cut-off without inventing dates.
      out.push(
         item(
            'payslip_other_half',
            `Payslip covers ${payslips[0].period_days} days (one cut-off) — asked for the other cut-off`,
            'Your payslip covers one cut-off (about half a month). Please also send your payslip for the other cut-off of the same month.',
            'Isang cut-off lang ang payslip mo (mga kalahating buwan). Paki-send din ang payslip mo sa kabilang cut-off ng parehong buwan.'
         )
      );
   }

   // 3. A history that covers only part of the last 30 days: the exact dates still missing.
   const h = histories.filter((d) => d.from && d.to && ISO.test(d.from) && ISO.test(d.to)).sort((a, b) => t(b.to!) - t(a.to!))[0];
   if (h && t(today) - t(h.to!) <= 10 * DAY) {
      const want = iso(t(today) - 30 * DAY);
      if (t(h.from!) - t(want) >= 5 * DAY) {
         const until = iso(t(h.from!) - DAY);
         out.push(
            item(
               'history_dates',
               `History shows ${day(h.from!)}–${day(h.to!)} only — asked for ${day(want)}–${day(until)}`,
               `Your screenshots show ${day(h.from!)} to ${day(h.to!)}. Please scroll down further and also send ${day(want)} to ${day(until)}, every screen.`,
               `Ang screenshots mo ay mula ${day(h.from!)} hanggang ${day(h.to!)}. Paki-scroll pa pababa at i-send din ang ${day(want)} hanggang ${day(until)}, lahat ng screen.`
            )
         );
      } else if (h.longest_gap && h.longest_gap.days >= 7) {
         const g = h.longest_gap;
         out.push(
            item(
               'history_hole',
               `Nothing shows ${day(g.from)}–${day(g.to)} (${g.days} days) — asked if screens were skipped`,
               `Nothing shows between ${day(g.from)} and ${day(g.to)}. If you skipped those screens, please send them too.`,
               `Walang nakikita mula ${day(g.from)} hanggang ${day(g.to)}. Kung may na-skip kang screens, paki-send din.`
            )
         );
      }
   }

   // 4. Most money in came from one bank account: we can't see who sent it (their own salary account? a
   //    relative?), so ask for that account's month. Only when it's a real part of what came in.
   for (const d of histories) {
      // Own-name transfers ("Transfer from <their full name>"): money they moved from another account of theirs.
      const own = (d.largest_in ?? []).filter((x) => x.php > 0 && strongName(x.text, input.name));
      const ownPhp = own.reduce((n, x) => n + x.php, 0);
      const total = d.money_in ?? 0;
      if (ownPhp >= 2000 && total > 0 && ownPhp / total >= 0.3) {
         out.push(
            item(
               'own_transfer',
               `${peso(ownPhp)} of ${peso(total)} in was sent from another account in their own name (${own.length}×) — asked for that account's month`,
               `${peso(ownPhp)} came in from another account in your own name. Please send that account's history for the same month, so we can see where the money comes from (like your salary).`,
               `${peso(ownPhp)} ang pumasok mula sa isa mo pang account na nakapangalan sa iyo. Paki-send ang history ng account na iyon sa parehong buwan, para makita namin kung saan galing ang pera (tulad ng sweldo mo).`
            )
         );
         break;
      }
      // Older reads keep only the 3 largest deposits: a lower bound for the bank totals.
      const bank = d.bank_in?.length ? d.bank_in : bankInOf((d.largest_in ?? []).map((x) => ({ amount: x.php, description: x.text })));
      const top = bank[0];
      if (!top || total <= 0 || top.php < 2000 || top.php / total < 0.3) continue;
      const acct = `${top.source} account${top.ending ? ` ending ${top.ending}` : ''}`;
      out.push(
         item(
            'bank_source',
            `${peso(top.php)} of ${peso(total)} in came from a ${acct} (${top.count}×) — asked for that account's month`,
            `${peso(top.php)} came into your account from a ${acct}. Please send that ${top.source} account's history for the same month, so we can see where the money comes from.`,
            `${peso(top.php)} ang pumasok mula sa ${top.source} account${top.ending ? ` na nagtatapos sa ${top.ending}` : ''}. Paki-send ang history ng ${top.source} account na iyon sa parehong buwan, para makita namin kung saan galing ang pera.`
         )
      );
      break;
   }

   // 5. The proof is in someone else's name.
   const other = docs.find((d) => sameName(d.holder, input.name) === false);
   if (other?.holder) {
      out.push(
         item(
            'not_their_name',
            `Proof is in another name (${other.holder})`,
            `This proof is under the name ${other.holder}. Please send your own account's history, or tell us who ${other.holder} is to you.`,
            `Ang proof na ito ay nakapangalan kay ${other.holder}. Paki-send ang history ng sarili mong account, o sabihin kung sino si ${other.holder} sa iyo.`
         )
      );
   }

   // Most useful first: wrong name, then old, then the other half / dates, then the source.
   const order: GapCode[] = ['not_their_name', 'too_old', 'payslip_other_half', 'history_dates', 'own_transfer', 'bank_source', 'history_hole'];
   return out.sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code)).slice(0, 2);
};

// ── From what a pre-screening stored ───────────────────────────────────────────────────────────────

type ReadLike = {
   readable?: boolean;
   doc_type?: string | null;
   holder_name?: string | null;
   period_start?: string | null;
   period_end?: string | null;
   period_days?: number | null;
   history?: { from?: string | null; to?: string | null; money_in?: number | null; largest_in?: Array<{ php: number; date?: string | null; text: string }> } | null;
   bank_in?: BankIn[];
   history_hole?: { from: string; to: string; days: number } | null;
};

/** One stored read (an income-questions card, or the grader's proof read) as the facts proofGaps uses. Pure. */
export const gapDocOf = (r: ReadLike | null | undefined): GapDoc | null => {
   if (!r?.readable) return null;
   const payslip = r.doc_type === 'payslip';
   return {
      kind: payslip ? 'payslip' : 'history',
      holder: r.holder_name ?? null,
      period_start: r.period_start ?? null,
      period_end: r.period_end ?? null,
      period_days: r.period_days ?? null,
      ...(payslip
         ? {}
         : {
              from: r.history?.from ?? r.period_start ?? null,
              to: r.history?.to ?? r.period_end ?? null,
              money_in: r.history?.money_in ?? null,
              bank_in: r.bank_in ?? [],
              largest_in: r.history?.largest_in ?? [],
              longest_gap: r.history_hole ?? null
           })
   };
};

/** Today in Manila, YYYY-MM-DD. */
export const manilaToday = (now = Date.now()) => new Date(now + 8 * 3_600_000).toISOString().slice(0, 10);

/**
 * What is missing for one pre-screening, from its income-questions reads (proof and GCash cards), else the
 * grader's proof read. Philippines only (the asks are English + Taglish). Pure.
 */
export const gapsForPreScreening = (
   row: { name: string | null; intake_reads?: Record<string, ReadLike | null> | null; grade?: { income?: { read?: ReadLike | null } | null } | null },
   opts: { today?: string; market?: string | null } = {}
): GapItem[] => {
   if (opts.market === 'ID') return [];
   const reads = row.intake_reads ?? {};
   const graded = row.grade?.income?.read ?? null;
   // A payslip card read before its dates were kept: the grader read the same payslip, with its dates.
   const proof = reads.proof && !reads.proof.period_start && graded?.doc_type === 'payslip' && reads.proof.doc_type === 'payslip'
      ? { ...reads.proof, period_start: graded.period_start ?? null, period_end: graded.period_end ?? null }
      : reads.proof;
   const docs = [gapDocOf(proof), gapDocOf(reads.gcash)].filter((d): d is GapDoc => !!d);
   if (!docs.length) {
      const g = gapDocOf(graded);
      if (g) docs.push(g);
   }
   return docs.length ? proofGaps({ today: opts.today ?? manilaToday(), name: row.name, docs }) : [];
};
