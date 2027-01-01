// Betting in a money history that came back on a proof link (Emma + George, 2026-12-22).
//
// Until now the files on moodeng.app/proof/<token> only got the AI's few lines ("🔴 AI read of …'s proof"). A borrower's
// GCash PDF with ten betting lines came in that way: the AI worried, but no post said "gambling", the person page said
// "None found", and the automatic rule never ran, because every other way in calls it and this one did not.
//
// Now the same line check as everywhere else (statementGambling.ts) runs on what they send here:
//   1. every file is checked: a PDF's text by code, screenshots and scans by the AI line read;
//   2. what was found is kept on the request (proof_requests.bet_find), which is what the person page, the truth funnel,
//      "What doesn't add up" and app_private.betting_finds read;
//   3. the team gets its own post that says so in the first words;
//   4. the rule everybody else gets (incomeDocGambling.ts): ₱1,000 or more = no new loans, less = the team decides.
//
// Only the team is told when it may not be their betting: a history in another person's name, a general word alone
// ("casino"), a name only the AI calls betting, or betting lines on something that is not a money history.
// A file nobody could read is said to be unread, never "no betting". But first the other two reads of the same files are
// asked (2026-12-25: a month of betting timed out here, and the check said only "not checked", while the copy of the same
// screens had every betting row and the AI's own read said "heavy gambling"):
//   - the copy (document_scans): every row of it goes through the same list of names, by code. It counts like a PDF's text;
//   - the AI's few lines about the link: words, no rows, so the team looks and nothing happens by itself.
import { adminProfileUrl, withProfileButton } from './adminProfile.ts';
import { notAgentFiles } from './agentProof.ts';
import { askedWords, type BetFind, daysWords, isGenericBet, MAYBE_TITLE, namesWords, sizeWords } from './betFind.ts';
import { type BetSize, biggestBet, cameIn, isSmallBetting } from './betSize.ts';
import { whoseNow } from './betWhoseRun.ts';
import { BETTING_WORDS } from './callFollowups.ts';
import { postDiscord } from './discord.ts';
import { DOCUMENT_SCANS_KEY, loadAccountHolderName, scansFromRows } from './documentScans.ts';
import { rejectForGambling } from './incomeDocGambling.ts';
import { type ExtractedTransaction, signsFromBalance } from './incomeDocs.ts';
import { isLocked, openedPdf } from './lockedPdfs.ts';
import { whoseName } from './notAddingUp.ts';
import {
   cleanLine,
   clockIn,
   daySigns,
   gamblingInLines,
   type GamblingFile,
   type GamblingHit,
   gamblingName,
   hasPdfText,
   loadGamblingMerchants,
   oncePerRow,
   pdfLines,
   type RowSigns,
   scanForGambling,
   type StatementGambling,
   summarizeGambling
} from './statementGambling.ts';
import { sendAsking } from './postedCard.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
type Item = { id: string; label?: string };
type FileRow = { item: string; path: string; name?: string; mime?: string; size?: number };

const HISTORY_ITEMS = new Set(['wallet', 'bank', 'cf_bank', 'papers_history', 'papers_pay_lands']);
const HISTORY_LABEL = /\b(gcash|maya|bank|statements?|history|transactions?|e-?wallet|pay arrives)\b/i;
/** Did we ask for a money history here? The GScore screen names GCash too, but is none. Pure. */
export const isHistoryItem = (item: Item | undefined): boolean =>
   !!item && (HISTORY_ITEMS.has(item.id) || (HISTORY_LABEL.test(item.label ?? '') && !/g ?score|g ?credit|payslip/i.test(item.label ?? '')));

const HAS_DAY = /\b20\d\d-\d\d-\d\d\b|\b\d{1,2}\/\d{1,2}\/(?:20)?\d\d\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}\b|\b\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i;
const HAS_MONEY = /\d\.\d{2}(?!\d)/;
/**
 * A list of dated amounts, or a short one that says what it is ("GCash Transaction History" with two rows). A payslip of
 * someone who works AT a casino prints the name too, and is not betting. Pure.
 */
export const looksLikeHistory = (lines: readonly string[]): boolean => {
   const rows = lines.filter((l) => HAS_DAY.test(l) && HAS_MONEY.test(l)).length;
   return rows >= 3 || (rows > 0 && lines.some((l) => /transactions? history|statement of account|account statement/i.test(l)));
};

/** With nothing found, the post is about the history we asked for, not whichever file came first. */
const historyPaths = (row: { items: Item[]; files: FileRow[] }): string[] => {
   const history = row.files.filter((f) => isHistoryItem((row.items ?? []).find((i) => i.id === f.item)));
   return (history.length ? history : row.files).slice(0, 1).map((f) => f.path);
};
const uniq = <T>(v: T[]) => [...new Set(v)];

type BetScan = { paths: string[]; history: boolean; g: StatementGambling | null; days?: string[] };
/** What one send shows → what is kept on the request. The biggest history counts, never the sum (betSize.ts). Pure. */
export const toBetFind = (
   scans: ReadonlyArray<BetScan>,
   unread: readonly string[],
   at: string
): BetFind => {
   const found = scans.filter((s) => s.g?.count);
   const real = (g: StatementGambling) => g.names.filter((n) => !(g.ai_names ?? []).includes(n.name) && !isGenericBet(n.name));
   const listed = found.filter((s) => real(s.g as StatementGambling).length);
   const sizeOf = (s: BetScan): BetSize => s.g?.sure ?? s.g?.bet ?? { php: 0, open: 1 };
   const size = biggestBet(listed.map(sizeOf));
   const main = listed.find((s) => size && sizeOf(s).php === size.php) ?? listed[0];
   const by = new Map<string, number>();
   for (const s of listed) for (const n of real(s.g as StatementGambling)) by.set(n.name, Math.max(by.get(n.name) ?? 0, n.count));
   const maybe = uniq(found.flatMap((s) => (s.g as StatementGambling).names.map((n) => n.name))).filter((n) => !by.has(n));
   const days = uniq((main ?? found[0])?.days ?? []).sort();
   const bad = uniq([...unread, ...scans.filter((s) => s.g?.error || s.g?.checked.skipped || s.g?.checked.unread_scans).map(() => 'a file could not be read line by line')]);
   return {
      at,
      names: [...by].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      ...(maybe.length ? { maybe: maybe.slice(0, 5) } : {}),
      php: size?.php ?? 0,
      open: size?.open ?? 0,
      lines: (main ?? found[0])?.g?.lines ?? [],
      paths: uniq(found.length ? [...(main?.paths ?? []), ...found.flatMap((s) => s.paths)] : []),
      ...(days.length ? { from: days[0], to: days[days.length - 1] } : {}),
      ...(size?.days?.length ? { days: size.days } : {}),
      ...(bad.length ? { unread: bad.join(', ').slice(0, 200) } : {}),
      counts: listed.some((s) => s.history)
   };
};

const aiSaid = (said: string) => `The AI that read the whole link said: “${said}”`;
/** The post: what it is in the first words, then the facts, then what was done about it. Null = nothing to say. Pure. */
export const betPost = (
   f: BetFind,
   who: string,
   opts: { asked: string; done?: string | null; request?: { amount?: number | string | null; status?: string } | null; under?: number }
): { title: string; lines: string[] } | null => {
   if (!f.names.length && !f.maybe?.length) return f.unread ? { title: `⚪ Betting not checked: ${who}`, lines: [`${opts.asked}: ${f.unread}. Please open it and look.`, ...(f.said ? [aiSaid(f.said)] : [])] } : null;
   const sure = f.names.length > 0 && f.counts;
   const small = isSmallBetting({ php: f.php, open: f.open }, opts.under);
   const title = !sure ? `${MAYBE_TITLE}${who}` : small ? `🎰 Some betting found: ${who}` : `🎰 GAMBLING FOUND: ${who}`;
   const lines = [
      f.names.length ? `${namesWords(f.names)}. ${sizeWords({ php: f.php, open: f.open })}${daysWords(f) ? `, ${daysWords(f)}` : ''}.` : '',
      f.maybe?.length ? `Not sure about: ${f.maybe.join(', ')}.` : '',
      f.said ? aiSaid(f.said) : '',
      `Seen in: ${opts.asked}, sent on their proof link.`,
      f.other_name ? 'The history is in another person’s name, so nothing was done automatically.' : '',
      f.unread ? `Not everything could be checked: ${f.unread}.` : '',
      opts.request ? `They have a $${Number(opts.request.amount ?? 0)} request open. ${sure && !small ? 'Don’t fund it.' : 'Look at this first.'}` : '',
      opts.done ?? (sure ? '' : 'Nothing was done automatically: you decide.')
   ].filter(Boolean);
   return { title, lines };
};

/** The same find as the one the team was told about. Pure. */
export const sameFind = (a: Pick<BetFind, 'names' | 'maybe' | 'php'> | null | undefined, b: BetFind): boolean => {
   const key = (f: Pick<BetFind, 'names' | 'maybe' | 'php'>) => JSON.stringify([f.names.map((n) => `${n.name}${n.count}`).sort(), [...(f.maybe ?? [])].sort(), f.php]);
   return !!a && key(a) === key(b);
};

const DAY = /\b(20\d\d-\d\d-\d\d)\b/;
const MAX_BYTES = 14 * 1024 * 1024;

/** One saved copy (document_scans): `paths` = the files of this request it is a copy of. */
export type Copy = { type: string | null; currency: string | null; holder: string | null; paths: string[]; rows: unknown; readable?: boolean };
const HISTORY_TYPES = new Set(['gcash_history', 'maya_history', 'bank_statement']);
/** Words that say money went out: next to a plus sign, the sign and the words disagree. */
const WENT_OUT = /^(?:payment|paid|pay|sent|send|transfer(?:red)? to|cash ?in to|bills? pay)/i;
type RowHit = GamblingHit & RowSigns;
/**
 * The rows kept in the copy of the same files → betting lines, by the team's list only. Only a copy the reader calls a
 * money history counts: a payslip can print the name of the casino they work for, so there the names go to the team.
 * An amount we can't be sure of (another currency, a sign that says the opposite of the words) is an amount not read. Pure.
 */
export const copyScans = (copies: readonly Copy[], merchants: readonly string[], own: readonly string[]): BetScan[] =>
   copies.flatMap((c) => {
      const rows = (Array.isArray(c.rows) ? c.rows : [])
         .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
         .map((r) => ({
            ...r,
            date: typeof r.date === 'string' ? r.date : '',
            description: typeof r.description === 'string' ? r.description : '',
            source_text: typeof r.source_text === 'string' ? r.source_text : '',
            amount: typeof r.amount === 'number' && Number.isFinite(r.amount) ? r.amount : 0,
            balance: typeof r.balance === 'number' && Number.isFinite(r.balance) ? r.balance : null,
            page: typeof r.page === 'number' ? r.page : 0
         }));
      const foreign = !!c.currency && !/^(?:php|₱)$/i.test(c.currency.trim());
      const hits: RowHit[] = [];
      for (const t of signsFromBalance(rows as unknown as ExtractedTransaction[]).transactions as unknown as typeof rows) {
         const words = cleanLine(t.description);
         const name = gamblingName(words, merchants, own);
         if (!name) continue;
         const wayIn = cameIn(words) || (t.amount > 0 && !WENT_OUT.test(words));
         const sure = t.amount !== 0 && !foreign && !(t.amount > 0 && !wayIn);
         hits.push({
            name,
            line: cleanLine(`${t.date} ${words}`),
            from: 'ai_read',
            amount: sure ? Math.abs(t.amount) : null,
            dir: wayIn ? 'in' : 'out',
            page: t.page,
            ...daySigns(t.date),
            clock: clockIn(t.source_text),
            balance: t.balance,
            ref: /\d{8,}/.exec(t.source_text)?.[0] ?? null
         });
      }
      if (!hits.length) return [];
      const kept = oncePerRow(hits, (h) => h);
      const g = summarizeGambling(kept, { pdfs: 0, images: 0, lines: kept.length, skipped: 0 });
      const history = HISTORY_TYPES.has(c.type ?? '');
      return [
         {
            paths: c.paths,
            history,
            g: history ? g : { ...g, ai_names: g.names.map((n) => n.name) },
            days: kept.flatMap((h) => DAY.exec(h.line)?.[1] ?? [])
         }
      ];
   });

const NONE = /\b(?:no|not|none|never|without|nothing|nor|zero|absent|free of|clean of|n\/a)\b(?! only)|n['’]t\b|^0 /i;
const OR = /\b(?:or|nor|ni|o)\b/i;
/**
 * What the AI's few lines about the link say about betting. `line`: the one to show the team. `names`: what it says is
 * there ('betting' when it names no site); empty = it says there is none, or we can't tell. Clause by clause: "No salary
 * seen, 12 BingoPlus cash-ins" is there; "No loans, late fees or gambling payments" is not. Only ever words for the team,
 * so a doubt is shown and never hidden: they read the line itself. Pure.
 */
export const saysBetting = (read: unknown, merchants: readonly string[] = [], own: readonly string[] = []): { line: string | null; names: string[] } => {
   const raw = (read as { lines?: unknown } | null)?.lines;
   const mine = own.filter((n) => n.trim().length > 2).map((n) => new RegExp(n.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'));
   const nameIn = (t: string): string | null => {
      const text = mine.reduce((x, re) => x.replace(re, ' '), t);
      const name = gamblingName(text, merchants, own);
      return name && !isGenericBet(name) ? name : name || BETTING_WORDS.test(text) ? 'betting' : null;
   };
   const mentions = (Array.isArray(raw) ? raw : []).filter((l): l is string => typeof l === 'string' && nameIn(l) !== null);
   const there = mentions.map((l) =>
      l.split(/[;.](?!\d)/).flatMap((sentence) => {
         const clauses = sentence.replace(/[:–-]\s*(?=(?:none|no|not|zero|0|nothing|n\/a)\b)/gi, ' ').split(/[,:]|\s[–-]\s|\b(?:and|but|pero)\b/i).map((c) => c.trim());
         return clauses.flatMap((c, i) => {
            const name = nameIn(c);
            // "No loans, late fees or gambling": the "no" goes on over a list with "or".
            const denied = NONE.test(c) || (clauses.slice(0, i).some((x) => NONE.test(x)) && clauses.slice(i).some((x) => OR.test(x)));
            return name && !denied ? [name] : [];
         });
      })
   );
   const first = there.findIndex((n) => n.length);
   return { line: mentions[first < 0 ? 0 : first] ?? null, names: uniq(there.flat()) };
};

type BetRow = { id: string; user_id: string; items: Item[]; files: FileRow[] };
/** Reads one request's files. Nothing is saved or told. `photos` = the histories only an AI could read; `prints` = each file's SHA-256. */
const readBets = async (svc: Svc, row: BetRow) => {
   const [merchants, { data: key }, name] = await Promise.all([
      loadGamblingMerchants(svc),
      svc.rpc('gemini_api_key'),
      loadAccountHolderName(svc, row.user_id).catch(() => null)
   ]);
   const unread: string[] = [];
   /** Photos of a history on which not one line was seen: no check by itself. */
   const blank: string[] = [];
   const byItem = new Map<string, Array<GamblingFile & { path: string }>>();
   /** The text lines of each PDF, by path. */
   const textOf = new Map<string, string[]>();
   const seen = new Set<string>();
   const prints = new Map<string, string>();
   for (const f of row.files) {
      const label = f.name ?? f.path.split('/').pop() ?? 'file';
      const history = isHistoryItem(row.items.find((i) => i.id === f.item));
      const mime = (f.mime ?? '').toLowerCase();
      if ((f.size ?? 0) > MAX_BYTES) {
         if (history) unread.push('a file is too big');
         continue;
      }
      const { data } = await svc.storage.from('proof-requests').download(f.path);
      let bytes: Uint8Array | null = data ? new Uint8Array(await data.arrayBuffer()) : null;
      if (bytes && isLocked(bytes))
         bytes = await openedPdf(svc, { bucket: 'proof-requests', path: f.path, userId: row.user_id, source: 'proof_request', sourceId: row.id, bytes });
      if (!bytes) {
         if (history) unread.push('a file could not be opened');
         continue;
      }
      // The same file sent twice is one history.
      const print = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))].map((b) => b.toString(16).padStart(2, '0')).join('');
      prints.set(f.path, print);
      if (seen.has(print)) continue;
      seen.add(print);
      const pdf = mime === 'application/pdf' || /\.pdf$/i.test(label);
      if (pdf) {
         const lines = await pdfLines(bytes);
         // Not a list of dated amounts (a payslip, a contract): a name on it is not a bet.
         if (lines && hasPdfText(lines) && !looksLikeHistory(lines)) {
            if (history) unread.push('a file does not look like a history');
            continue;
         }
         // A scan somewhere we did not ask for a history: the AI's own read of the link looks at it.
         if (!history && !(lines && hasPdfText(lines))) continue;
         // A scan has no text lines: it is a photo like any other.
         if (lines && hasPdfText(lines)) textOf.set(f.path, lines);
      }
      // Its path as its name: two files called "image.jpg" stay two.
      byItem.set(f.item, [...(byItem.get(f.item) ?? []), { name: f.path, mime: pdf ? 'application/pdf' : mime, bytes, path: f.path }]);
   }
   const scans = await Promise.all(
      [...byItem].map(async ([item, files]) => {
         const g = await scanForGambling({
            files,
            geminiKey: typeof key === 'string' && key.trim() ? key.trim() : null,
            merchants,
            ownNames: name ? [name] : [],
            // Nobody waits for this one, and the copy of the same files takes about as long.
            timeoutMs: 75_000,
            feature: 'proof_gambling'
         });
         const pdf = files.some((f) => textOf.has(f.path));
         // The days on the betting lines themselves, off the PDF's own text.
         const bets = files.flatMap((f) => gamblingInLines(textOf.get(f.path) ?? [], merchants, name ? [name] : []));
         return {
            paths: files.map((f) => f.path),
            history: pdf || isHistoryItem(row.items.find((i) => i.id === item)),
            g,
            days: bets.flatMap((h) => DAY.exec(h.line)?.[1] ?? [])
         };
      })
   );
   for (const s of scans) {
      if (s.g?.error) console.warn('proof bets: not everything read', row.id, s.g.error);
      // A page of a scan is called "<path> p3".
      if (s.history) blank.push(...(s.g?.blank ?? []).map((n) => s.paths.find((p) => n === p || n.startsWith(`${p} p`)) ?? n));
   }
   const photos = scans.filter((s) => s.history).flatMap((s) => s.paths).filter((p) => !textOf.has(p));
   return { scans, unread, blank: uniq(blank), photos, prints, merchants, own: name ? [name] : [] };
};

/** Everything here ends this long after it began, the reads (up to 120 s) included: the function is stopped at about 400 s. */
const HOLDER_WAIT_MS = 230_000;
/** Looks every 8 s until `get` has an answer or the time is over. */
const waitFor = async <T>(until: number, get: () => Promise<T | null>): Promise<T | null> => {
   for (;;) {
      const got = await get();
      if (got !== null || Date.now() >= until) return got;
      await new Promise((r) => setTimeout(r, Math.min(8_000, Math.max(1, until - Date.now()))));
   }
};

/**
 * The copies kept of these files (document_scans), once every one has its copy or the time is over: that read ends a
 * minute or two after they press send. The same files sent on an earlier link have one copy, under that link: found by
 * the files themselves, never only by the link. A copy that also holds a file this request does not have is left out:
 * its rows could be from that one. `all` = every file of the request that is checked.
 */
const copiesOf = async (
   svc: Svc,
   req: { user_id: string; files: FileRow[] },
   paths: readonly string[],
   prints: ReadonlyMap<string, string>,
   until: number
): Promise<Array<Copy & { id: string }>> => {
   type Row = { id: string; doc_type: string | null; paths: string[] | null; file_hashes: string[] | null; holder_name: string | null; currency: string | null };
   const allPaths = new Set(req.files.map((f) => f.path));
   const allPrints = new Set(prints.values());
   let found: Array<Copy & { id: string }> = [];
   await waitFor(until, async () => {
      const { data } = await svc
         .from('document_scans')
         .select('id, doc_type, paths, file_hashes, holder_name:extracted->>holder_name, currency:extracted->>currency')
         .eq('user_id', req.user_id)
         .eq('origin', 'proof_request')
         .order('created_at', { ascending: false })
         .limit(60);
      found = ((data ?? []) as Row[]).flatMap((r) => {
         const files = r.paths ?? [];
         const hashes = r.file_hashes ?? [];
         const mine = files.length && files.every((p) => allPaths.has(p))
            ? paths.filter((p) => files.includes(p))
            : hashes.length && hashes.every((h) => allPrints.has(h))
              ? paths.filter((p) => hashes.includes(prints.get(p) ?? '-'))
              : [];
         return mine.length ? [{ id: r.id, type: r.doc_type, currency: r.currency, holder: r.holder_name, paths: mine, rows: null }] : [];
      });
      return paths.every((p) => found.some((c) => c.paths.includes(p))) ? true : null;
   });
   return found;
};
/** The same copies with their rows. */
const withRows = async (svc: Svc, copies: ReadonlyArray<Copy & { id: string }>): Promise<Copy[]> => {
   if (!copies.length) return [];
   const { data } = await svc.from('document_scans').select('id, rows:extracted->transactions, readable:extracted->>readable').in('id', copies.map((c) => c.id));
   const by = new Map(((data ?? []) as Array<{ id: string; rows: unknown; readable: string | null }>).map((r) => [r.id, r]));
   return copies.map((c) => ({ ...c, rows: by.get(c.id)?.rows ?? null, readable: by.get(c.id)?.readable !== 'false' }));
};

/**
 * The whole check for one request. `dry` = works it out and changes nothing (no save, no post, nobody turned down).
 * Never throws: the team's other posts about the send must go out whatever happens here.
 */
export const checkProofBets = async (svc: Svc, id: string, opts: { dry?: boolean; waitMs?: number } = {}): Promise<{ ok: boolean; find?: BetFind; post?: { title: string; lines: string[] } | null; error?: string }> => {
   const began = Date.now();
   try {
      // Before the files are looked up: one sent while this read runs was not read by it.
      const readAt = new Date().toISOString();
      const [{ data: row }, { data: settings }] = await Promise.all([
         svc.from('proof_requests').select('id, user_id, items, files, bet_find, submitted_at, review, reviewed_by, reviewed_at').eq('id', id).maybeSingle(),
         svc.from('telegram_bot_settings').select('key, value').in('key', ['kyc_alert_chat_id', DOCUMENT_SCANS_KEY])
      ]);
      if (!row) return { ok: false, error: 'not found' };
      // What they send to show who paid them for it has betting on it by nature: a person looks at that one.
      row.files = notAgentFiles(row.items, (row.files ?? []) as FileRow[]);
      if (!row.files.length) return { ok: true, post: null };
      const before = (row.bet_find ?? null) as BetFind | null;
      const read = await readBets(svc, row);
      const at = new Date().toISOString();
      let scans: BetScan[] = read.scans;
      let unread = read.unread;
      const work = (from: readonly BetScan[]): BetFind => ({ ...toBetFind(from, unread, at), read_at: readAt });
      let find = work(scans);
      const save = async () => {
         if (opts.dry) return;
         const { error } = await svc.from('proof_requests').update({ bet_find: find }).eq('id', id);
         if (error) console.error('proof bets: not saved', id, error.message);
      };
      // One time limit for everything that is waited for.
      const until = began + (opts.dry || !scansFromRows(settings) ? 0 : (opts.waitMs ?? HOLDER_WAIT_MS));
      const submitted = Date.parse(row.submitted_at ?? '') || 0;
      // Nothing that counts is saved while we wait: until then the page says these files were not read, which is so.
      if (read.photos.length && (find.unread || read.blank.length || !find.names.length)) {
         const copies = await withRows(svc, await copiesOf(svc, row, read.photos, read.prints, until));
         scans = [...scans, ...copyScans(copies, read.merchants, read.own)];
         // The other read saw rows on these files too, and they are checked now. Without that, a blank photo is not a check.
         const checked = new Set(copies.filter((c) => c.readable !== false && Array.isArray(c.rows) && c.rows.length).flatMap((c) => c.paths));
         if (read.blank.some((p) => !checked.has(p))) unread = [...unread, 'no line could be read on a photo'];
         find = work(scans);
      }
      if (find.unread && !find.names.length) {
         const said = await waitFor(until, async () => {
            const { data: now } = await svc.from('proof_requests').select('ai_read').eq('id', id).maybeSingle();
            // An older send's read says nothing about these files.
            return Date.parse(now?.ai_read?.at ?? '') >= submitted ? saysBetting(now?.ai_read, read.merchants, read.own) : null;
         });
         if (said?.line) {
            find.said = said.line.slice(0, 220);
            const maybe = uniq([...(find.maybe ?? []), ...said.names]).slice(0, 5);
            if (maybe.length) find.maybe = maybe;
            if (!find.paths.length) find.paths = historyPaths(row);
         }
      }
      if (find.counts) {
         // On the page at once; the rule waits to know whose history it is. What an earlier look found stays until we do.
         find.counts = false;
         if (!before) await save();
         const bets = scans.filter((s) => s.g?.count);
         const [copies, own] = await Promise.all([
            copiesOf(svc, row, uniq(bets.flatMap((s) => s.paths)), read.prints, until),
            loadAccountHolderName(svc, row.user_id).catch(() => null)
         ]);
         // History by history: their own ₱50 never carries the ₱5,000 of somebody else's.
         const others = new Set(bets.filter((s) => copies.some((c) => c.paths.some((p) => s.paths.includes(p)) && whoseName(c.holder, c.type, own) === 'other')));
         const theirs = work(scans.filter((s) => !others.has(s)));
         if (!others.size) find.counts = true;
         else if (theirs.counts) {
            const more = [...find.names.map((n) => n.name), ...(find.maybe ?? [])].filter((n) => !theirs.names.some((x) => x.name === n));
            find = { ...theirs, ...(more.length ? { maybe: uniq([...(theirs.maybe ?? []), ...more]).slice(0, 5) } : {}) };
         } else find.other_name = true;
      }
      // What the row says now, not when we started: another look may have ended, and a person may have pressed a button.
      let latest = row;
      if (!opts.dry) {
         const { data: now } = await svc.from('proof_requests').select('bet_find, review, reviewed_by, reviewed_at').eq('id', id).maybeSingle();
         // They sent more, or opened a locked file, while we waited: that newer look had more files, so it stands.
         if ((now?.bet_find?.read_at ?? '') > readAt) return { ok: true, find, post: null };
         latest = now ?? row;
      }
      const prior = (latest.bet_find && latest.bet_find.read_at !== readAt ? latest.bet_find : before) as BetFind | null;
      // A person said "Looks good" after these files came in: the rule leaves them alone, whatever this read found, and
      // the team is told of it. It is no yes to betting they had not seen, so such a find does not count for the database
      // either (app_private.bet_ok_at). "Papers pass" and "Papers rule" are nobody looking.
      const reviewed = Date.parse(latest.reviewed_at ?? '') || 0;
      const passed = latest.review === 'ok' && !/^Papers /.test(latest.reviewed_by ?? '') && reviewed > submitted;
      const accepted = passed && !!prior?.counts && reviewed > Date.parse(prior.at);
      // The AI's words are no count: another send with the same words is news.
      const same = !!prior?.told_at && sameFind(prior, find) && (!find.said || Date.parse(prior.read_at ?? '') >= submitted);
      const told = same || (passed && !find.names.length && !find.maybe?.length);
      if (prior && (told || accepted)) {
         // Never its old read_at: these files were read now.
         Object.assign(find, { at: prior.at, ...(told && prior.told_at ? { told_at: prior.told_at } : {}), ...(prior.done ? { done: prior.done } : {}) });
      }
      if (passed && !accepted) find.counts = false;
      // Saved before the rule runs: betting_size reads it, and a reject that fails leaves the find on the page.
      await save();

      const [{ data: user }, { data: loan }] = await Promise.all([
         svc.from('users').select('username, display_name, loan_access_status, account_status, loan_requests_blocked, blocked_for_good_at').eq('id', row.user_id).maybeSingle(),
         svc.from('loans').select('loan_amount').eq('borrower_user_id', row.user_id).eq('loan_status', 'Requested').is('funded_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle()
      ]);
      const done = !opts.dry && !told && !passed && find.counts ? await rejectForGambling(svc, row.user_id, user, 'proof link history', { php: find.php, open: find.open, ...(find.days ? { days: find.days } : {}) }) : null;
      if (done) find.done = done.done;
      const asked = askedWords(row, find.paths.length ? find.paths : historyPaths(row));
      const handle = user?.username ? `@${user.username}` : null;
      const who = [user?.display_name?.trim(), handle && `(${handle})`].filter(Boolean).join(' ') || row.user_id.slice(0, 8);
      const post = betPost(find, who, { asked, done: passed ? 'One of you pressed “Looks good” on this link, so nothing was done automatically: you decide.' : done?.line, request: loan ? { amount: loan.loan_amount } : null });
      if (opts.dry) {
         console.log(`[proofBets] dry ${id} names ${find.names.length} php ${find.php}${find.said ? ' said' : ''}${find.unread ? ' unread' : ''} ${Date.now() - began} ms`);
         return { ok: true, find, post };
      }
      if (post && !told) {
         // Whose betting it looks like, with what they told us (betWhose.ts). Only words for the team: the rule above is done.
         if (find.names.length) post.lines.push(...(await whoseNow(svc, row.user_id)));
         const text = [post.title, ...post.lines].join('\n');
         const chat = ((settings ?? []) as Array<{ key: string; value: string }>).find((r) => r.key === 'kyc_alert_chat_id')?.value;
         const sent = await Promise.all([
            chat
               ? sendAsking(
                    svc,
                    // Only "please look" asks for someone.
                    { kind: 'bets', ref: id, user: row.user_id, asks: post.title.startsWith(MAYBE_TITLE), extra: { link: id } },
                    chat,
                    text.slice(0, 3900),
                    {
                       inlineKeyboard: withProfileButton([[{ text: '👀 See the file', url: 'https://moodeng.app/admin/proof-requests' }]], row.user_id),
                       aboutUserIds: [row.user_id]
                    }
                 ).then(
                    () => true,
                    (err: unknown) => (console.error('proof bets: telegram failed', err instanceof Error ? err.message : err), false)
                 )
               : false,
            postDiscord(
               { embeds: [{ title: post.title.slice(0, 250), description: `${post.lines.join('\n').slice(0, 3700)}\n${adminProfileUrl(row.user_id)}`, color: 0xb91c1c }] },
               { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
            ).then(
               () => true,
               () => false
            )
         ]);
         // Not told anywhere: the next look at this request tells it.
         if (sent.some(Boolean)) find.told_at = new Date().toISOString();
         await save();
      }
      console.log(`[proofBets] ${id} names ${find.names.length} php ${find.php} counts ${find.counts} ${find.done ?? ''}${find.unread ? ' unread' : ''}`);
      return { ok: true, find, post };
   } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.error('proof bets: failed', id, error);
      return { ok: false, error };
   }
};
