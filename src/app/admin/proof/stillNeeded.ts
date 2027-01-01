import { ALSO_WALLET_ITEM, alsoWalletHint, PAY_ACCOUNT_ITEM, payAccountHint, PROOF_PRESETS, type ProofItem } from '@/lib/proofRequests';

// "Before you ask" in the box that makes a link by hand (ProofRequestComposer): what they already sent, which days are
// missing, and what we asked in the last 24 hours, so nobody asks for the same paper again and again. The facts come from the database
// function admin_still_needed; here they are only read and put in words. Pure.

export type DayRange = { from: string; to: string };
/** The one account whose days the rule counts; days of another account do not fill the gaps. */
export type HistoryAccount = 'gcash' | 'maya' | 'bank';
/** A file that came in and is not read yet. `door`: 'form' | 'documents' | 'messenger_file' | 'messenger'. */
export type ReceivedFile = {
   at: string;
   door: string;
   files: number;
   /** The row it is saved in. */
   ref?: string;
   /** We do not know which paper it is: the paper is still 'missing', and this file may be it. */
   unsure?: boolean;
};
export type NeededPaper = {
   id: string;
   label: string;
   done: boolean;
   /** Only on the history; null = not known. */
   account: HistoryAccount | null;
   have: DayRange[];
   /** Empty on a history that is not done = nothing we have adds up with another file, so no single days are named. */
   missing: DayRange[];
   /** Asks of the last 24 hours only. */
   asked: number;
   /**
    * They sent it in the app, or answered about it there ("I have no electric bill", "paid in cash", another proof), and
    * it waits for one of you. Not missing: there is nothing more to ask them for.
    */
   waits: boolean;
   /** 'claude' = sent, and our reader has it: nobody of you has to look. Left out when the database does not say. */
   wait?: string;
   /** With "not enough": the one thing to fix ('cut_off', 'short_history', …). */
   code?: string;
   /** The unread file that is this paper, or may be it (`unsure`). */
   received?: ReceivedFile;
};
export type PastAsk = { at: string; by: 'team' | 'app' | 'ai'; words: string };
export type StillNeeded = { papers: NeededPaper[]; asks: PastAsk[]; openLinks: number };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const isDate = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isAccount = (v: unknown): v is HistoryAccount => v === 'gcash' || v === 'maya' || v === 'bank';
/** Null = a day we cannot read. Leaving it out would say "one whole month" or name the wrong days. */
const ranges = (v: unknown): DayRange[] | null => {
   const list = (Array.isArray(v) ? v : v == null ? [] : [null]).map((r) =>
      isObject(r) && isDate(r.from) && isDate(r.to) ? { from: r.from, to: r.to } : null
   );
   return list.every((r) => r !== null) ? list : null;
};

/** The fields an older database does not send: only there when they are. A shape we don't know is left out. */
const extrasOf = (p: Record<string, unknown>): Pick<NeededPaper, 'wait' | 'code' | 'received'> => ({
   ...(typeof p.wait === 'string' ? { wait: p.wait } : {}),
   ...(typeof p.code === 'string' ? { code: p.code } : {}),
   ...(isObject(p.received) && typeof p.received.at === 'string' && typeof p.received.door === 'string'
      ? {
           received: {
              at: p.received.at,
              door: p.received.door,
              files: count(p.received.files),
              ...(typeof p.received.ref === 'string' ? { ref: p.received.ref } : {}),
              ...(p.received.unsure === true ? { unsure: true } : {})
           }
        }
      : {})
});

/** The answer of admin_still_needed; a broken row is left out. Null = not the shape we know, so show nothing. Pure. */
export function parseStillNeeded(raw: unknown): StillNeeded | null {
   if (!isObject(raw) || !Array.isArray(raw.papers)) return null;
   const papers: NeededPaper[] = [];
   for (const p of raw.papers) {
      if (!isObject(p) || typeof p.id !== 'string' || typeof p.label !== 'string' || !p.label.trim() || typeof p.done !== 'boolean')
         continue;
      const [have, missing] = [ranges(p.have), ranges(p.missing)];
      if (!have || !missing) return null;
      papers.push({
         id: p.id,
         label: p.label.trim(),
         done: p.done,
         account: isAccount(p.account) ? p.account : null,
         have,
         missing,
         asked: count(p.asked),
         waits: !p.done && (p.state === 'waiting_team' || p.state === 'reading'),
         ...extrasOf(p)
      });
   }
   return {
      papers,
      asks: (Array.isArray(raw.asks) ? raw.asks : [])
         .flatMap((a): PastAsk[] =>
            isObject(a) && isDate(a.at) && (a.by === 'team' || a.by === 'app' || a.by === 'ai')
               ? [{ at: a.at, by: a.by, words: typeof a.words === 'string' ? a.words : '' }]
               : []
         )
         // One message typed in the chat that asks for two papers comes as two rows with the same words: one line.
         .filter((a, n, all) => all.findIndex((b) => b.at === a.at && b.by === a.by && b.words === a.words) === n),
      openLinks: count(raw.open_links)
   };
}

const HISTORY = 'papers_history';
/** Which item of a link is which paper: the same list as the database (app_private.paper_of_item), nothing looser. */
const PAPER_OF_ITEM: Record<string, string> = {
   wallet: HISTORY,
   cf_bank: HISTORY,
   papers_history: HISTORY,
   papers_payslips: 'papers_payslips',
   cf_payslips: 'papers_payslips',
   papers_bill: 'papers_bill',
   cf_bills: 'papers_bill',
   papers_electric: 'papers_electric',
   papers_gscore: 'papers_gscore',
   cf_gscore: 'papers_gscore',
   papers_pay_lands: 'papers_pay_lands'
};
export const paperOfItem = (itemId: string): string | null => PAPER_OF_ITEM[itemId] ?? null;

/** Near a paper, but not the same: an ID card proves the job too, a water bill the address. So only a word on what is on file. */
const NEAR_PAPER: Record<string, { paper: string; onFile: string }> = {
   work: { paper: 'papers_payslips', onFile: 'On file: payslips for the whole month.' },
   address: { paper: 'papers_electric', onFile: 'On file: their electric bill.' }
};

const day = (d: string) => new Date(d).toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });
const rangeText = ({ from, to }: DayRange) => (day(from) === day(to) ? day(from) : `${day(from)}–${day(to)}`);
/** For the team: "Nov 28–Dec 16, Dec 29". Pure. */
export const daysText = (list: DayRange[]) => list.map(rangeText).join(', ');
/** In a sentence for them: "Nov 28–Dec 16, Dec 20 and Dec 29". Pure. */
export function daysInWords(list: DayRange[]): string {
   const parts = list.map(rangeText);
   return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : (parts[0] ?? '');
}
/** "Oct 1 and Dec 29": the first and the last day of all of them. */
const between = (list: DayRange[]) => {
   const first = list.reduce((a, r) => (Date.parse(r.from) < Date.parse(a) ? r.from : a), list[0].from);
   const last = list.reduce((a, r) => (Date.parse(r.to) > Date.parse(a) ? r.to : a), list[0].to);
   return `${day(first)} and ${day(last)}`;
};

const ACCOUNT_NAME: Record<HistoryAccount, string> = { gcash: 'GCash', maya: 'Maya', bank: 'bank' };
const historyName = ({ account }: NeededPaper) => (account ? `${ACCOUNT_NAME[account]} history` : 'history');

/** One line under "On file". Pure. */
export function onFileLine(paper: NeededPaper): string {
   const tick = paper.done ? '✓ ' : '';
   if (!paper.have.length) return `${tick}${paper.label}`;
   return `${tick}${paper.id === HISTORY ? historyName(paper) : paper.label}: ${daysText(paper.have)}`;
}
/** One line under "Waiting for one of you". Pure. */
export const waitingLine = (paper: NeededPaper): string => `${paper.label}: sent or answered in the app`;
const DOOR: Record<string, string> = { form: 'the loan form', documents: 'the Documents page', messenger_file: 'Messenger', messenger: 'Messenger' };
/** The unread file of this paper: "by Messenger yesterday at 21:32". Null = there is none, or it came by a door we do not know. */
const cameIn = ({ received }: NeededPaper, now: Date): string | null => {
   if (!received || !DOOR[received.door]) return null;
   const came = new Date(received.at);
   const at = came.toLocaleTimeString('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit' });
   const manilaDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
   const daysAgo = Math.round((Date.parse(manilaDay(now)) - Date.parse(manilaDay(came))) / 86_400_000);
   const [month, date] = day(received.at).split(' ');
   const when = daysAgo === 0 ? '' : daysAgo === 1 ? 'yesterday ' : `on ${date} ${month} `;
   return `by ${DOOR[received.door]} ${when}at ${at}`;
};
const mayBeWords = (came: string) => `A file came in${came} and is not read yet. It may be this paper.`;
/** The same on a paper that is still missing: that file may be it. Empty = there is none. */
const mayBeIn = (paper: NeededPaper, now: Date): string => {
   const came = cameIn(paper, now);
   return came ? `. ${mayBeWords(` ${came}`)}` : '';
};
/** One line under "Still missing". Pure. */
export const missingLine = (paper: NeededPaper, now: Date = new Date()): string => `${missingWords(paper)}${mayBeIn(paper, now)}`;
function missingWords(paper: NeededPaper): string {
   if (paper.id !== HISTORY) return paper.missing.length ? `${paper.label}: ${daysText(paper.missing)}` : paper.label;
   if (!paper.missing.length) return 'history: one file that shows the whole month (26 days or more)';
   if (!paper.have.length) return `GCash or bank history: ${daysText(paper.missing)}`;
   return `${historyName(paper)}: ${daysText(paper.missing)}${paper.account ? ' (the same account)' : ''}`;
}

/** "9:32 pm" in Manila. Pure. */
export const askTime = (iso: string) =>
   new Date(iso)
      .toLocaleTimeString('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })
      .replace(/\s/g, ' ')
      .toLowerCase();

const WHO: Record<PastAsk['by'], string> = { team: 'Team', app: 'App', ai: 'AI' };
/** One line of "Asked in the last 24 hours". Pure. */
export function askLine(ask: PastAsk): string {
   const words = ask.words.replace(/\s+/g, ' ').trim();
   const short = words.length > 80 ? `${words.slice(0, 79).trimEnd()}…` : words;
   return [askTime(ask.at), WHO[ask.by], short].filter(Boolean).join(' · ');
}

/** Asked this often in 24 hours: a person decides, with a reason. */
const ASKED_ENOUGH = 3;
export type WhyAgain = 'have' | 'came' | 'often';
/**
 * Why asking for this paper again needs a reason: we have it, it came in and nobody has looked at it yet, or it was asked
 * for 3 times in 24 hours. Null = just ask. The database has the same rule in the same order (create_proof_request). Pure.
 */
export const whyAgain = (paper: NeededPaper): WhyAgain | null =>
   paper.done ? 'have' : paper.waits || paper.received ? 'came' : paper.asked >= ASKED_ENOUGH ? 'often' : null;
/** The words for it under a row. Pure. */
export const whyAgainText = (why: WhyAgain, paper: NeededPaper | undefined, now: Date = new Date()): string => {
   if (why === 'have') return 'We already have this.';
   if (why === 'often') return `Asked for ${Math.max(paper?.asked ?? 0, ASKED_ENOUGH)} times in the last 24 hours. A person decides: say why.`;
   // No file: "paid in cash", "I have no electric bill" and "I can't get this" wait for a person too.
   if (!paper?.received) return 'Sent or answered already. It waits for a look.';
   const by = cameIn(paper, now);
   const came = by ? ` ${by}` : '';
   return paper.received.unsure ? mayBeWords(came) : `Came in${came} and is being read.`;
};

export type AskWarning = { level: 'info' | 'have' | 'asked' | 'stop'; text: string };
/** What to say next to each chosen item, by item id. Nothing for a paper we do not know, or that nobody asked for. Pure. */
export function warningFor(
   chosenItemIds: string[],
   needed: StillNeeded | null | undefined,
   now: Date = new Date()
): Record<string, AskWarning> {
   const warnings: Record<string, AskWarning> = {};
   for (const id of chosenItemIds) {
      const near = NEAR_PAPER[id];
      const nearPaper = near && needed?.papers.find((p) => p.id === near.paper);
      if (near && nearPaper?.done) warnings[id] = { level: 'info', text: near.onFile };
      else if (nearPaper && whyAgain(nearPaper) === 'came') warnings[id] = { level: 'have', text: whyAgainText('came', nearPaper, now) };
      const paper = needed?.papers.find((p) => p.id === paperOfItem(id));
      if (!paper) continue;
      const { asked } = paper;
      // Asked as well as the history the list counts, so it is never "we have this".
      const also = id === ALSO_WALLET_ITEM;
      const why = also ? null : whyAgain(paper);
      if (why) warnings[id] = { level: why === 'often' ? 'stop' : 'have', text: whyAgainText(why, paper, now) };
      else if (asked >= ASKED_ENOUGH)
         warnings[id] = {
            level: 'stop',
            text: `Asked ${asked} times in the last 24 hours. The app no longer asks by itself: a chat or a call may work better.`
         };
      else if (asked > 0)
         warnings[id] = {
            level: 'asked',
            text: `Asked ${asked} ${asked === 1 ? 'time' : 'times'} in the last 24 hours. Ask only for what is still missing.`
         };
   }
   return warnings;
}

/** More stretches of days than this are too much to read: then only the first and the last day are named. */
const NAMED_MAX = 3;
/**
 * The fixed sentence that asks for the missing days (approved words: do not rephrase). Word for word the server's
 * historyAsk (supabase/functions/_shared/stillNeeded.ts), so a link made by hand and the app's own "Ask again" say the
 * same. Its longest form stays under the 200 letters the database keeps of a hint. Pure.
 */
export function historyAsk(paper: NeededPaper): string {
   const missing =
      paper.missing.length <= NAMED_MAX
         ? daysInWords(paper.missing)
         : `the ${paper.have.length ? 'other ' : ''}days between ${between(paper.missing)}`;
   if (!paper.have.length) return `Please send your GCash or bank history for ${missing}.`;
   const have = paper.have.length <= NAMED_MAX ? daysInWords(paper.have) : `some days between ${between(paper.have)}`;
   return paper.account
      ? `We have your ${historyName(paper)} for ${have}. Please send ${missing} too, from the same account.`
      : `We have your history for ${have}. Please send ${missing} too.`;
}

/** The form's item to ask for each paper with. Payslips and the electric bill go under the nearest item, with the paper as its hint. */
const ASK_WITH: Record<string, string> = { [HISTORY]: PAY_ACCOUNT_ITEM, papers_payslips: 'work', papers_electric: 'address' };
/**
 * The line under a ready-made item. The history names the account and the missing days when the list knows them (the
 * approved sentence of historyAsk), else the last 30 days. `chosen` = the ids picked now. Pure.
 */
export const presetHint = (
   preset: Pick<ProofItem, 'id' | 'hint'>,
   needed: StillNeeded | null | undefined,
   chosen: string[],
   today: Date = new Date()
): string | null => {
   const history = needed?.papers.find((p) => p.id === HISTORY);
   if (preset.id === PAY_ACCOUNT_ITEM)
      return history && !history.done && history.missing.length ? historyAsk(history) : payAccountHint(today);
   if (preset.id === ALSO_WALLET_ITEM) return alsoWalletHint(chosen.includes(PAY_ACCOUNT_ITEM) || history?.account === 'bank');
   return preset.hint ?? null;
};
/** "Ask only for what is missing": the form's own item for each paper that can be asked for without a reason. Pure. */
export const onlyMissing = (needed: StillNeeded, today: Date = new Date()): ProofItem[] =>
   needed.papers
      .filter((p) => !whyAgain(p))
      .flatMap((paper) =>
         PROOF_PRESETS.filter((item) => item.id === ASK_WITH[paper.id]).map(({ id, kind, label }) => ({
            id,
            kind,
            label,
            hint: paper.id === HISTORY ? presetHint({ id }, needed, [], today) : paper.label
         }))
      );
