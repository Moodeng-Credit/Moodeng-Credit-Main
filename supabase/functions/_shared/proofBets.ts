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
import { askedWords, type BetFind, daysWords, isGenericBet, namesWords, sizeWords } from './betFind.ts';
import { type BetSize, biggestBet, isSmallBetting } from './betSize.ts';
import { BETTING_WORDS } from './callFollowups.ts';
import { postDiscord } from './discord.ts';
import { DOCUMENT_SCANS_KEY, loadAccountHolderName, scansFromRows } from './documentScans.ts';
import { BET_BUSINESS_ITEM, rejectForGambling } from './incomeDocGambling.ts';
import { isLocked, openedPdf } from './lockedPdfs.ts';
import { whoseName } from './notAddingUp.ts';
import {
   cleanLine,
   gamblingInLines,
   type GamblingFile,
   type GamblingHit,
   gamblingName,
   hasPdfText,
   loadGamblingMerchants,
   pdfLines,
   scanForGambling,
   type StatementGambling,
   summarizeGambling
} from './statementGambling.ts';
import { sendTelegramMessage } from './telegram.ts';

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
   const size = biggestBet(listed.map((s): BetSize => s.g?.bet ?? { php: 0, open: 1 }));
   const main = listed.find((s) => size && (s.g?.bet?.php ?? 0) === size.php) ?? listed[0];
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

/** The post: what it is in the first words, then the facts, then what was done about it. Null = nothing to say. Pure. */
export const betPost = (
   f: BetFind,
   who: string,
   opts: { asked: string; done?: string | null; request?: { amount?: number | string | null; status?: string } | null; under?: number }
): { title: string; lines: string[] } | null => {
   if (!f.names.length && !f.maybe?.length) return f.unread ? { title: `⚪ Betting not checked: ${who}`, lines: [`${opts.asked}: ${f.unread}. Please open it and look.`] } : null;
   const sure = f.names.length > 0 && f.counts;
   const small = isSmallBetting({ php: f.php, open: f.open }, opts.under);
   const title = !sure ? `🎰 May be betting, please look: ${who}` : small ? `🎰 Some betting found: ${who}` : `🎰 GAMBLING FOUND: ${who}`;
   const lines = [
      f.names.length ? `${namesWords(f.names)}. ${sizeWords({ php: f.php, open: f.open })}${daysWords(f) ? `, ${daysWords(f)}` : ''}.` : '',
      f.maybe?.length ? `Not sure about: ${f.maybe.join(', ')}.` : '',
      f.said ? `The AI that read the whole link said: “${f.said}”` : '',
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

export type CopyRow = { doc_type: string | null; paths: string[] | null; rows: unknown };
const HISTORY_TYPES = new Set(['gcash_history', 'maya_history', 'bank_statement']);
const CLOCK = /\d:\d\d/;
/**
 * The rows kept in the copy of the same files → betting lines, by the team's list only. A row's sign says which way the
 * money went. The same row on two screenshots that overlap counts once when its printed time is there. Pure.
 */
export const copyScans = (copies: readonly CopyRow[], merchants: readonly string[], own: readonly string[], isHistory: (path: string) => boolean): BetScan[] =>
   copies.flatMap((c) => {
      const paths = c.paths ?? [];
      const hits: GamblingHit[] = [];
      const days: string[] = [];
      for (const raw of Array.isArray(c.rows) ? c.rows : []) {
         const t = (raw ?? {}) as { date?: unknown; description?: unknown; amount?: unknown; source_text?: unknown };
         const words = typeof t.description === 'string' ? t.description : '';
         const name = gamblingName(cleanLine(words), merchants, own);
         if (!name) continue;
         const date = typeof t.date === 'string' ? t.date : '';
         const printed = typeof t.source_text === 'string' ? t.source_text.trim() : '';
         const amount = typeof t.amount === 'number' && Number.isFinite(t.amount) && t.amount !== 0 ? t.amount : null;
         const day = DAY.exec(date)?.[1];
         if (day) days.push(day);
         hits.push({
            name,
            line: cleanLine(`${date} ${words}`),
            from: 'ai_read',
            amount,
            ...(amount != null ? { dir: amount < 0 ? 'out' : 'in' } : {}),
            ...(CLOCK.test(printed) ? { when: printed } : {})
         });
      }
      if (!hits.length) return [];
      return [
         {
            paths,
            history: HISTORY_TYPES.has(c.doc_type ?? '') || paths.some(isHistory),
            g: summarizeGambling(hits, { pdfs: 0, images: 0, lines: hits.length, skipped: 0 }),
            days
         }
      ];
   });

const SAYS_NONE = /\b(?:no|not|none|never|without|nothing)\b|n['’]t\b/i;
/** The AI's lines about the link that say there is betting ("No gambling seen" is not one). Pure. */
export const saysBetting = (read: unknown): string[] => {
   const lines = (read as { lines?: unknown } | null)?.lines;
   return (Array.isArray(lines) ? lines : []).filter((l): l is string => typeof l === 'string' && BETTING_WORDS.test(l) && !SAYS_NONE.test(l));
};

type BetRow = { id: string; user_id: string; items: Item[]; files: FileRow[] };
/** Reads one request's files. Nothing is saved or told. `photos` = the histories that only an AI could read. */
const readBets = async (svc: Svc, row: BetRow) => {
   const [merchants, { data: key }, name] = await Promise.all([
      loadGamblingMerchants(svc),
      svc.rpc('gemini_api_key'),
      loadAccountHolderName(svc, row.user_id).catch(() => null)
   ]);
   const unread: string[] = [];
   const byItem = new Map<string, Array<GamblingFile & { path: string }>>();
   /** The text lines of each PDF, by path. */
   const textOf = new Map<string, string[]>();
   const seen = new Set<string>();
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
      const print = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))].join('.');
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
         if (lines) textOf.set(f.path, lines);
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
            timeoutMs: 45_000,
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
   for (const s of scans) if (s.g?.error) console.warn('proof bets: not everything read', row.id, s.g.error);
   const photos = scans.filter((s) => s.history).flatMap((s) => s.paths).filter((p) => !textOf.has(p));
   return { scans, unread, photos, merchants, own: name ? [name] : [] };
};

/** The copies of these files, once every one of them has one (it is saved a minute or two after they press send). */
const copiesOf = async (svc: Svc, id: string, paths: readonly string[], waitMs: number): Promise<CopyRow[]> => {
   for (const until = Date.now() + waitMs; ; ) {
      const { data } = await svc.from('document_scans').select('doc_type, paths, rows:extracted->transactions').eq('origin', 'proof_request').eq('slot', id);
      const mine = ((data ?? []) as CopyRow[]).filter((c) => (c.paths ?? []).some((p) => paths.includes(p)));
      if (paths.every((p) => mine.some((c) => (c.paths ?? []).includes(p))) || Date.now() >= until) return mine;
      await new Promise((r) => setTimeout(r, 8_000));
   }
};

const HOLDER_WAIT_MS = 150_000;
/**
 * The name printed on the history, from the copy kept of the same files (document_scans): that read ends a minute or
 * two after they press send. Null = no name on it, or no copy came. A wallet's own export often has no name.
 */
const holderOn = async (svc: Svc, id: string, paths: string[], waitMs: number): Promise<{ name: string | null; type: string | null }> => {
   for (const until = Date.now() + waitMs; ; ) {
      const { data } = await svc.from('document_scans').select('doc_type, paths, holder_name:extracted->>holder_name').eq('origin', 'proof_request').eq('slot', id);
      const mine = ((data ?? []) as Array<{ doc_type: string | null; paths: string[] | null; holder_name: string | null }>).filter((s) => (s.paths ?? []).some((p) => paths.includes(p)));
      if (mine.length) {
         const named = mine.find((s) => s.holder_name);
         return { name: named?.holder_name ?? null, type: named?.doc_type ?? mine[0].doc_type };
      }
      if (Date.now() >= until) return { name: null, type: null };
      await new Promise((r) => setTimeout(r, 8_000));
   }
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
         svc.from('proof_requests').select('id, user_id, items, files, bet_find').eq('id', id).maybeSingle(),
         svc.from('telegram_bot_settings').select('key, value').in('key', ['kyc_alert_chat_id', DOCUMENT_SCANS_KEY])
      ]);
      if (!row) return { ok: false, error: 'not found' };
      // What they send to show who paid them for it has betting on it by nature: a person looks at that one.
      row.files = ((row.files ?? []) as FileRow[]).filter((f) => f.item !== BET_BUSINESS_ITEM);
      if (!row.files.length) return { ok: true, post: null };
      const before = (row.bet_find ?? null) as BetFind | null;
      const read = await readBets(svc, row);
      const find: BetFind = { ...toBetFind(read.scans, read.unread, new Date().toISOString()), read_at: readAt };
      const save = async () => {
         if (opts.dry) return;
         const { error } = await svc.from('proof_requests').update({ bet_find: find }).eq('id', id);
         if (error) console.error('proof bets: not saved', id, error.message);
      };
      const waitMs = opts.dry || !scansFromRows(settings) ? 0 : (opts.waitMs ?? HOLDER_WAIT_MS);
      if (read.photos.length && (find.unread || !find.names.length)) {
         // On the page at once, in case this run is stopped while it waits for the copy.
         await save();
         const isHistory = (path: string) => isHistoryItem((row.items ?? []).find((i: Item) => i.id === row.files.find((f: FileRow) => f.path === path)?.item));
         const copied = copyScans(await copiesOf(svc, id, read.photos, waitMs), read.merchants, read.own, isHistory);
         if (copied.length) Object.assign(find, toBetFind([...read.scans, ...copied], read.unread, find.at));
         if (find.unread && !find.names.length) {
            const { data: now } = await svc.from('proof_requests').select('ai_read, submitted_at').eq('id', id).maybeSingle();
            // An older send's read says nothing about these files.
            const fresh = Date.parse(now?.ai_read?.at ?? '') >= Date.parse(now?.submitted_at ?? '');
            const said = fresh ? saysBetting(now?.ai_read) : [];
            if (said.length) {
               find.maybe = uniq([...(find.maybe ?? []), ...said.map((l) => gamblingName(l, read.merchants, read.own) ?? 'betting')]).slice(0, 5);
               find.said = said[0].slice(0, 220);
               if (!find.paths.length) find.paths = historyPaths(row);
            }
         }
      }
      const counted = find.counts;
      if (counted) {
         // On the page at once; the rule waits to know whose history it is.
         find.counts = false;
         await save();
         const [holder, own] = await Promise.all([holderOn(svc, id, find.paths, waitMs), loadAccountHolderName(svc, row.user_id).catch(() => null)]);
         if (whoseName(holder.name, holder.type, own) === 'other') find.other_name = true;
         else find.counts = true;
      }
      const told = before?.told_at && sameFind(before, find) ? before : null;
      // Never its old read_at: these files were read now.
      if (told) Object.assign(find, { at: told.at, told_at: told.told_at, ...(told.done ? { done: told.done } : {}) });
      // Saved before the rule runs: betting_size reads it, and a reject that fails leaves the find on the page.
      await save();

      const [{ data: user }, { data: loan }] = await Promise.all([
         svc.from('users').select('username, display_name, loan_access_status, account_status, loan_requests_blocked, blocked_for_good_at').eq('id', row.user_id).maybeSingle(),
         svc.from('loans').select('loan_amount').eq('borrower_user_id', row.user_id).eq('loan_status', 'Requested').is('funded_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle()
      ]);
      const done = !opts.dry && !told && find.counts ? await rejectForGambling(svc, row.user_id, user, 'proof link history', { php: find.php, open: find.open, ...(find.days ? { days: find.days } : {}) }) : null;
      if (done) find.done = done.done;
      const asked = askedWords(row, find.paths.length ? find.paths : historyPaths(row));
      const handle = user?.username ? `@${user.username}` : null;
      const who = [user?.display_name?.trim(), handle && `(${handle})`].filter(Boolean).join(' ') || row.user_id.slice(0, 8);
      const post = betPost(find, who, { asked, done: done?.line, request: loan ? { amount: loan.loan_amount } : null });
      if (opts.dry) {
         console.log(`[proofBets] dry ${id} names ${find.names.length} php ${find.php}${find.said ? ' said' : ''}${find.unread ? ' unread' : ''} ${Date.now() - began} ms`);
         return { ok: true, find, post };
      }
      if (post && !told) {
         const text = [post.title, ...post.lines].join('\n');
         const chat = ((settings ?? []) as Array<{ key: string; value: string }>).find((r) => r.key === 'kyc_alert_chat_id')?.value;
         const sent = await Promise.all([
            chat
               ? sendTelegramMessage(chat, text.slice(0, 3900), {
                    inlineKeyboard: withProfileButton([[{ text: '👀 See the file', url: 'https://moodeng.app/admin/proof-requests' }]], row.user_id),
                    aboutUserIds: [row.user_id]
                 }).then(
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
