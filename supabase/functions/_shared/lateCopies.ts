// The later look (lateLooks.ts) for the two ways in that have no income_documents row: a saved copy of a paper (document_scans: a proof link,
// a bill, a history page) and the sign-up grade (pre_screenings.grade). What is open is in `not_looked` there (notLooked.ts).
//
// It decides nothing: no yes, no no, no message to the borrower. All answered and nothing found = `not_looked` goes, and what waited goes on by
// itself: the link may close (app_private.link_mark), "all clean" counts again, and a sign-up held only by this is checked again
// (heldAgain.ts). A find stays for a person and is one post to the team.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { garbledLineOf, garbledLook } from './garbledWords.ts';
import { type AutoCheck, flagsOf, heldPlan } from './heldAsk.ts';
import { geminiKeyOf } from './incomeDocPapers.ts';
import { type Extracted, notePicturePdfs, pdfWords, photosForSample, photosForWords, readPdfInfo } from './incomeDocs.ts';
import { GARBLED_UNCHECKED_FLAG, NOT_LOOKED_MARK, type NotLooked, notLookedOf, OTHERS_UNCHECKED_FLAG, SAMPLE_UNCHECKED_FLAG } from './notLooked.ts';
import { asOpened } from './lockedPdfs.ts';
import { paperChecks, type PaperChecks, withMadeUp, withNotLooked, withSample } from './paperChecks.ts';
import { idNameOf, LINK_BUTTONS, loadPaths, madeWith, printOnPaper, sentByOthers, teamPost } from './paperChecksRun.ts';
import { madeUpSigns, manilaDay } from './paperFake.ts';
import { openPhotos, type PaperPrint, type SampleFound, sampleIn, sampleWords } from './samplePaper.ts';

const HOUR = 3_600_000;
export const LATE_DAYS = 3;
/** Hours to wait before each try, from the read or the try before. The sweep comes every 30 minutes. */
export const LATE_WAITS_H = [0.4, 1.9, 5.9, 11.9];
const lastTry = (n: NotLooked) => (n.tries ?? 0) >= LATE_WAITS_H.length;

/** Is it its turn? Pure. */
export const openDue = (n: NotLooked | null | undefined, now: number): boolean => {
   const wait = LATE_WAITS_H[n?.tries ?? 0];
   const at = Date.parse(n?.at ?? '');
   const since = Date.parse(n?.since ?? '');
   return !!n && wait !== undefined && now - at >= wait * HOUR && now - since < LATE_DAYS * 24 * HOUR;
};
const nextTry = (n: NotLooked, now: number): NotLooked => ({ ...n, tries: (n.tries ?? 0) + 1, at: new Date(now).toISOString() });

/** What the look says now. A code that is not in `left` had its answer for every file. */
export type CopyLook = {
   print: PaperPrint | null;
   /** Of the sign-up papers only: the team's line, when words came out wrong. */
   garbled: string | null;
   /** null = not asked, or no answer. */
   others: boolean | null;
   /** What is still open. */
   left: Array<{ code: string; files: string[] }>;
};
const leftOf = (n: NotLooked, l: CopyLook, nameFor?: (p: string) => string): NotLooked | null => {
   const open = notLookedOf(l.left, nameFor);
   return open && { ...open, since: n.since, tries: n.tries, at: n.at };
};
const isLocked = (b: Uint8Array) => String.fromCharCode(...b.subarray(0, 5)) === '%PDF-' && readPdfInfo(b).encrypted;
const result = (n: NotLooked, l: CopyLook, found: string[]) => ({ ok: l.left.length < n.codes.length || !!found.length, found: found.length, left: l.left.map((x) => x.code) });
const noAnswer = (n: NotLooked): CopyLook => ({ print: null, garbled: null, others: null, left: n.codes.map((code) => ({ code, files: code === OTHERS_UNCHECKED_FLAG ? [] : n.files })) });

// ── a saved copy ─────────────────────────────────────────────────────────────────────────────────────────────
type Scan = {
   id: string;
   user_id: string | null;
   origin: string;
   slot: string | null;
   paths: string[];
   doc_type: string | null;
   extracted: Extracted | null;
   file_hashes: string[] | null;
   created_at: string;
   doc_checks: PaperChecks | null;
};
export const SCAN_FIELDS = 'id, user_id, origin, slot, paths, doc_type, extracted, file_hashes, created_at, doc_checks';
/** A copy off a link whose checks were never saved (the call was stopped before): nobody looked at it. Pure. */
export const neverChecked = (r: Pick<Scan, 'origin' | 'doc_checks' | 'paths' | 'created_at'>): NotLooked | null => {
   if (r.doc_checks || r.origin !== 'proof_request') return null;
   const open = notLookedOf([{ code: SAMPLE_UNCHECKED_FLAG, files: r.paths }, { code: OTHERS_UNCHECKED_FLAG, files: [] }]);
   return open && { ...open, since: r.created_at, at: r.created_at };
};

/** The checks after a later look, and what it found in the team's words. A history page is only told, never held: that would take the month out. Pure. */
export const afterScanLook = (base: PaperChecks | null, n: NotLooked, l: CopyLook, r: Pick<Scan, 'origin' | 'doc_type' | 'extracted' | 'created_at'>, account: string | null) => {
   const hold = r.origin !== 'statement';
   const found: string[] = [];
   let checks = base;
   const signs = madeUpSigns({ docType: r.doc_type, extracted: r.extracted, printed: l.print?.printed, sentDay: manilaDay(Date.parse(r.created_at)), account }).filter((s) => !base?.made_up?.includes(s));
   if (signs.length) {
      checks = withMadeUp(checks, [...(base?.made_up ?? []), ...signs], hold);
      found.push(...signs);
   }
   if (l.print?.sample) {
      const with_ = withSample(checks, l.print.sample.words);
      checks = hold ? with_ : { ...with_, hold: with_.hold.filter((h) => h !== 'sample') };
      found.push(sampleWords(l.print.sample));
   }
   if (l.others && !checks?.hold.includes('reused')) {
      const on: PaperChecks = checks ?? { v: 1, hold: [], name: { on: null, id: null, level: null } };
      checks = { ...on, hold: hold ? [...on.hold, 'reused'] : on.hold };
      found.push('Another account sent the same file.');
   }
   checks = withNotLooked(checks, leftOf(n, l));
   return { checks: found.length && checks ? { ...checks, late_find: true as const } : checks, found };
};

export type CopyDeps = { now: () => number; look?: (n: NotLooked, r: Scan | Sign) => Promise<CopyLook> };
const lookAtScan = async (svc: SupabaseClient, n: NotLooked, r: Scan): Promise<CopyLook> => {
   const open = noAnswer(n);
   const [printing, others] = await Promise.all([
      (async () => {
         if (!n.codes.includes(SAMPLE_UNCHECKED_FLAG)) return null;
         const files = await loadPaths(svc, n.files, n.files.length);
         if (files.paths.length < n.files.length) return null;
         // A locked PDF is looked at in the copy that was opened. Still locked = nobody can look.
         files.bytes = await Promise.all(files.bytes.map(async (bytes, i) => (await asOpened(svc, files.buckets[i], files.paths[i], { bytes })).bytes));
         if (files.bytes.some(isLocked)) return null;
         // Null = the rule was switched off since: nothing to look for.
         return (await printOnPaper(svc, { ...files, slot: r.slot })) ?? { print: null, open: [] };
      })(),
      n.codes.includes(OTHERS_UNCHECKED_FLAG) && r.user_id ? sentByOthers(svc, r.user_id, r.file_hashes) : null
   ]);
   return {
      print: printing?.print ?? null,
      garbled: null,
      others,
      left: open.left.flatMap((x) =>
         x.code === OTHERS_UNCHECKED_FLAG ? (others === null && r.user_id ? [x] : []) : !printing ? [x] : printing.open.length ? [{ ...x, files: printing.open }] : []
      )
   };
};

export async function lateScanLook(svc: SupabaseClient, r: Scan, o: { dry?: boolean }, deps: CopyDeps) {
   const n = r.doc_checks?.not_looked ?? neverChecked(r);
   if (!n) return { ok: false, error: 'nothing open' };
   const now = deps.now();
   if (!o.dry && !openDue(n, now)) return { ok: false, error: 'not due' };
   const mine = o.dry ? n : nextTry(n, now);
   // Checks that were never saved are worked out now, all but the second read of the name.
   const account = r.user_id ? await idNameOf(svc, r.user_id) : null;
   const base =
      r.doc_checks ??
      paperChecks({ docType: r.doc_type, extracted: r.extracted, idName: account, sentAt: Date.parse(r.created_at), madeWith: madeWith((await loadPaths(svc, r.paths, r.paths.length)).bytes) });
   const write = (checks: PaperChecks | null) => svc.from('document_scans').update({ doc_checks: checks }).eq('id', r.id);
   if (!o.dry) {
      // Counted before the look, and by one run only: whoever comes second finds another time on it.
      const claim = write(withNotLooked(base, mine));
      const { data: got } = await (r.doc_checks ? claim.eq('doc_checks->not_looked->>at', n.at ?? '') : claim.is('doc_checks', null)).select('id');
      if (!got?.length) return { ok: false, error: 'taken' };
   }
   const look = await (deps.look ? deps.look(mine, r) : lookAtScan(svc, mine, r)).catch(() => noAnswer(mine));
   const after = afterScanLook(base, mine, look, r, account);
   if (o.dry) return result(n, look, after.found);
   const { data: saved } = await write(after.checks).eq('doc_checks->not_looked->>at', mine.at!).select('id');
   if (!saved?.length) return { ok: false, error: 'changed meanwhile' };
   const link = r.origin === 'proof_request';
   const what = link ? 'proof link' : r.origin === 'statement' ? 'money history' : r.origin === 'income_doc' ? 'bill' : 'sign-up papers';
   if (r.user_id && after.found.length)
      await teamPost(svc, r.user_id, (who) => `📎 ${who}, ${what}: our check of a paper got no answer before. It has now:\n${after.found.join('\n')}\nNothing was decided and they were told nothing.${link ? ' The link waits for you.' : ''}`, link ? LINK_BUTTONS : undefined);
   else if (r.user_id && link && look.left.length && lastTry(mine)) await teamPost(svc, r.user_id, (who) => stillOpen(who, what, after.checks!.not_looked!), LINK_BUTTONS);
   return result(n, look, after.found);
}
/** After the last try: we stop, so a person has to look. The line's own last words would not be true any more. */
const stillOpen = (who: string, what: string, n: NotLooked) => `📎 ${who}, ${what}: our check gave no answer ${LATE_WAITS_H.length} times, we stop trying. Please look yourself.\n${n.line.replace(/ We look again by ourselves\.$/, '')}`;

// ── the sign-up grade ────────────────────────────────────────────────────────────────────────────────────────
type Grade = {
   flags?: string[];
   not_looked?: NotLooked;
   garbled_print?: string;
   sample_paper?: { fake: boolean; line: string; words: string[] };
   made_up_paper?: string;
};
type Sign = {
   id: string;
   user_id: string | null;
   name: string | null;
   status: string;
   team_decision: string | null;
   graded_at: string | null;
   followup_sent_at: string | null;
   files_removed_at: string | null;
   income_files: Array<{ path: string; name?: string | null; mime?: string | null }> | null;
   grade: Grade | null;
   auto_check: AutoCheck;
};
export const SIGN_FIELDS = 'id, user_id, name, status, team_decision, graded_at, followup_sent_at, files_removed_at, income_files, grade, auto_check';
export const signDue = (r: Pick<Sign, 'status' | 'team_decision' | 'files_removed_at' | 'grade'>, now: number): boolean =>
   r.status === 'graded' && r.team_decision !== 'not_fit' && !r.files_removed_at && openDue(r.grade?.not_looked, now);

const sampleLineOf = (f: SampleFound) => `🧾 ${sampleWords(f)}`;
/**
 * The grade and the automatic check after a later look. A sample found now is for a person (`fake` false): the automatic no belongs to the
 * read that grades them. Held only by this and nobody decided: the check keeps its line, because that is how heldDue finds them and
 * runs it again. Everybody else's check gets the new lines in its place. Pure.
 */
export const afterGradeLook = (r: Pick<Sign, 'grade' | 'auto_check' | 'team_decision' | 'followup_sent_at' | 'income_files'>, n: NotLooked, l: CopyLook, today: string) => {
   const { not_looked: _was, ...grade } = r.grade ?? {};
   const nameFor = (p: string) => r.income_files?.find((f) => f.path === p)?.name ?? p.split('/').pop() ?? p;
   const left = leftOf(n, l, nameFor);
   const signs = madeUpSigns({ docType: null, extracted: { readable: false }, printed: l.print?.printed, sentDay: today });
   const madeUp = signs.length && !grade.made_up_paper ? `🔴 On a paper: ${signs.join(' ')}` : null;
   const sample = l.print?.sample && !grade.sample_paper ? l.print.sample : null;
   const garbled = l.garbled && !grade.garbled_print ? l.garbled : null;
   const found = [sample ? sampleLineOf(sample) : null, madeUp, garbled].filter((f): f is string => !!f);
   const swap = (flags: readonly string[]) => [...found, ...(left ? [left.line] : []), ...flags.filter((f) => !f.startsWith(NOT_LOOKED_MARK))];
   const held = flagsOf(r.auto_check);
   const runsAgain = r.auto_check?.stage === 'grade' && !r.team_decision && !r.followup_sent_at && heldPlan(held) === 'again';
   return {
      found,
      grade: {
         ...grade,
         flags: swap(grade.flags ?? []),
         ...(sample ? { sample_paper: { fake: false, line: sampleLineOf(sample), words: sample.words } } : {}),
         ...(madeUp ? { made_up_paper: madeUp } : {}),
         ...(garbled ? { garbled_print: garbled } : {}),
         ...(left ? { not_looked: left } : {})
      } as Grade,
      auto_check: r.auto_check && !runsAgain && held.some((f) => f.startsWith(NOT_LOOKED_MARK)) ? { ...r.auto_check, flags: swap(held) } : r.auto_check
   };
};

const lookAtSign = async (svc: SupabaseClient, n: NotLooked, r: Sign): Promise<CopyLook> => {
   const open = noAnswer(n);
   const files = [];
   for (const path of n.files) {
      const { data } = await svc.storage.from('pre-screenings').download(path);
      if (!data) return open;
      const f = r.income_files?.find((x) => x.path === path);
      files.push(await asOpened(svc, 'pre-screenings', path, { name: f?.name || path, mime: f?.mime || data.type, bytes: new Uint8Array(await data.arrayBuffer()) }));
   }
   if (files.some((f) => isLocked(f.bytes))) return open;
   await notePicturePdfs(files);
   const key = () => geminiKeyOf(svc);
   const words = files.flatMap((f, i) => photosForWords([f]).map(() => n.files[i]));
   const [sample, garbled] = await Promise.all([
      (async () => {
         if (!n.codes.includes(SAMPLE_UNCHECKED_FLAG)) return null;
         const texts = await pdfWords(files);
         const photos = photosForSample(files, texts);
         const print = await sampleIn(photos, texts, key);
         return { print, open: [...new Set(openPhotos(print, photos).map((p) => n.files[p.file ?? 0]))] };
      })(),
      n.codes.includes(GARBLED_UNCHECKED_FLAG) ? garbledLook(photosForWords(files), key) : null
   ]);
   const red = garbled?.flag?.severity === 'red' ? garbled.flag : null;
   return {
      print: sample?.print ?? null,
      garbled: red && garbledLineOf(red.detail),
      others: null,
      left: [
         { code: SAMPLE_UNCHECKED_FLAG, files: sample?.open ?? [] },
         { code: GARBLED_UNCHECKED_FLAG, files: red ? [] : [...new Set((garbled?.open ?? []).map((i) => words[i]))] }
      ].filter((x) => x.files.length)
   };
};
export async function lateSignLook(svc: SupabaseClient, r: Sign, o: { dry?: boolean }, deps: CopyDeps) {
   const n = r.grade?.not_looked;
   if (!n) return { ok: false, error: 'nothing open' };
   const now = deps.now();
   if (!o.dry && !signDue(r, now)) return { ok: false, error: 'not due' };
   const mine = o.dry ? n : nextTry(n, now);
   const write = (patch: Record<string, unknown>, at: string) =>
      svc.from('pre_screenings').update(patch).eq('id', r.id).eq('graded_at', r.graded_at ?? '').eq('grade->not_looked->>at', at).select('id');
   if (!o.dry) {
      const { data: got } = await write({ grade: { ...r.grade, not_looked: mine } }, n.at ?? '');
      if (!got?.length) return { ok: false, error: 'taken' };
   }
   const look = await (deps.look ? deps.look(mine, r) : lookAtSign(svc, mine, r)).catch(() => noAnswer(mine));
   const today = manilaDay(now);
   if (o.dry) return result(n, look, afterGradeLook(r, n, look, today).found);
   // The look takes a minute and more: what was written on the grade meanwhile stays.
   const { data: fresh } = await svc.from('pre_screenings').select(SIGN_FIELDS).eq('id', r.id).maybeSingle();
   const is = fresh as Sign | null;
   if (is?.grade?.not_looked?.at !== mine.at) return { ok: false, error: 'changed meanwhile' };
   const after = afterGradeLook(is!, mine, look, today);
   const { data: saved } = await write({ grade: after.grade, auto_check: after.auto_check }, mine.at!);
   if (!saved?.length) return { ok: false, error: 'changed meanwhile' };
   const buttons = [[{ text: '👀 Open', url: `https://moodeng.app/admin/pre-screening?screen=${r.id}` }]];
   const post = async (text: (who: string) => string) => {
      if (r.user_id) await teamPost(svc, r.user_id, text, buttons);
   };
   if (after.found.length) await post((who) => `📎 ${who}, sign-up papers: our check got no answer before. It has now:\n${after.found.join('\n')}\nNothing was decided and they were told nothing.`);
   else if (after.grade.not_looked && lastTry(mine)) await post((who) => stillOpen(who, 'sign-up papers', after.grade.not_looked!));
   return result(n, look, after.found);
}

/** The ones whose turn it is, for the sweep. */
export async function copiesDue(svc: SupabaseClient, now: number): Promise<Array<{ id: string; tries: number }>> {
   const from = new Date(now - LATE_DAYS * 24 * HOUR).toISOString();
   const [open, never, signs] = await Promise.all([
      svc.from('document_scans').select('id, origin, paths, created_at, doc_checks').gte('doc_checks->not_looked->>since', from).limit(50),
      svc.from('document_scans').select('id, origin, paths, created_at, doc_checks').eq('origin', 'proof_request').eq('readable', true).is('doc_checks', null).gte('created_at', from).limit(50),
      svc.from('pre_screenings').select('id, status, team_decision, files_removed_at, grade').gte('graded_at', from).not('grade->not_looked', 'is', null).limit(50)
   ]);
   const scans = [...(open.data ?? []), ...(never.data ?? [])] as unknown as Scan[];
   return [
      ...scans.flatMap((r) => {
         const n = r.doc_checks?.not_looked ?? neverChecked(r);
         return openDue(n, now) ? [{ id: r.id, tries: n!.tries ?? 0 }] : [];
      }),
      ...((signs.data ?? []) as unknown as Sign[]).flatMap((r) => (signDue(r, now) ? [{ id: r.id, tries: r.grade!.not_looked!.tries ?? 0 }] : []))
   ];
}
