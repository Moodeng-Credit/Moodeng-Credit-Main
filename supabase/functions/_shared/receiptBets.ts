// Betting on a photo from Messenger that is NOT proof of income: one payment receipt, a screenshot of a betting app
// (George, 2026-12-25: "build the betting alert for messenger receipts").
//
// Such a photo is answered ("this is not proof, send this instead") and its income_documents row is removed
// (incomeDocs.dropNotProof). The betting read of every photo ran next to the normal read, but with the row gone its
// answer was thrown away: a receipt to a betting site only said "not proof of income" in a support ticket.
//
// Now, before the row goes: a betting name on the photo, in the reader's rows or in the reader's own words → one post to
// the team with the photo under it, and a row in public.receipt_bets, which the person's page and the post about a loan
// request read (betFind.receiptBet).
//
// NOTHING IS AUTOMATIC HERE. One receipt does not say whose account paid, so `counts` is always false: nobody is turned
// down or held, and the borrower's reply is the same as before. The team looks and decides.
import { adminProfileUrl, withProfileButton } from './adminProfile.ts';
import { type BetFind, daysWords, isGenericBet, MAYBE_TITLE, sizeWords } from './betFind.ts';
import { type BetSize, dayIn, sizeOfLines } from './betSize.ts';
import { postDiscord } from './discord.ts';
import { backupOnly } from './gamblingBackup.ts';
import { geminiKeyOf } from './incomeDocPapers.ts';
import { checkPhotosForGambling, cleanLine, gamblingName, loadGamblingMerchants, type PhotoCheck } from './statementGambling.ts';
import { sendAsking } from './postedCard.ts';
import { chatOf } from './teamPostMoves.ts';
import { sendTelegramFiles, type TelegramUpload } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
type Row = { date?: string | null; description?: string | null; amount?: number | null };

/** What the readers said about one send. */
export type ReceiptRead = {
   /** Why the reader said it is not proof: "Single payment receipt for ₱500.00 paid to Lucky Test Bet, not proof of income". */
   words?: string | null;
   /** The app or company the reader named. */
   institution?: string | null;
   rows?: readonly Row[] | null;
   /** The line-by-line betting read of the photos (checkPhotosForGambling); null = no photos, or not done in time. */
   photos?: PhotoCheck | null;
};

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Betting names in the reader's own words. A general word ("casino") the words say is NOT there does not count; a name from
 * the list always does: a needless look costs less than a missed one. Pure.
 */
export const namesInWords = (words: string | null | undefined, merchants: readonly string[], own: readonly string[]): string[] => {
   const found = String(words ?? '')
      .split(/[;,]|\.(?!\d)/)
      .flatMap((clause) => {
         const name = gamblingName(cleanLine(clause), merchants, own);
         if (!name) return [];
         const denied = isGenericBet(name) && new RegExp(`\\b(?:not?|without|never)\\b.*\\b${escaped(name)}\\b`, 'i').test(clause);
         return denied ? [] : [name];
      });
   return [...new Set(found)];
};

/** The one peso amount in the reader's words ("₱1,250.00", "PHP 500"), or null when there is none or more than one. Pure. */
export const pesosInWords = (words: string | null | undefined): number | null => {
   const all = [...String(words ?? '').matchAll(/(?:₱|\bphp\b|\bP(?=\d))\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?/gi)].map((m) => Number(`${m[1].replace(/,/g, '')}${m[2] ?? ''}`));
   const one = [...new Set(all)].filter((n) => n > 0);
   return one.length === 1 ? one[0] : null;
};

/** What the readers said → the find, or null when nothing looks like betting. Pure. */
export const receiptFind = (
   read: ReceiptRead,
   from: { merchants: readonly string[]; own?: ReadonlyArray<string | null | undefined>; paths: readonly string[]; at: string }
): BetFind | null => {
   const own = (from.own ?? []).filter((n): n is string => typeof n === 'string' && n.trim().length > 0);
   const photos = read.photos ?? null;
   const rowHits = (read.rows ?? []).flatMap((r) => {
      const line = cleanLine(String(r?.description ?? ''));
      const name = line ? gamblingName(line, from.merchants, own) : null;
      return name ? [{ name, line, amount: typeof r.amount === 'number' ? r.amount : null, when: r.date ?? null }] : [];
   });
   const said = namesInWords([read.words, read.institution].filter(Boolean).join('; '), from.merchants, own);

   // The same line seen by two readers is one line: the most any one of them counted.
   const count = new Map<string, { name: string; count: number }>();
   const add = (name: string, n: number) => {
      const before = count.get(key(name));
      count.set(key(name), { name: before?.name ?? name, count: Math.max(before?.count ?? 0, n) });
   };
   for (const n of photos?.listed ?? []) add(n.name, n.count);
   for (const name of new Set(rowHits.map((h) => h.name))) add(name, rowHits.filter((h) => h.name === name).length);
   for (const name of said) add(name, 1);

   const all = [...count.values()].sort((a, b) => b.count - a.count);
   const names = all.filter((n) => !isGenericBet(n.name));
   const listed = new Set(names.map((n) => key(n.name)));
   // Names only an AI calls betting, and general words: "may be". Next to a name from the list a general word adds nothing.
   const unsure = [...(photos ? [...photos.ai, ...backupOnly(photos)] : []), ...(names.length ? [] : all.map((n) => n.name))];
   const maybe = [...new Map(unsure.filter((n) => !listed.has(key(n))).map((n) => [key(n), n.slice(0, 60)])).values()].slice(0, 5);
   if (!names.length && !maybe.length) return null;

   // The pesos: the photo's own lines first, then the rows, then the reader's words. Only for a name from the list.
   const sized: BetSize[] = names.length
      ? [
           ...(photos?.bet ? [photos.bet] : []),
           ...(rowHits.some((h) => !isGenericBet(h.name)) ? [sizeOfLines(rowHits.filter((h) => !isGenericBet(h.name)))] : []),
           ...(pesosInWords(read.words) != null ? [{ php: pesosInWords(read.words) as number, open: 0 }] : [])
        ]
      : [];
   // One that read an amount, else one that read every line (money that only came back), else not read.
   const size = sized.find((s) => s.php > 0) ?? sized.find((s) => s.open === 0) ?? { php: 0, open: 1 };
   const days = [...(size.days ?? []).map((d) => d.d), ...rowHits.flatMap((h) => dayIn(h.when) ?? [])].sort();
   return {
      at: from.at,
      read_at: from.at,
      names,
      ...(maybe.length ? { maybe } : {}),
      php: names.length ? size.php : 0,
      open: names.length ? size.open : 0,
      lines: rowHits.map((h) => h.line).slice(0, 8),
      paths: [...from.paths],
      ...(days.length ? { from: days[0], to: days[days.length - 1] } : {}),
      ...(read.words ? { said: cleanLine(read.words) } : {}),
      counts: false
   };
};

/** The team's post about it. Pure. */
export const receiptPost = (f: BetFind, who: string, request: { amount: number | string | null } | null): { title: string; lines: string[] } => {
   const days = daysWords(f);
   return {
      title: f.names.length ? `🎰 BETTING on a photo from Messenger: ${who}` : `${MAYBE_TITLE}${who}`,
      lines: [
         f.names.length ? `${f.names.map((n) => n.name).slice(0, 5).join(', ')}: ${sizeWords({ php: f.php, open: f.open })}${days ? `, ${days}` : ''}.` : '',
         f.maybe?.length ? `Not sure about: ${f.maybe.join(', ')}.` : '',
         f.said ? `What the AI saw: “${f.said}”` : '',
         'It is not proof of income, so it is not with their papers. See it in the Gambling row on their page.',
         request ? `They have a $${Number(request.amount ?? 0)} request open. Look at this first.` : '',
         'It may be another person’s account. Nothing was done automatically: you decide.'
      ].filter(Boolean)
   };
};

export type ReceiptSend = {
   userId: string;
   who: string;
   chat?: string | null;
   /** Their open request, for the post. */
   request?: { amount: number | string | null } | null;
   /** Fingerprints of the files: the same photo sent again is not told again. */
   hashes: readonly string[];
   uploads?: TelegramUpload[];
};

/**
 * Saves the find and tells the team, once for the same photo. Never throws: the borrower's answer and the clean-up of the
 * paper go on whatever happens here. A post that reached nobody is tried again when the photo is read again.
 */
export const tellReceiptBets = async (svc: Svc, look: () => BetFind | null, send: ReceiptSend): Promise<'none' | 'told' | 'before' | 'failed'> => {
   try {
      const find = look();
      if (!find) return 'none';
      const hashes = [...send.hashes];
      // Only when EVERY photo in this send was told before: an old receipt next to a new one is news.
      const { data: before, error: readError } = hashes.length
         ? await svc.from('receipt_bets').select('id, told_at').eq('user_id', send.userId).contains('hashes', hashes).order('created_at', { ascending: false }).limit(1).maybeSingle()
         : { data: null, error: null };
      if (readError) console.error('receipt bets: earlier finds not read', readError.message);
      if (before?.told_at) return 'before';
      let id: string | null = before?.id ?? null;
      if (!id) {
         const { data: saved, error } = await svc.from('receipt_bets').insert({ user_id: send.userId, hashes, bet_find: find }).select('id').maybeSingle();
         // Not saved: the team still hears about it now.
         if (error) console.error('receipt bets: save failed', error.message);
         id = saved?.id ?? null;
      }
      const post = receiptPost(find, send.who, send.request ?? null);
      const sent = await Promise.all([
         send.chat ? toTelegram(svc, send.chat, id, post, send) : false,
         postDiscord(
            { embeds: [{ title: post.title.slice(0, 250), description: `${post.lines.join('\n').slice(0, 3700)}\n${adminProfileUrl(send.userId)}`, color: 0xb91c1c }] },
            { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
         ).catch(() => false)
      ]);
      const told = sent.some(Boolean);
      if (told && id) {
         const { error } = await svc.from('receipt_bets').update({ told_at: new Date().toISOString() }).eq('id', id);
         if (error) console.error('receipt bets: told_at not saved', error.message);
      }
      console.log(`[receiptBets] names ${find.names.length} maybe ${find.maybe?.length ?? 0} php ${find.php} ${told ? 'told' : 'not told'}`);
      return told ? 'told' : 'failed';
   } catch (err) {
      console.error('receipt bets: failed', err instanceof Error ? err.message : err);
      return 'failed';
   }
};

const PATH = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[\w-]+(?:\.[\w-]+)*$/i;
/**
 * What one photo in income-docs would say, by the photo read alone (kyc-cross-check {"receipt_bets_try": path}). Saves and
 * sends nothing; the answer is in the function's log too, for a call that does not wait. Never throws.
 */
export const tryReceiptBets = async (svc: Svc, path: string): Promise<{ ok: boolean; error?: string; photos?: PhotoCheck | null; post?: ReturnType<typeof receiptPost> | null }> => {
   if (!PATH.test(path)) return { ok: false, error: 'bad path' };
   try {
      const began = Date.now();
      const { data: blob, error } = await svc.storage.from('income-docs').download(path);
      if (error || !blob) return { ok: false, error: 'file not found' };
      const [merchants, { data: kyc }, geminiKey] = await Promise.all([
         loadGamblingMerchants(svc),
         svc.from('kyc_identities').select('full_name').eq('user_id', path.slice(0, 36)).limit(1).maybeSingle(),
         geminiKeyOf(svc)
      ]);
      const own = [kyc?.full_name];
      const file = { name: path.slice(37), mime: blob.type || 'image/jpeg', bytes: new Uint8Array(await blob.arrayBuffer()) };
      const photos = await checkPhotosForGambling({ files: [file], geminiKey, merchants, ownNames: own, feature: 'income_gambling' });
      const find = receiptFind({ photos }, { merchants, own, paths: [path], at: new Date().toISOString() });
      const post = find ? receiptPost(find, 'someone', null) : null;
      console.log(`[receiptBets] try ok ${photos?.ok ?? 'no photo'} lines ${photos?.lines ?? 0} ${post ? `${post.title} | ${post.lines[0]}` : 'nothing found'} ${Date.now() - began} ms`);
      return { ok: true, photos, post };
   } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      console.error('receipt bets: try failed', why);
      return { ok: false, error: why };
   }
};

const toTelegram = async (svc: Svc, chat: string, id: string | null, post: { title: string; lines: string[] }, send: ReceiptSend): Promise<boolean> => {
   try {
      const options = { inlineKeyboard: withProfileButton([], send.userId), aboutUserIds: [send.userId] };
      const text = [post.title, ...post.lines].join('\n').slice(0, 3900);
      const about = { kind: 'bets' as const, ref: id ?? send.userId, user: send.userId, asks: post.title.startsWith(MAYBE_TITLE) };
      const sent = (await sendAsking(svc, about, chat, text, options)) as { message_id?: number } | undefined;
      // The photo itself, under the post.
      const files = (send.uploads ?? []).slice(0, 10);
      if (files.length) await sendTelegramFiles(chatOf(sent, chat), files, { replyToMessageId: sent?.message_id }).catch((err) => console.error('receipt bets: photo not posted', err instanceof Error ? err.message : err));
      return true;
   } catch (err) {
      console.error('receipt bets: telegram failed', err instanceof Error ? err.message : err);
      return false;
   }
};
