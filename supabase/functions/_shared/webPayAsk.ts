// "Web Pay" again and again (webPays.ts): the link that asks them for their GCash history as a PDF, and who gets it.
//
// A GCash screenshot prints "Online Payment - Web Pay" and does not say who got the money. GCash's own PDF of the same days
// does (George, 2026-12-30; before, the link asked for a screenshot of one payment, and only for one day of ₱1,000 or more).
// Any run counts: three on one day or three within a week, whatever the amounts.
//
// The words are fixed, English only, never the AI's. They never name betting: it may just as well be three small bills.
// The runner is webPayAskRun.ts, the link is made by public.start_web_pay_proof, the switch is off by default. What stops an ask
// because we hold the PDF or asked enough: app_private.web_pay_ask_stop. Pure: no I/O, no clock.
import { GAMBLING_FLAG } from './incomeDocs.ts';
import type { Row } from './unnamedPays.ts';
import { isWebPayFind, mostWebRuns, savedWebRuns, type WebRun, webRuns } from './webPays.ts';

type Flag = { code?: unknown; severity?: unknown; detail?: unknown };
const flagsOf = (v: unknown): Flag[] => (Array.isArray(v) ? v.filter((f) => !!f && typeof f === 'object') : []);

/** A history row for the one list (app_private.paper_of_item, stillNeeded.ts paperOf). */
export const WEB_PAY_ITEM = 'web_pay_pdf';
/** `run` = the days the PDF has to cover: the database settles the link by them. Never shown. */
export type WebPayItem = { id: string; kind: 'proof'; label: string; hint: string; run: { from: string; to: string } };

/** What the link asks for. Pure. */
export const webPayItem = (run: { from: string; to: string }): WebPayItem => ({
   id: WEB_PAY_ITEM,
   kind: 'proof',
   label: 'Your GCash history as a PDF, last 30 days',
   hint: 'Some payments in your GCash screenshots do not show who got the money. The PDF from GCash does. In GCash: Transactions, then Request transaction history. GCash emails it to you.',
   run
});

export type WebPayPaper = { runs: WebRun[]; from: 'income' | 'read' };

/** The link asks for the last 30 days, and they need a few days to send it: an older run would not be on that PDF. */
export const WEB_RUN_DAYS = 25;
const manilaDay = (at: number) => new Date(at + 8 * 3_600_000).toISOString().slice(0, 10);

/** The runs to ask about: the one with the most payments, and the days of all of them. Null = none. Pure. */
export const pickWebPay = (papers: readonly WebPayPaper[]): { run: WebRun; paper: WebPayPaper['from']; item: WebPayItem } | null => {
   const runs = mostWebRuns(papers.map((p) => p.runs)).sort((a, b) => b.n - a.n);
   const [run] = runs;
   if (!run) return null;
   const same = (r: WebRun) => r.d === run.d && r.to === run.to && r.n === run.n && r.php === run.php;
   const days = runs.flatMap((r) => [r.d, r.to ?? r.d]).sort();
   return {
      run,
      paper: papers.find((p) => p.runs.some(same))?.from ?? 'read',
      item: webPayItem({ from: days[0], to: days[days.length - 1] })
   };
};

export type DocRow = {
   user_id: string | null;
   status: string | null;
   decision: string | null;
   created_at: string;
   flags: unknown;
   transactions: unknown;
};
export type ScanRow = { user_id: string | null; origin: string | null; created_at: string; web_pays: unknown };
export type UserRow = {
   id: string;
   is_test: boolean | null;
   market: string | null;
   account_status: string | null;
   loan_access_status: string | null;
   blocked_for_good_at: string | null;
   ghosted_at: string | null;
   messenger_psid: string | null;
};
export type WebPayAsk = { user_id: string; contact_id: string | null; run: WebRun; paper: WebPayPaper['from']; item: WebPayItem };

/** Papers of this age count. */
export const WEB_ASK_DAYS = 7;
const DAY = 86_400_000;

/** Whose papers show such a run, lately enough for the PDF to show it, the newest paper first. Pure. */
export const webPayPapers = (docs: readonly DocRow[], scans: readonly ScanRow[], now: number): Map<string, WebPayPaper[]> => {
   const lately = (r: { created_at: string }) => Date.parse(r.created_at) > now - WEB_ASK_DAYS * DAY;
   const since = manilaDay(now - WEB_RUN_DAYS * DAY);
   const recent = (runs: WebRun[]) => runs.filter((r) => r.d >= since);
   const found: Array<WebPayPaper & { user: string; at: string }> = [];
   for (const d of docs) {
      if (!d.user_id || d.status !== 'done' || d.decision === 'declined' || !lately(d) || !flagsOf(d.flags).some(isWebPayFind)) continue;
      const rows = (Array.isArray(d.transactions) ? d.transactions : []) as Row[];
      found.push({ user: d.user_id, at: d.created_at, from: 'income', runs: recent(webRuns(rows)) });
   }
   for (const s of scans) {
      // The copy of a paper from the list above: that row decides, also when it was declined.
      if (!s.user_id || s.origin === 'income_doc' || !lately(s)) continue;
      found.push({ user: s.user_id, at: s.created_at, from: 'read', runs: recent(savedWebRuns(s.web_pays)) });
   }
   const by = new Map<string, WebPayPaper[]>();
   for (const { user, runs, from } of found.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)))
      if (runs.length) by.set(user, [...(by.get(user) ?? []), { runs, from }]);
   return by;
};

/** The same as in public.start_web_pay_proof, which looks once more. A yes to borrow is still open. Pure. */
const isOpen = (u: UserRow) =>
   !u.is_test &&
   u.market !== 'ID' &&
   u.loan_access_status !== 'rejected' &&
   !u.blocked_for_good_at &&
   !u.ghosted_at &&
   u.account_status === 'active';
/** Betting found by name on a paper: other questions already ask about it. Pure. */
export const hasNamedBets = (flags: unknown): boolean => flagsOf(flags).some((f) => f.code === GAMBLING_FLAG && f.severity === 'red');

/** Who can be asked, and for what. `skip` = betting by name, or asked before. Pure. */
export const whoToAsk = (papers: ReadonlyMap<string, WebPayPaper[]>, users: readonly UserRow[], skip: ReadonlySet<string>): WebPayAsk[] => {
   const byId = new Map(users.map((u) => [u.id, u]));
   return [...papers].flatMap(([user_id, theirs]) => {
      const u = byId.get(user_id);
      const pick = u && isOpen(u) && !skip.has(user_id) ? pickWebPay(theirs) : null;
      return u && pick ? [{ user_id, contact_id: u.messenger_psid, ...pick }] : [];
   });
};
