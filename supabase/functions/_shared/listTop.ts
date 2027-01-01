// Is the newest end of a money history in the photos? (2026-12-31)
//
// A list that ends on 23 Dec and was sent on 31 Dec: nothing happened since, or the last week was left out? The dates alone do
// not say. The photos often do: at the very top of the list the app shows its balance, an "As of" line or a banner above the
// first row; further down a row is cut in half at the edge. The photo reader writes that down, for each picture.
//
// It is RECORDED only: on the read (extracted.list_top, extracted.as_of), for the fix card (`saw`, app_private.paper_saw)
// and as one line for the team. No rule counts with it (history_until, history_month_ok, the asks). A read without it is
// what every read was before. Only for screenshots of a history: a PDF prints its own period.
// Pure, and it imports nothing, not even a type: claudeLine.ts has it, and the website's type check reads that file.

export type ListTop = 'shown' | 'not_shown';
/** What one picture says. */
export type PageTop = { top?: ListTop; as_of?: string };

/**
 * For the reader, at the end of photoReader.PHOTO_NOTE. The words are also what claudeLine.ts takes off to find a question
 * that was asked before they existed: a change here changes every question of the photo reader.
 */
export const LIST_TOP_NOTE = ` Two more top-level facts about a transaction history. Copy what you see. Never guess: leave a key out when you are not sure. "list_top" says if the newest end of the whole list is in this picture. "shown": the newest rows are on top, and above the first row, whole and not cut, you see what an app shows only at the very start of its list (the balance, an "As of" or "Updated" line, a banner or the buttons of the screen). "not_shown": the newest rows are on top and the list goes on above this picture (the picture starts in the middle of the list, or the first row is cut in half at the top edge or under the title bar). Leave "list_top" out when the oldest row is on top, when a month, a date range, a search or a filter is chosen on the screen, or when there is only a title bar above a whole first row: a title bar can stay there while the list moves. "as_of": the date printed on the app's own screen that says when this list was shown or updated ("As of 31 Dec 2026, 10:30 AM"), as YYYY-MM-DD. Leave "as_of" out when no such date, with its year, is printed. Never the clock of the phone, a date in or above the rows, or a period that was chosen.`;

const day = (v: unknown): string | null => {
   const d = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
   const at = d ? new Date(`${d}T00:00:00Z`) : null;
   return at && Number.isFinite(at.getTime()) && at.toISOString().slice(0, 10) === d ? d : null;
};
const HISTORY = new Set(['gcash_history', 'maya_history', 'bank_statement']);

/** One picture's answer: the fixed words and a real date, anything else is dropped. Nothing for a paper that is no history. Pure. */
export const pageTop = (raw: Record<string, unknown> | null | undefined): PageTop => {
   if (!raw || !HISTORY.has(String(raw.doc_type))) return {};
   const top = raw.list_top === 'shown' || raw.list_top === 'not_shown' ? raw.list_top : null;
   const as_of = day(raw.as_of);
   return { ...(top ? { top } : {}), ...(as_of ? { as_of } : {}) };
};

type Rows = { doc_type: string; transactions: readonly { date: string; page: number }[] };
/** The day of a row: the reader may write its time after it ("2026-12-23 10:14"). */
const rowDay = (t: { date: string }): string | null => day(String(t.date ?? '').slice(0, 10));
const newestOf = (rows: Rows['transactions']): string | null =>
   rows
      .map(rowDay)
      .filter((d): d is string => d !== null)
      .sort()
      .pop() ?? null;

/**
 * What all pictures of one account say. Only a picture with rows of the newest day can show the newest end: one of them that
 * does is enough (the same day can go on on the next picture). as_of = the newest one printed, never before the newest row or
 * after today. Pure.
 */
export const listTopOf = (doc: Rows, pages: ReadonlyMap<number, PageTop>, today: string): { list_top?: ListTop; as_of?: string } => {
   const newest = HISTORY.has(doc.doc_type) ? newestOf(doc.transactions) : null;
   if (!newest) return {};
   const on = (rows: Rows['transactions']) => [...new Set(rows.map((t) => t.page))].flatMap((p) => pages.get(p) ?? []);
   const tops = on(doc.transactions.filter((t) => rowDay(t) === newest)).map((p) => p.top);
   const list_top = tops.includes('shown') ? 'shown' : tops.includes('not_shown') ? 'not_shown' : null;
   const as_of = on(doc.transactions)
      .flatMap((p) => p.as_of ?? [])
      .filter((d) => d >= newest && d <= today)
      .sort()
      .pop();
   return { ...(list_top ? { list_top } : {}), ...(as_of ? { as_of } : {}) };
};

/** The read with those facts on it, each account on its own. No picture said anything = the same read. Pure. */
export const withListTop = <A extends Rows, D extends Rows & { readable: boolean; accounts?: A[] }>(
   doc: D,
   pages: ReadonlyMap<number, PageTop>,
   today: string
): D => {
   if (!doc.readable || !pages.size) return doc;
   return {
      ...doc,
      ...listTopOf(doc, pages, today),
      ...(doc.accounts?.length ? { accounts: doc.accounts.map((a) => ({ ...a, ...listTopOf(a, pages, today) })) } : {})
   };
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayWords = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

export const LIST_TOP_CHECK = 'list_top';
type Told = Rows & { institution: string | null; list_top?: ListTop; as_of?: string };
type Check = { key: string; label: string; status: 'pass' | 'warn' | 'fail' | 'skip'; notes: string[] };
/**
 * The team's line, or null: a list that ends before the day it was sent, and what its photos say about the days after. A check that
 * neither passes nor fails, as paperAskWords.withWanted: never in `flags`, where one more line would change what counts. Pure.
 */
export const listTopCheck = (
   doc: Told & { accounts?: Told[] },
   sentDay: string
): Check | null => {
   const accounts: Told[] = [doc, ...(doc.accounts ?? [])];
   const notes = accounts.flatMap((a) => {
      const newest = newestOf(a.transactions);
      if (!a.list_top || !newest || newest >= sentDay) return [];
      const words =
         a.list_top === 'shown'
            ? `The top of the list is showing${a.as_of ? `, as of ${dayWords(a.as_of)}` : ''}: nothing newer than ${dayWords(newest)}.`
            : `The photos start in the middle of the list: there may be rows after ${dayWords(newest)}.`;
      return [accounts.length > 1 && a.institution ? `${a.institution}: ${words}` : words];
   });
   return notes.length ? { key: LIST_TOP_CHECK, label: 'Newest days', status: 'skip', notes } : null;
};
