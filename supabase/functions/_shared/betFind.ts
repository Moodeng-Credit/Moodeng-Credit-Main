// The betting we found, in the same words everywhere: the team's post (proofBets.ts), the Gambling row, the truth funnel
// and "What doesn't add up" (George, 2026-12-22: it was found, and none of them said so). Pure: no I/O, no clock.
import { type BetSize, betWords, isSmallBetting, statementBet } from './betSize.ts';
import { GAMBLING_GENERIC } from './intakeInterviewSignals.ts';
import { asideBets } from './photoGambling.ts';
import { isWebPayFind } from './webPays.ts';

/** The first words of a post that asks the team to look (team_post_rules has them too: change both together). */
export const MAYBE_TITLE = '🎰 May be betting, please look: ';

/** proof_requests.bet_find, written by proofBets.ts. `counts` = the rule applies to it (app_private.betting_finds reads it). */
export type BetFind = {
   /** When this find was first seen: the same find on a later read keeps it. */
   at: string;
   /** When the files were last read: what they sent after it was not. Absent = saved before 2026-12-25. */
   read_at?: string;
   /** Names on the team's list, most lines first. */
   names: Array<{ name: string; count: number }>;
   /** Names only the AI calls betting, and general words alone: the team looks. */
   maybe?: string[];
   php: number;
   open: number;
   /** Up to 8 lines as printed, long numbers cut. */
   lines: string[];
   /** The files it was read from. */
   paths: string[];
   /** The first and last day printed on those lines, YYYY-MM-DD. */
   from?: string;
   to?: string;
   /** Pesos per day (betSize.ts BetDay). */
   days?: Array<{ d: string; php: number }>;
   /** A file nobody could check: "none found" is then not an all-clear. */
   unread?: string;
   /** What the AI that read the whole link said about betting, when no line could be counted. For the post. */
   said?: string;
   /** The history carries another person's name. */
   other_name?: true;
   counts: boolean;
   done?: string;
   told_at?: string;
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

const generic = new Set(GAMBLING_GENERIC);
/** "casino", "bet": a word that can also be a shop or a surname. Pure. */
export const isGenericBet = (name: string): boolean => generic.has(name.trim().toLowerCase());

/** "ArionPlay (10 lines), BingoPlus (1 line)": lines, not bets, because money taken back out is a line too. Pure. */
export const namesWords = (names: BetFind['names']): string =>
   names
      .slice(0, 5)
      .map((n) => `${n.name} (${n.count} line${n.count === 1 ? '' : 's'})`)
      .join(', ');
/** "₱1,390 bet in all" · "amount not read". Pure. */
export const sizeWords = (size: BetSize): string => betWords(size).replace(/^₱[\d,]+/, (m) => `${m} bet in all`);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
/** "3 Dec to 11 Dec", or null when no day was printed. Pure. */
export const daysWords = (f: Pick<BetFind, 'from' | 'to'>): string | null =>
   !f.from ? null : !f.to || f.to === f.from ? day(f.from) : `${day(f.from)} to ${day(f.to)}`;

/** One place we saw betting in what they sent. */
export type BetSeen = {
   from: 'link' | 'statement' | 'paper' | 'receipt';
   /** The whole find in one line. */
   text: string;
   /** ₱1,000 or more on names from our list, in their own history. */
   big: boolean;
   /** Not proven to be betting, or not theirs: a person looks. */
   unsure: boolean;
   paths: string[];
   origin: string | null;
};

type LinkRow = { bet_find?: unknown; items?: unknown; files?: unknown; review?: unknown; reviewed_by?: unknown; reviewed_at?: unknown };

/** A row's find, or null when it has none or what is saved is not one. Pure. */
export const findOf = (raw: unknown): BetFind | null => {
   const f = obj(raw);
   if (!str(f.at)) return null;
   return {
      ...(f as unknown as BetFind),
      names: list(f.names).flatMap((n) => (str(obj(n).name) ? [{ name: str(obj(n).name) as string, count: Math.max(1, num(obj(n).count)) }] : [])),
      maybe: list(f.maybe).filter((n): n is string => typeof n === 'string'),
      paths: list(f.paths).filter((p): p is string => typeof p === 'string'),
      lines: list(f.lines).filter((l): l is string => typeof l === 'string'),
      php: num(f.php),
      open: num(f.open)
   };
};

/**
 * A person pressed "Looks good" after it was found: the rule leaves it alone, like a paper a person approved
 * (app_private.betting_finds has the same line). "Papers pass", "Papers rule" and "Papers last check" are nobody looking at the file. Pure.
 */
export const passedByPerson = (r: LinkRow): boolean => {
   const f = findOf(r.bet_find);
   return (
      !!f && r.review === 'ok' && !(str(r.reviewed_by) ?? '').startsWith('Papers ') && Date.parse(str(r.reviewed_at) ?? '') > Date.parse(f.at)
   );
};

/** The label of the thing we asked for that this find was read from. Pure. */
export const askedWords = (r: Pick<LinkRow, 'items' | 'files'>, paths: readonly string[]): string => {
   const item = list(r.files)
      .map(obj)
      .find((f) => paths.includes(String(f.path)))?.item;
   return str(list(r.items).map(obj).find((i) => i.id === item)?.label) ?? 'file';
};

/** What a proof link's files show, or null when nothing in them looks like betting. Pure. */
export const linkBet = (r: LinkRow): BetSeen | null => {
   const f = findOf(r.bet_find);
   if (!f || (!f.names.length && !f.maybe?.length)) return null;
   const size = { php: f.php, open: f.open };
   const days = daysWords(f);
   const unsure = !f.names.length || !f.counts;
   const what = f.names.length ? `${namesWords(f.names)}, ${sizeWords(size)}` : `May be betting: ${(f.maybe ?? []).join(', ')}`;
   return {
      from: 'link',
      text: `${what}${days ? ` (${days})` : ''}, in the ${askedWords(r, f.paths)} they sent${f.other_name ? '. It is in another person’s name' : ''}`,
      big: !unsure && !isSmallBetting(size),
      unsure,
      paths: f.paths,
      origin: 'proof_request'
   };
};

type StatementRow = { bet_names?: unknown; bet_total_php?: unknown; page_capped?: unknown; files?: unknown; holder_match?: unknown; status?: unknown };
/** The same for a 30-day money history. Pure. */
export const statementSeen = (s: StatementRow): BetSeen | null => {
   const files = list(s.files).map(obj);
   const kept = list(s.bet_names).filter((n): n is string => typeof n === 'string' && n.trim().length > 1);
   // A row from before 2026-12-28 left out what was paid on a photo that was set aside.
   const names = kept.length ? kept : asideBets(files).names;
   if (!names.length || s.status === 'open') return null;
   const size = statementBet({
      bet_total_php: num(s.bet_total_php),
      page_capped: s.page_capped === true,
      files: files as Array<{ bet?: BetSize | null }>
   });
   const other = s.holder_match === false;
   const unsure = other || names.every(isGenericBet);
   return {
      from: 'statement',
      text: `${names.slice(0, 5).join(', ')}, ${sizeWords(size)}, in the money history they sent${other ? '. It is in another person’s name' : ''}`,
      big: !unsure && !isSmallBetting(size),
      unsure,
      paths: files.flatMap((f) => str(f.path) ?? []),
      origin: null
   };
};

type PaperRow = { flags?: unknown; files?: unknown; decision?: unknown; decided_by?: unknown };
/** incomeDocPhotos.SAID_BET: their own answer names a betting site. That is not on the paper. */
const SAID_BET = 'They told us a betting site themselves';
/** What the team is asked to do with a "may be betting" flag: the box and the post say that themselves. */
const TEAM_ASK = /\.\s+(?:Please|It can misread)\b.*$/s;
/**
 * The same for proof of income: its flag has the words already. One a person approved was looked at. A name only the AI
 * calls betting ("may be betting, not on our list") is said too, as a question (2026-12-26: it was only on the paper's own
 * page, so a loan request could go up without a word about it). Pure.
 */
export const paperSeen = (d: PaperRow): BetSeen | null => {
   const flags = list(d.flags).map(obj);
   const sure = flags.find((f) => f.code === 'gambling' && (f.severity === 'red' || f.severity === 'orange'));
   // A name comes before “Web Pay” paid again and again (webPays.ts): that one names nobody.
   const maybe = flags.filter((f) => f.code === 'gambling_maybe');
   const flag = sure ?? maybe.find((f) => !isWebPayFind(f)) ?? maybe[0];
   if (!flag) return null;
   const by = str(d.decided_by);
   if (d.decision === 'approved' && by && !/^(?:auto|AI)/.test(by)) return null;
   const detail = str(flag.detail) ?? 'Betting lines';
   const words = (sure ? detail : detail.replace(TEAM_ASK, '')).replace(/^[^\p{L}\p{N}₱]+/u, '').replace(/[\s.]+$/, '');
   return {
      from: 'paper',
      text: words.startsWith(SAID_BET) ? words : `${words}, in the proof of income they sent`,
      big: flag.severity === 'red',
      unsure: !sure,
      paths: list(d.files).flatMap((f) => str(obj(f).path) ?? []),
      origin: null
   };
};

/**
 * The same for a photo from Messenger that was not proof of income: one receipt (public.receipt_bets, receiptBets.ts).
 * Never the big one: one receipt does not say whose account paid, so a person looks. Pure.
 */
export const receiptBet = (r: { bet_find?: unknown }): BetSeen | null => {
   const f = findOf(r.bet_find);
   if (!f || (!f.names.length && !f.maybe?.length)) return null;
   const days = daysWords(f);
   const what = f.names.length
      ? `${f.names
           .slice(0, 5)
           .map((n) => n.name)
           .join(', ')}, ${sizeWords({ php: f.php, open: f.open })}`
      : `May be betting: ${(f.maybe ?? []).join(', ')}`;
   return {
      from: 'receipt',
      text: `${what}${days ? ` (${days})` : ''}, on a photo they sent on Messenger`,
      big: false,
      unsure: true,
      paths: f.paths,
      origin: null
   };
};

/** Every place we saw it, the big ones first. Null when one of them could not be loaded and nothing was seen. Pure. */
export const betsSeen = (from: {
   links: readonly LinkRow[] | null;
   statements: readonly StatementRow[] | null;
   papers: readonly PaperRow[] | null;
   /** Not given = a caller that does not know this place; null = could not be loaded. */
   receipts?: ReadonlyArray<{ bet_find?: unknown }> | null;
}): BetSeen[] | null => {
   const seen = [
      ...(from.links ?? []).filter((r) => !passedByPerson(r)).map(linkBet),
      ...(from.statements ?? []).map(statementSeen),
      ...(from.papers ?? []).map(paperSeen),
      ...(from.receipts ?? []).map(receiptBet)
   ].filter((b): b is BetSeen => !!b);
   if (!seen.length && (!from.links || !from.statements || !from.papers || from.receipts === null)) return null;
   const rank = (b: BetSeen) => (b.big ? 0 : b.unsure ? 2 : 1);
   return seen.sort((a, b) => rank(a) - rank(b));
};
