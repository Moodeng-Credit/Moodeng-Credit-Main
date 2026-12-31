// The paper checks (paperChecks.ts) for papers that are not a proof of income of their own: the saved copy of everything
// read at sign-up, on a proof link, in a money history and on a bill (documentScans.ts). And for papers read before the
// checks existed (kyc-cross-check {"paper_checks": …}). A proof of income gets its checks in incomeDocs.ts.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { saveFileChecks } from './fileChecks.ts';
import { fileMarkers } from './fileForensics.ts';
import { balanceOff, pdfTextForBalance, withRowsOfFile, signsFromBalance, buildSections, type CheckSection, type Extracted, type Flag, type Metrics, madeWithOf, nameFlags, pdfWords, photosForSample, photosForWords, readPdfInfo, reusedIn, riskOf, scoreOf, WHOLE_PDF_PAGES } from './incomeDocs.ts';
import { geminiKeyOf } from './incomeDocPapers.ts';
import { balancePlaces, GCASH_LIST_GAPS, isGcashList, placesWithText } from './balanceOrder.ts';
import { balanceFlags, closeGap, dropInterestTable } from './incomeDocChecks.ts';
import { oneRepeatDropped, REPEAT_ROWS_FIXED_AT } from './savedDocMath.ts';
import { asOpened } from './lockedPdfs.ts';
import { printedSigns } from './printedBreaks.ts';
import { otherAccounts } from './docAccounts.ts';
import { nameLevel } from './nameLevel.ts';
import { type NotLooked, notLookedOf, OTHERS_UNCHECKED_FLAG, SAMPLE_UNCHECKED_FLAG } from './notLooked.ts';
import { askedThrice } from './othersLook.ts';
import { notTheirOwn } from './ownAccounts.ts';
import { type HoldCode, holdWords, keepFound, paperChecks, type PaperChecks, withFileTag, withMadeUp, withNotLooked, withSample } from './paperChecks.ts';
import { madeUpSigns, manilaDay } from './paperFake.ts';
import { pageFacts } from './picturePdf.ts';
import { openPhotos, type PaperPrint, type SampleFound, sampleIn } from './samplePaper.ts';
import { closedForSample, loadSampleMode, rejectForSample } from './samplePaperReject.ts';
import { readNameAgain, withSecondName } from './secondName.ts';
import type { GamblingFile } from './statementGambling.ts';
import { sendTelegramMessage, type TelegramInlineKeyboard } from './telegram.ts';
import { WHOSE_PAPER_ID } from './whosePaper.ts';

type Db = Pick<SupabaseClient, 'rpc'> & Partial<Pick<SupabaseClient, 'from' | 'storage'>>;

/** The file's own tags, worded as the team sees them. Pure. */
export const madeWith = (bytes: readonly Uint8Array[]): string | null => {
   for (const m of bytes.flatMap((b) => [fileMarkers(b), ...pageFacts(b).map((p) => p.markers)])) {
      const what = m.aiLabel ?? (m.generator ? `carries a ${m.generator} tag` : m.editor ? `saved by ${m.editor}` : null);
      if (what) return what;
   }
   return null;
};

const mimeOfPath = (path: string) =>
   /\.pdf$/i.test(path) ? 'application/pdf' : /\.png$/i.test(path) ? 'image/png' : /\.webp$/i.test(path) ? 'image/webp' : 'image/jpeg';
const asFiles = (paths: readonly string[], bytes: readonly Uint8Array[]): GamblingFile[] =>
   bytes.map((b, i) => ({ name: paths[i]?.split('/').pop() ?? `file ${i + 1}`, mime: mimeOfPath(paths[i] ?? ''), bytes: b })) as GamblingFile[];

/** approvedOnly = the name of an ID check we approved, or none: what a reader may be told is their own name. */
export const idNameOf = async (svc: Pick<SupabaseClient, 'from'>, userId: string, approvedOnly = false): Promise<string | null> => {
   const ids = svc.from('kyc_identities').select('full_name').eq('user_id', userId);
   const { data } = await (approvedOnly ? ids.eq('session_status', 'Approved') : ids)
      .not('full_name', 'is', null)
      .order('session_created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   return (data as { full_name?: string | null } | null)?.full_name ?? null;
};

/** Did somebody else's account send one of these files? Their own second account does not count (ownAccounts.ts). Null = our database gave no answer. */
export const sentByOthers = async (svc: Pick<SupabaseClient, 'from'>, userId: string, hashes: readonly string[] | null): Promise<boolean | null> => {
   if (!hashes?.length) return false;
   const found = await Promise.all(
      ['document_scans', 'income_documents'].map((t) =>
         askedThrice<{ user_id: string }>(() => svc.from(t).select('user_id').overlaps('file_hashes', [...hashes]).neq('user_id', userId).limit(50))
      )
   );
   const others = found.flatMap((r) => (r ?? []).map((x) => x.user_id));
   if (!others.length && found.includes(null)) return null;
   return (await notTheirOwn(svc, userId, others)).size > 0;
};

type SavedScan = { userId: string | null; origin: string; slot?: string | null; paths: string[]; doc: Extracted; bytes?: Uint8Array[]; /** A later run: a sample waits for a person too. */ late?: true };
/** A copy of a proof of income: that row has its own checks. The dashboard's bill is a copy with nothing else behind it. */
const hasOwnChecks = (origin: string, slot: string | null | undefined) => origin === 'income_doc' && slot !== 'dashboard_bill';

const WHERE: Record<string, string> = { statement: 'money history', intake_card: 'sign-up paper', proof_request: 'proof link', income_doc: 'bill' };
/**
 * Scanned PDFs whose picture can't be taken out. A bill like that is read as the PDF itself (incomeDocs.ts wholePdf), so
 * this check looks at the PDF itself too: else a paper marked SAMPLE would pass, only because a phone saved it as PDF.
 * `texts` = pdfWords(files), one for each PDF. Pure.
 */
export const wholeScans = <T extends { mime: string; bytes: Uint8Array }>(files: readonly T[], texts: readonly string[]): T[] =>
   files.filter((f) => f.mime === 'application/pdf').filter((f, i) => (texts[i] ?? '').trim().length <= 40 * WHOLE_PDF_PAGES && !photosForWords([f]).length);

/** `open` = the paths of the files with a photo that got no answer. */
export type Printing = { print: PaperPrint | null; open: string[] };
/** What is printed on it: does it say itself that it is not real, which addresses (samplePaper.ts)? Null = the switch is off. */
export const printOnPaper = async (svc: Db, s: Pick<SavedScan, 'paths' | 'bytes' | 'slot'>): Promise<Printing | null> => {
   if (!s.bytes?.length || (await loadSampleMode(svc as Pick<SupabaseClient, 'from'>)) === 'off') return null;
   const files = asFiles(s.paths, s.bytes);
   const texts = await pdfWords(files);
   const whole = s.slot === 'dashboard_bill' ? wholeScans(files, texts).map((f) => ({ ...f, file: files.indexOf(f) })) : [];
   const photos = [...photosForSample(files, texts), ...whole];
   const print = await sampleIn(photos, texts, () => geminiKeyOf(svc));
   return { print, open: [...new Set(openPhotos(print, photos).map((p) => s.paths[p.file ?? 0]))] };
};
/** The three lines the team sees on each file of it (fileChecks.ts). */
const tellFiles = (svc: Db, s: SavedScan, print: PaperPrint | null, account: string | null) =>
   saveFileChecks(svc, () => ({
      files: asFiles(s.paths, s.bytes ?? []).map((f, i) => ({ path: s.paths[i], mime: f.mime, bytes: f.bytes, locked: f.mime === 'application/pdf' && readPdfInfo(f.bytes).encrypted })),
      docType: s.doc.doc_type ?? null,
      extracted: s.doc,
      print,
      sentDay: manilaDay(Date.now()),
      account
   }));
/** The team hears it at once, and the account is closed by the rule. */
const actOnSample = async (svc: SupabaseClient, s: SavedScan, found: SampleFound): Promise<void> => {
   // No account yet: the label stays on the paper, and the grade looks at it again.
   if (!s.userId) return;
   const done = await rejectForSample(svc, s.userId, found, WHERE[s.origin] ?? 'paper');
   if (!done) return;
   const { data: chat } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
   const { data: user } = await svc.from('users').select('username, display_name').eq('id', s.userId).maybeSingle();
   const to = (chat as { value?: string | null } | null)?.value;
   const u = user as { username?: string | null; display_name?: string | null } | null;
   if (to) await sendTelegramMessage(to, `${u?.display_name ?? u?.username ?? s.userId}\n${done.line}`.slice(0, 3900)).catch(() => undefined);
   if (closedForSample(done)) console.log('sample paper: closed', s.userId);
};

/** The team's chat, and how they know this person. */
export const teamPost = async (svc: Pick<SupabaseClient, 'from'>, userId: string, say: (who: string) => string, buttons?: TelegramInlineKeyboard): Promise<void> => {
   const { data: chat } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
   const to = (chat as { value?: string | null } | null)?.value;
   if (!to) return;
   const { data: user } = await svc.from('users').select('username, display_name').eq('id', userId).maybeSingle();
   const u = user as { username?: string | null; display_name?: string | null } | null;
   await sendTelegramMessage(to, say(u?.display_name ?? u?.username ?? 'Someone').slice(0, 3900), buttons ? { inlineKeyboard: buttons } : undefined).catch((err) =>
      console.error('paper checks: post failed', err instanceof Error ? err.message : err)
   );
};
export const LINK_BUTTONS: TelegramInlineKeyboard = [[{ text: '👀 Review', url: 'https://moodeng.app/admin/proof-requests' }]];

/**
 * What is open on this copy now. The same files are read again when they answer our questions: a look that had its answer then keeps it.
 * `was` = the checks saved before, null = none. Pure.
 */
export const openNow = (was: PaperChecks | null, printOpen: readonly string[], othersOpen: boolean, now: string): NotLooked | null => {
   const before = was?.not_looked;
   const still = (code: string) => !was || before?.codes.includes(code) === true;
   const files = still(SAMPLE_UNCHECKED_FLAG) ? printOpen.filter((p) => !before || before.files.includes(p)) : [];
   const open = notLookedOf([
      { code: SAMPLE_UNCHECKED_FLAG, files },
      ...(othersOpen && still(OTHERS_UNCHECKED_FLAG) ? [{ code: OTHERS_UNCHECKED_FLAG, files: [] }] : [])
   ]);
   return open && { ...open, since: now, at: now };
};
const checksOf = (v: unknown): PaperChecks | null => (v && typeof v === 'object' && !Array.isArray(v) && Array.isArray((v as PaperChecks).hold) ? (v as PaperChecks) : null);

/**
 * The checks of a paper our reader could not use: what the file itself says, and what is printed on it. Between the pages
 * of a money history the tag, and a date or address that can't be real, are told, not held: a held page would take the whole
 * history out (app_private.papers_history_ok). Null = nothing to save. Pure.
 */
export const unreadChecks = (origin: string, bytes: readonly Uint8Array[], print: PaperPrint | null, sentAt = Date.now()): PaperChecks | null => {
   const held = origin !== 'statement';
   const signs = madeUpSigns({ docType: null, extracted: { readable: false }, printed: print?.printed, sentDay: manilaDay(sentAt) });
   const checks = withMadeUp(withFileTag(madeWith(bytes), held), signs, held);
   return print?.sample ? withSample(checks, print.sample.words) : checks;
};

/** What keeps a link open by itself (app_private.link_signs has the same four). */
const LINK_SIGNS: ReadonlySet<HoldCode> = new Set(['edited', 'reused', 'made_up', 'sample']);
/** What the reader saw on it that looks changed, in its own words: the form's "visual_anomaly". Pure. */
const seenOn = (doc: Extracted | null): string[] => (Array.isArray(doc?.visual_anomalies) ? doc!.visual_anomalies.filter((v) => typeof v === 'string' && v.trim() !== '') : []);
const signed = (a: Extracted) => signsFromBalance(Array.isArray(a.transactions) ? a.transactions : []).transactions;
/** Balances that do not follow in the text of the PDF itself, on each account of it (printedBreaks.ts). Never from a photo or a scan. */
export const numbersOff = async (doc: Extracted, files: ReadonlyArray<{ mime: string; bytes: Uint8Array }>): Promise<string[]> => {
   const text = await pdfTextForBalance(doc, files);
   return text ? [doc, ...otherAccounts(doc)].flatMap((a) => printedSigns(signed(a), text)) : [];
};
/**
 * What the team is told about a file of a proof link, or null: a look without an answer, and each sign that keeps the link open, with what was
 * seen. Only what is new since `was`. `sampleTold` = a sample has a post of its own (actOnSample). Pure.
 */
export const linkNews = (checks: PaperChecks | null, was: PaperChecks | null, sampleTold: boolean, seen: readonly string[] = []): string | null => {
   if (!checks) return null;
   const signs = checks.hold.filter((h) => LINK_SIGNS.has(h) && !was?.hold.includes(h) && !(h === 'sample' && sampleTold));
   const more = was ? [] : seen.map((v) => `it looks changed: ${v}`);
   const numbers = (checks.numbers ?? []).filter((n) => !was?.numbers?.length || !was.numbers.includes(n));
   const lines = [...holdWords({ ...checks, hold: signs }).map((w) => `🔴 ${w}`), ...[...more, ...numbers].slice(0, 6).map((w) => `🟠 ${w.slice(0, 300)}`), ...(checks.not_looked && !was?.not_looked ? [checks.not_looked.line] : [])];
   return lines.length ? lines.join('\n') : null;
};

/**
 * The places of a read where the balance does not follow: how many are honest and why (balanceOrder.ts Cause), and those nothing explains with the rows
 * around the first six (day, amount, balance). `text` = what is printed inside the PDF: then each says whether the file prints it so ("printed"), has a
 * row we lost ("lost") or has other numbers than we copied ("misread"). `gap` = the amount that has no row: the same small one again and again is a fee
 * that is not printed. For the dry calls. Pure.
 */
export const placesOf = (doc: Extracted, text = '') => {
   const each = [doc, ...otherAccounts(doc)].map((a) => {
      const { rows: tx, places, checked } = placesWithText(signed(a), text);
      return { tx, places, checked };
   });
   const causes: Record<string, number> = {};
   for (const e of each) for (const [c, n] of Object.entries(e.places.causes)) causes[c] = (causes[c] ?? 0) + n;
   const rows = each.flatMap(({ tx, places, checked }) =>
      places.breaks.map((b, n) => ({ at: b.at, gap: Math.min(Math.abs(b.missing), Math.round(Math.abs(b.after - b.before + b.amount) * 100) / 100), ...(checked ? { text: checked[n].text, ...(checked[n].rows ? { lost_rows: checked[n].rows } : {}) } : {}), around: tx.slice(Math.max(0, b.i - 2), b.i + 3).map((t) => [t.date, t.amount, t.balance]) }))
   );
   const of = (t: string) => each.reduce((n, e) => n + (e.checked ?? []).filter((b) => b.text === t).length, 0);
   return {
      // GCash's own PDF by its title and columns: what its list leaves out is no sign there.
      ...(text ? { gcash_list: text.split('\f').some(isGcashList) } : {}),
      explained: causes,
      not_explained: rows.length,
      ...(each.some((e) => e.checked) ? { in_the_pdf: { printed: of('printed'), lost: of('lost'), misread: of('misread'), rows_we_lost: rows.reduce((n, r) => n + (('lost_rows' in r && r.lost_rows) || 0), 0) } } : {}),
      rows: rows.slice(0, 6)
   };
};
/** What is printed inside the PDFs of a saved paper, for the dry calls: a locked one in the copy that was opened. Null = a file is gone. */
const savedPdfText = async (svc: SupabaseClient, doc: Extracted, paths: readonly string[]): Promise<string | null> => {
   if (!paths.some((p) => mimeOfPath(p) === 'application/pdf') || !balanceOff(doc)) return '';
   const got = await loadPaths(svc, paths, paths.length);
   if (got.paths.length < paths.length) return null;
   const bytes = await Promise.all(got.bytes.map(async (b, i) => (await asOpened(svc, got.buckets[i], got.paths[i], { bytes: b })).bytes));
   return await pdfTextForBalance(doc, asFiles(got.paths, bytes));
};
/** A saved read as the reader hands it on today: with the rows it had lost and the PDF has (rowsFromText.ts). `put_in` / `put_right` = how many. */
const asReadToday = (saved: Extracted, text: string | null): { doc: Extracted; said: { put_in?: number; put_right?: number } } => {
   const first = saved.transactions?.[0]?.page ?? 1;
   const { doc, added, fixed } = text ? withRowsOfFile(saved, [{ page: first, text }]) : { doc: saved, added: 0, fixed: 0 };
   return { doc, said: added || fixed ? { put_in: added, put_right: fixed } : {} };
};
/** Over all papers: what the PDFs say about the places nothing explains. `lost` and `misread` are our reader's. */
const sumText = (papers: ReadonlyArray<Pick<ReturnType<typeof placesOf>, 'in_the_pdf'> & { put_in?: number; put_right?: number }>) => {
   const put = { put_in: papers.reduce((n, p) => n + (p.put_in ?? 0), 0), put_right: papers.reduce((n, p) => n + (p.put_right ?? 0), 0) };
   const sum = { papers: 0, printed: 0, lost: 0, misread: 0, rows_we_lost: 0 };
   for (const { in_the_pdf: t } of papers) if (t && t.printed + t.lost + t.misread) for (const k of Object.keys(sum) as Array<keyof typeof sum>) sum[k] += k === 'papers' ? 1 : t[k];
   return { ...sum, ...put };
};
const BALANCE_CODES = new Set(['running_balance', 'balance_math', 'read_unreliable', 'read_slips', 'rows_incomplete', GCASH_LIST_GAPS]);
/**
 * The same for papers sent on the form (kyc-cross-check {"form_balance_dry": <days>}, or {"days", "from", "count"}: a long span runs out of
 * compute, so it goes in slices, the newest first): what the saved read says about its balances today, next to what
 * was saved with it. Reads saved rows only; saves and tells nothing.
 */
export async function formBalanceDry(svc: SupabaseClient, days: number, part: { from: number; count: number } | null = null) {
   const { from, count } = part ?? { from: 0, count: 500 };
   const { data, error } = await svc
      .from('income_documents')
      .select('id, doc_type, created_at, decision, verdict, files, flags, extracted')
      .eq('status', 'done')
      .in('doc_type', ['gcash_history', 'maya_history', 'bank_statement'])
      .gte('created_at', new Date(Date.now() - days * 86_400_000).toISOString())
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + count - 1);
   if (error) return { ok: false, error: error.message };
   const rows = (data ?? []) as Array<{ id: string; doc_type: string; created_at: string; decision: string | null; verdict: string | null; files: Array<{ mime?: string; path?: string }> | null; flags: Flag[] | null; extracted: Extracted | null }>;
   const papers = [];
   for (const r of rows) {
      if (!r.extracted || !Array.isArray(r.extracted.transactions)) continue;
      // As the reader hands it on today: a bank's interest table under the list is not part of it.
      const saved = dropInterestTable(r.extracted);
      // As the first read decides it (incomeDocs.ts): photos when the read says so, else when every file is one.
      const photos = saved.from_photos ?? (!!r.files?.length && r.files.every((f) => f.mime !== 'application/pdf'));
      const text = await savedPdfText(svc, saved, (r.files ?? []).flatMap((f) => (f.path ? [f.path] : [])));
      const { doc, said } = asReadToday(saved, photos ? null : text);
      const again = [...balanceFlags({ ...doc, transactions: signed(doc) }, photos, text ?? ''), ...otherAccounts(doc).flatMap((a) => balanceFlags({ ...a, transactions: signed(a) }, a.from_photos, text ?? ''))];
      // Until then a row printed twice on a page was read once: that is an old read of ours, never a new mark (savedDocMath.ts says it the same way).
      const oldRead = Date.parse(r.created_at) < REPEAT_ROWS_FIXED_AT && oneRepeatDropped(doc);
      const now = again.filter((f) => !(oldRead && f.code === 'balance_math'));
      const tx = signed(doc);
      const gap = closeGap({ ...doc, transactions: tx }, balancePlaces(tx));
      const sum = gap ? { closing_minus_rows: gap, rows: tx.length, rows_without_balance: tx.filter((t) => t.balance == null).length, one_row_is_that_much: tx.some((t) => Math.abs(Math.abs(t.amount) - Math.abs(gap)) < 0.02) } : null;
      const was = (r.flags ?? []).filter((f) => BALANCE_CODES.has(f.code));
      const places = placesOf(doc, text ?? '');
      if (!was.length && !again.length && !Object.keys(places.explained).length && !said.put_in) continue;
      const codes = (f: Flag[]) => [...new Set(f.map((x) => `${x.code} (${x.severity})`))].sort();
      papers.push({ paper: r.id.slice(0, 8), day: r.created_at.slice(0, 10), type: r.doc_type, photos, decision: r.decision, verdict: r.verdict, was: codes(was), now: codes(now), ...said, ...(oldRead ? { old_read: 'only this saved read, from before a row printed twice was read twice (2026-12-13): a new paper of this kind gets no mark' } : {}), ...(sum && Math.abs(sum.closing_minus_rows) > 1 ? { sum } : {}), ...(text === null ? { note: 'a file is gone: not held against its text' } : {}), ...places });
   }
   const had = papers.filter((p) => p.was.some((c) => c.startsWith('running_balance')));
   const has = (p: { now: string[] }) => p.now.some((c) => c.startsWith('running_balance'));
   // A full slice: there may be more. The next one starts here.
   return { ok: true, ...(part ? { from, next: rows.length === count ? from + count : null } : {}), histories: rows.length, running_balance_was: had.length, loses_it: had.filter((p) => !has(p)).length, keeps_it: had.filter(has).length, gets_it: papers.filter((p) => has(p) && !had.includes(p)).length, places_in_pdfs: sumText(papers), papers };
}

/**
 * Which copies off a proof link would keep it open for their numbers or for what the reader saw (kyc-cross-check {"link_numbers_dry": <days>}).
 * Reads saved copies and, for a PDF whose rows break, its text; no AI; saves and tells nothing. Ids are only the start of one.
 */
export async function linkNumbersDry(svc: SupabaseClient, days: number) {
   const { data, error } = await svc
      .from('document_scans')
      .select('id, slot, paths, doc_type, created_at, extracted')
      .eq('origin', 'proof_request')
      .eq('readable', true)
      .gte('created_at', new Date(Date.now() - days * 86_400_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(500);
   if (error) return { ok: false, error: error.message };
   const rows = (data ?? []) as Array<{ id: string; slot: string | null; paths: string[]; doc_type: string | null; created_at: string; extracted: Extracted }>;
   const all = [];
   for (const r of rows) {
      const seen = seenOn(r.extracted);
      const pdf = r.paths.some((p) => mimeOfPath(p) === 'application/pdf');
      const text = await savedPdfText(svc, r.extracted, r.paths);
      const { doc, said } = asReadToday(r.extracted, pdf ? text : null);
      const places = placesOf(doc, text ?? '');
      const numbers = text ? [doc, ...otherAccounts(doc)].flatMap((a) => printedSigns(signed(a), text)) : [];
      const n = places.not_explained;
      const why = !n ? (Object.keys(places.explained).length ? 'every place is explained' : null) : !pdf ? 'photos: our read, never a sign' : text === null ? 'a file is gone: could not be checked' : !text ? 'a scan: no text in it' : places.in_the_pdf?.printed ? 'at most two places the PDF prints so' : 'our read: the PDF does not print it so';
      if (why || seen.length || said.put_in)
         all.push({ copy: r.id.slice(0, 8), link: r.slot?.slice(0, 8) ?? null, day: r.created_at.slice(0, 10), type: r.doc_type, holds: numbers.length + seen.length > 0, ...said, ...places, numbers, seen, ...(numbers.length || !why ? {} : { why_not: why }) });
   }
   const found = all.filter((f) => f.holds);
   return { ok: true, copies: rows.length, would_hold: found.length, links: new Set(found.map((f) => f.link)).size, places_in_pdfs: sumText(all), found, falls_away: all.filter((f) => !f.holds) };
}

/** Right after a copy is saved, in the background. Never throws. */
export async function checkSavedScan(svc: Db, id: string, s: SavedScan, hashes: string[] | null): Promise<void> {
   try {
      if (hasOwnChecks(s.origin, s.slot) || typeof svc.from !== 'function') return;
      // The grade looks for this itself, before it decides (preScreening.ts). An unreadable paper is looked at too: "a sample,
      // not a payslip" is exactly what the reader calls unreadable.
      const printing = s.origin === 'prescreen_grade' ? null : await printOnPaper(svc, s);
      const print = printing?.print ?? null;
      const sample = print?.sample ?? null;
      // The same files read before keep their copy, and its checks.
      const { data: saved } = await svc.from('document_scans').select('doc_checks').eq('id', id).maybeSingle();
      const was = checksOf((saved as { doc_checks?: unknown } | null)?.doc_checks);
      const withOpen = (checks: PaperChecks | null, othersOpen: boolean): PaperChecks | null => {
         const open = openNow(was, printing?.open ?? [], othersOpen, new Date().toISOString());
         // No answer this time never wipes away what the time before found.
         const { not_looked: _open, ...found } = was ?? {};
         const kept = withNotLooked(printing?.open.length || was?.late_find ? keepFound(checks, found) : checks, open);
         return s.late && sample && kept ? { ...kept, late_find: true } : kept;
      };
      // A link closes by itself when all on it is clean: the team hears that this one does not, and why, once.
      const tellOpen = async (checks: PaperChecks | null) => {
         const news = s.origin === 'proof_request' && s.userId ? linkNews(checks, was, !s.late, seenOn(s.doc)) : null;
         if (!news) return;
         const files = s.paths.map((p) => p.split('/').pop()).slice(0, 4).join(', ');
         await teamPost(db, s.userId!, (who) => `📎 Proof link of ${who} (${files})\n${news}\nThe link does not close by itself. Nothing was decided and they were told nothing.`, LINK_BUTTONS);
      };
      const db = svc as Pick<SupabaseClient, 'from'>;
      if (s.doc.readable === false) {
         void tellFiles(svc, s, print, null);
         const checks = withOpen(unreadChecks(s.origin, s.bytes ?? [], print), false);
         if (!checks) return;
         const { error } = await svc.rpc('document_scan_checked', { p_id: id, p_checks: checks, p_holder: null, p_read: null });
         if (error) console.warn('paper checks: not saved', error.message);
         if (sample && !s.late) await actOnSample(svc as SupabaseClient, s, sample);
         await tellOpen(checks);
         return;
      }
      const idName = s.userId ? await idNameOf(db, s.userId) : null;
      void tellFiles(svc, s, print, idName);
      const key = Deno.env.get('DEEPSEEK_API_KEY');
      const read = key ? await readNameAgain({ holder: s.doc.holder_name, docType: s.doc.doc_type, idName, files: asFiles(s.paths, s.bytes ?? []) }, { key }) : null;
      const doc = withSecondName(s.doc, read);
      const reused = s.userId ? await sentByOthers(db, s.userId, hashes) : false;
      const looked = paperChecks({
         docType: doc.doc_type,
         extracted: doc,
         idName,
         sentAt: Date.now(),
         madeWith: madeWith(s.bytes ?? []),
         reused: reused ?? was?.hold.includes('reused') ?? false,
         printed: print?.printed
      });
      const numbers = s.origin === 'proof_request' ? await numbersOff(s.doc, asFiles(s.paths, s.bytes ?? [])) : [];
      const all = looked && numbers.length ? { ...looked, numbers: numbers.slice(0, 5).map((n) => n.slice(0, 400)) } : looked;
      const checks = withOpen(sample ? withSample(all, sample.words) : all, reused === null);
      const { error } = await svc.rpc('document_scan_checked', {
         p_id: id,
         p_checks: checks,
         p_holder: read?.says === 'theirs' ? doc.holder_name : null,
         p_read: read
      });
      if (error) console.warn('paper checks: not saved', error.message);
      if (sample && !s.late) await actOnSample(svc as SupabaseClient, s, sample);
      await tellOpen(checks);
   } catch (err) {
      console.warn('paper checks: not done', err instanceof Error ? err.message : String(err));
   }
}

/**
 * Saved copies looked at again: "this is a sample", and the addresses and PAID stamps printed on them. Nobody is messaged,
 * nothing is saved, nobody is turned down (kyc-cross-check {"sample_papers": {"ids": […]}}): to try the rules on papers we
 * already have.
 */
export async function trySamplePapers(svc: SupabaseClient, ids: string[]): Promise<Array<{ id: string; files: number; found: PaperPrint | null; made_up: string[] }>> {
   const { data, error } = await svc.from('document_scans').select('id, paths, created_at').in('id', ids.slice(0, 20));
   if (error) throw new Error(error.message);
   const looked = await Promise.all(
      ((data ?? []) as Array<{ id: string; paths: string[] | null; created_at: string }>).map(async (r) => {
         const { paths, bytes } = await loadPaths(svc, r.paths ?? []);
         const files = asFiles(paths, bytes);
         const texts = await pdfWords(files);
         return { id: r.id, files: files.length, found: await sampleIn(photosForSample(files, texts), texts, () => geminiKeyOf(svc)) };
      })
   );
   const sent = new Map(((data ?? []) as Array<{ id: string; created_at: string }>).map((r) => [r.id, manilaDay(Date.parse(r.created_at) || Date.now())]));
   return looked.map((r) => ({ ...r, made_up: madeUpSigns({ docType: null, extracted: { readable: false }, printed: r.found?.printed, sentDay: sent.get(r.id) as string }) }));
}

// ── papers read before the checks, or before their ID was checked ─────────────────────────────────────────────

const BUCKETS = ['income-docs', 'pre-screenings', 'proof-requests'] as const;
export const loadPaths = async (svc: Pick<SupabaseClient, 'storage'>, paths: readonly string[], most = 4): Promise<{ paths: string[]; bytes: Uint8Array[]; buckets: Array<(typeof BUCKETS)[number]> }> => {
   const out = { paths: [] as string[], bytes: [] as Uint8Array[], buckets: [] as Array<(typeof BUCKETS)[number]> };
   for (const path of paths.slice(0, most)) {
      for (const bucket of BUCKETS) {
         const { data } = await svc.storage.from(bucket).download(path);
         if (!data) continue;
         out.paths.push(path);
         out.bytes.push(new Uint8Array(await data.arrayBuffer()));
         out.buckets.push(bucket);
         break;
      }
   }
   return out;
};

type DocRow = {
   id: string;
   user_id: string;
   doc_type: string | null;
   created_at: string;
   extracted: Extracted | null;
   metrics: Metrics | null;
   flags: Flag[] | null;
   checks: CheckSection[] | null;
   questions: Array<{ id: string }> | null;
   answers: unknown;
   files: Array<{ path?: string }> | null;
   memo: string | null;
   doc_checks?: unknown;
};
const NAME_CODES = new Set(['name_mismatch', 'name_mismatch_after_id', 'name_unsure', 'name_read_again']);

/**
 * A saved proof of income after a second look at its name: the name, the name flags, the check, the colour and the score.
 * A "whose paper is this?" that should never have been asked goes, unless they answered it. Nothing else is touched. Pure.
 */
export const withNameSettled = (row: DocRow, doc: Extracted, idName: string) => {
   // Still another name: what was written stands. Not compared with an ID yet: the look after the ID check writes the flags
   // (recheckIncomeNamesAfterId), from the name that is right now.
   if (doc.name_read?.says === 'other' || (row.flags ?? []).some((f) => f.code === 'name_not_checked')) return { extracted: doc };
   const flags = [...(row.flags ?? []).filter((f) => !NAME_CODES.has(f.code)), ...nameFlags(doc, idName)];
   const identity = buildSections(flags, { ok: true }).find((c) => c.key === 'identity');
   const answered = Array.isArray(row.answers) && row.answers.some((a) => (a as { id?: string } | null)?.id === WHOSE_PAPER_ID);
   const theirs = doc.name_read?.says === 'theirs';
   const score = row.metrics ? scoreOf(doc, row.metrics, flags) : null;
   return {
      extracted: doc,
      flags,
      risk: riskOf(flags),
      ...(score == null ? {} : { score }),
      checks: (row.checks ?? []).map((c) => (c.key === 'identity' && identity ? identity : c)),
      ...(doc.name_read && !answered ? { questions: (row.questions ?? []).filter((q) => q.id !== WHOSE_PAPER_ID) } : {}),
      ...(theirs && row.memo ? { memo: `ℹ️ The name was read again on ${new Date().toISOString().slice(0, 10)}: it says “${doc.holder_name}”, their own name.\n${row.memo}` } : {})
   };
};

export type CheckedPaper = { from: 'income' | 'copy'; id: string; user: string; type: string | null; sent: string; was: string | null; checks: PaperChecks | null };
/**
 * Checks papers already on file. dry = says what they would be and writes nothing (the second reads are still paid for:
 * $0.000225 a photo). Nobody is messaged. The file's own tags are looked at only for copies that are downloaded for a
 * second name read; a proof of income had them read when it was sent.
 */
export async function checkPapersOnFile(
   svc: SupabaseClient,
   o: { userId?: string | null; ids?: string[] | null; before?: string | null; limit?: number; dry?: boolean; days?: number; ms?: number }
): Promise<{ ok: boolean; dry: boolean; next: string | null; papers: CheckedPaper[]; errors: string[] }> {
   const dry = o.dry !== false;
   const stop = Date.now() + (o.ms ?? 100_000);
   const since = new Date(Date.now() - (o.days ?? 90) * 86_400_000).toISOString();
   const limit = Math.min(o.limit ?? 40, 100);
   const key = Deno.env.get('DEEPSEEK_API_KEY');
   const names = new Map<string, Promise<string | null>>();
   const idName = (u: string) => names.get(u) ?? names.set(u, idNameOf(svc, u)).get(u)!;
   const pick = (table: string, columns: string) => {
      let q = svc.from(table).select(columns).gte('created_at', since).not('user_id', 'is', null).order('created_at', { ascending: false }).limit(limit);
      if (o.userId) q = q.eq('user_id', o.userId);
      if (o.ids) q = q.in('id', o.ids);
      if (o.before) q = q.lt('created_at', o.before);
      return q;
   };
   const [docs, scans] = await Promise.all([
      pick('income_documents', 'id, user_id, doc_type, created_at, extracted, metrics, flags, checks, questions, answers, files, memo, doc_checks').eq('status', 'done'),
      pick('document_scans', 'id, user_id, doc_type, created_at, extracted, origin, slot, paths, file_hashes, doc_checks').eq('readable', true)
   ]);
   const errors = [docs.error?.message, scans.error?.message].filter((e): e is string => !!e);
   type ScanRow = { id: string; user_id: string; doc_type: string | null; created_at: string; extracted: Extracted; origin: string; slot: string | null; paths: string[]; file_hashes: string[] | null; doc_checks: unknown };
   const docRows = (docs.data ?? []) as unknown as DocRow[];
   const scanRows = ((scans.data ?? []) as unknown as ScanRow[]).filter((s) => !hasOwnChecks(s.origin, s.slot));
   const full = new Map(((scans.data ?? []) as unknown as ScanRow[]).filter((s) => hasOwnChecks(s.origin, s.slot) && s.slot).map((s) => [s.slot as string, s.extracted]));
   // Each table gives its own newest `limit` rows: below the newer of the two ends, one of them may have a hole.
   const ends = [docs.data, scans.data].flatMap((d) => ((d?.length ?? 0) === limit ? [(d as unknown as Array<{ created_at: string }>)[limit - 1].created_at] : []));
   const end = ends.sort().pop() ?? null;
   const all = [...docRows.map((row) => ({ row, scan: null as ScanRow | null })), ...scanRows.map((scan) => ({ row: null as DocRow | null, scan }))]
      .filter((x) => !end || (x.row ?? x.scan)!.created_at >= end)
      .sort((a, b) => (b.row ?? b.scan)!.created_at.localeCompare((a.row ?? a.scan)!.created_at));
   const papers: CheckedPaper[] = [];
   let next = end;
   for (const { row, scan } of all) {
      const it = (row ?? scan)!;
      if (Date.now() > stop) {
         // Started over from the last one that was done.
         next = papers.length ? papers[papers.length - 1].sent : null;
         break;
      }
      if (!it.extracted || it.extracted.readable === false) continue;
      const own = await idName(it.user_id);
      const paths = row ? (row.files ?? []).flatMap((f) => (f.path ? [f.path] : [])) : scan!.paths;
      let doc = it.extracted;
      let bytes: Uint8Array[] = [];
      if (!doc.name_read && key && own) {
         // Only a name that is not theirs is worth a download.
         const level = nameLevel(doc.holder_name, own);
         if (level === 'close' || level === 'different') {
            const files = await loadPaths(svc, paths);
            bytes = files.bytes;
            doc = withSecondName(doc, await readNameAgain({ holder: doc.holder_name, docType: it.doc_type, idName: own, files: asFiles(files.paths, files.bytes) }, { key }));
         }
      }
      const looked = paperChecks({
         docType: it.doc_type,
         extracted: row && full.has(row.id) ? { ...full.get(row.id), holder_name: doc.holder_name, name_read: doc.name_read } : doc,
         idName: own,
         sentAt: Date.parse(it.created_at),
         madeWith: row ? madeWithOf(row.flags ?? []) : madeWith(bytes),
         reused: row ? reusedIn(row.flags ?? []) : ((await sentByOthers(svc, it.user_id, scan!.file_hashes)) ?? checksOf(it.doc_checks)?.hold.includes('reused') ?? false)
      });
      const checks = keepFound(looked, it.doc_checks);
      papers.push({ from: row ? 'income' : 'copy', id: it.id, user: it.user_id, type: it.doc_type, sent: it.created_at, was: it.extracted.holder_name, checks });
      if (dry) continue;
      const { error } = row
         ? await svc
              .from('income_documents')
              .update({ doc_checks: checks, ...(doc !== it.extracted && own ? withNameSettled(row, doc, own) : {}) })
              .eq('id', row.id)
         : await svc.rpc('document_scan_checked', { p_id: it.id, p_checks: checks, p_holder: doc.name_read?.says === 'theirs' ? doc.holder_name : null, p_read: doc.name_read ?? null });
      if (error) errors.push(`${it.id}: ${error.message}`);
   }
   return { ok: !errors.length, dry, next, papers, errors };
}
