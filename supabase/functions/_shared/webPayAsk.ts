// "Web Pay" again and again on one day (webPays.ts): the link that asks them for a screenshot of one of those payments, and
// who gets it (George, 2026-12-28: can't you just send them a Messenger message about it).
//
// GCash's own list does not say who got the money. The screen of one payment does. Before this only the team was told, and a
// person had to ask. A link and not "send it here": photos in the chat are not asked for any more (messengerPhotoIntake.ts),
// and one receipt there is answered with "this is not proof of income" (receiptBets.ts).
//
// The words are fixed, English only, never the AI's. They never name betting: it may just as well be three small bills.
// The runner is webPayAskRun.ts, the link is made by public.start_web_pay_proof, the switch is off by default.
// Pure: no I/O, no clock.
import type { PickedPayment } from './agentProof.ts';
import { GAMBLING_FLAG } from './incomeDocs.ts';
import { paysOnce, type Row } from './unnamedPays.ts';
import { isWebPay, isWebPayFind, mostWebRuns, savedWebRuns, type WebRun, webRuns } from './webPays.ts';

type Flag = { code?: unknown; severity?: unknown; detail?: unknown };
const flagsOf = (v: unknown): Flag[] => (Array.isArray(v) ? v.filter((f) => !!f && typeof f === 'object') : []);

export const WEB_PAY_ITEM = 'web_pay_screen';
export type WebPayItem = { id: string; kind: 'proof'; label: string; hint: string; list?: PickedPayment[] };
const MOST_LISTED = 5;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayForThem = (d: string): string => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

/** What the link asks for. No list = we only know the day, not the payments. Pure. */
export const webPayItem = (day: string, list: PickedPayment[]): WebPayItem => ({
   id: WEB_PAY_ITEM,
   kind: 'proof',
   label: 'Screenshot of one Web Pay payment',
   hint: list.length
      ? 'Your GCash history shows online payments (“Web Pay”) but not who got the money. Open one of the payments below in your GCash app and send a screenshot of it.'
      : `Your GCash history shows online payments (“Web Pay”) on ${dayForThem(day)} but not who got the money. Open one of them in your GCash app and send a screenshot of it.`,
   ...(list.length ? { list } : {})
});

/** The Web Pay payments of one day in one history, the largest first, at most five. Pure. */
export const webPaysOf = (rows: readonly Row[] | null | undefined, day: string): PickedPayment[] =>
   paysOnce(rows, (amount, r) => amount < 0 && isWebPay(r))
      .filter((p) => p.d === day)
      .sort((a, b) => b.php - a.php)
      .slice(0, MOST_LISTED)
      // k starts with the printed time when there is one (unnamedPays.ts). The page needs a name: the line has only this one.
      .map((p) => ({ php: p.php, who: 'Web Pay', day: p.d, at: /^t(\d\d:\d\d)/.exec(p.k)?.[1] ?? null }));

/** `rows` null = only the runs were saved, not the lines. */
export type WebPaper = { runs: WebRun[]; rows: readonly Row[] | null };
/** Less than this on all such days of a paper together is small change: they are not asked. */
export const WEB_PAY_ASK_MIN_PHP = 1000;
/** Is it enough money to ask about? Every day with a run in this one paper counts. Pure. */
export const isEnough = (paper: Pick<WebPaper, 'runs'>): boolean =>
   paper.runs.reduce((sum, r) => sum + Math.round(r.php * 100), 0) >= WEB_PAY_ASK_MIN_PHP * 100;

/** The day to ask about: the most payments, then the most money. With it what the link asks for. Pure. */
export const pickWebPay = (papers: readonly WebPaper[]): { run: WebRun; item: WebPayItem } | null => {
   const run = mostWebRuns(papers.map((p) => p.runs)).sort((a, b) => b.n - a.n)[0];
   if (!run) return null;
   const same = (r: WebRun) => r.d === run.d && r.n === run.n && r.php === run.php;
   const paper = papers.find((p) => p.rows && p.runs.some(same));
   return { run, item: webPayItem(run.d, webPaysOf(paper?.rows, run.d)) };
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
export type WebPayAsk = { user_id: string; contact_id: string | null; run: WebRun; item: WebPayItem };

/** Papers of this age count. */
export const WEB_ASK_DAYS = 7;
const DAY = 86_400_000;

/** The link asks about one day. A run over a week (webPays.ts, 2026-12-30) only tells the team, it asks nobody. Pure. */
const oneDay = (r: WebRun) => !r.to;

/** Whose papers show such a run, the newest paper first. Pure. */
export const webPayPapers = (docs: readonly DocRow[], scans: readonly ScanRow[], now: number): Map<string, WebPaper[]> => {
   const lately = (r: { created_at: string }) => Date.parse(r.created_at) > now - WEB_ASK_DAYS * DAY;
   const found: Array<WebPaper & { user: string; at: string }> = [];
   for (const d of docs) {
      if (!d.user_id || d.status !== 'done' || d.decision === 'declined' || !lately(d) || !flagsOf(d.flags).some(isWebPayFind)) continue;
      const rows = (Array.isArray(d.transactions) ? d.transactions : []) as Row[];
      found.push({ user: d.user_id, at: d.created_at, rows, runs: webRuns(rows).filter(oneDay) });
   }
   for (const s of scans) {
      // The copy of a paper from the list above: that row decides, also when it was declined.
      if (!s.user_id || s.origin === 'income_doc' || !lately(s)) continue;
      found.push({ user: s.user_id, at: s.created_at, rows: null, runs: savedWebRuns(s.web_pays).filter(oneDay) });
   }
   const by = new Map<string, WebPaper[]>();
   for (const { user, runs, rows } of found.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)))
      if (runs.length) by.set(user, [...(by.get(user) ?? []), { runs, rows }]);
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

/**
 * Who can be asked, and for what. `skip` = betting by name, or asked before. `small` = how many are left out because no paper
 * of theirs shows enough money. Pure.
 */
export const whoToAsk = (
   papers: ReadonlyMap<string, WebPaper[]>,
   users: readonly UserRow[],
   skip: ReadonlySet<string>
): { asks: WebPayAsk[]; small: number } => {
   const byId = new Map(users.map((u) => [u.id, u]));
   const asks: WebPayAsk[] = [];
   let small = 0;
   for (const [user_id, theirs] of papers) {
      const u = byId.get(user_id);
      if (!u || !isOpen(u) || skip.has(user_id)) continue;
      const pick = pickWebPay(theirs.filter(isEnough));
      if (pick) asks.push({ user_id, contact_id: u.messenger_psid, ...pick });
      else small++;
   }
   return { asks, small };
};
