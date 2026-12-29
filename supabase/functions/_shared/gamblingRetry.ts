// Photos the gambling check could not read, read again by itself (George 2026-12-17: "Yes, build it"). Google was out of
// credit for a week and then busy: the score came through, the line-by-line gambling read of the photos did not, and
// nothing ever tried again. The team read "couldn’t read every screenshot: look at the history yourself" and that was it.
//
// The 30-min prescreen-sweep finds who has such photos and starts one kyc-cross-check call per person:
// {"prescreen_gambling_retry": "<id>"} ("dry": true = read and say it; nothing is claimed, saved or posted).
// Three places on the grade can have unread photos: the history sent with the pre-screening (grade.gambling), photos left
// out of it (left_out_photos) and papers sent after applying (late_papers).
//
// What it may never do (George: "you and Emma still decide"):
//   - turn anyone down, approve anyone or message them. The automatic turn-down for a listed name runs only right after
//     a full grade posts its card (preScreeningAsk.gamblingNotFit), never from here: a find is a 🎰 line and one post.
//   - touch the score, the answers, the medical read or graded_at.
//   - run while questions are out on Messenger: the replies can end in an automatic ✅, so what stops it stays.
//
// When our AI (Gemini) can't read them, the backup reader does (gamblingBackup.ts), in a call of its own:
// {"prescreen_gambling_retry": "<id>", "backup_reader": true}. It runs right after a try that did not work, and while Google is
// down it is all that runs, also for people whose whole grade waits for Gemini. It ends nothing: Gemini still gets its
// tries after it. Off: telegram_bot_settings.gambling_backup_reader = off.
//
// Our AI being down uses up no try. A photo that will not read is tried 6 times over about a day and a half, with longer
// and longer waits, so a half-working Google does not use them up in one afternoon. Then the team is told once.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { backupCovers, backupParts, backupText, type GamblingBackup, HISTORY, mergeBackup, openHistory, openMark, openParts } from './gamblingBackup.ts';
import { BACKUP_READ_MS, type BackupJob, backupReaderOn, type BackupRun, photosIn, runBackup } from './gamblingBackupRead.ts';
import { type LatePapers, latePapersOf, type LateRow, LATE_MAX_TRIES, lateTries, type PaperFile, unscoredPapers } from './latePapers.ts';
import type { LeftOut } from './leftOutPhotos.ts';
import { checkLatePapers, checkLeftOutPhotos, mimeOf } from './leftOutRead.ts';
import { isLockedPdf } from './lockedPdfAsk.ts';
import { asOpened } from './lockedPdfs.ts';
import { loadPasswordAccount, unlockLockedPdfs } from './pdfUnlock.ts';
import { CAN_BE_MORE, gamblingLines, loadGamblingMerchants, scanForGambling, type StatementGambling } from './statementGambling.ts';
import { sendTelegramMessage } from './telegram.ts';
import { type BackupRow, callSelf, closedUsers, mainAiUp, wantsMainGrade } from './videoRetry.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const BUCKET = 'pre-screenings';
/** Older than this nobody is waiting for it any more. From the grade: people can be graded again days after they sent it. */
export const GAMBLING_RETRY_DAYS = 7;
/** How long to wait before the next try, by tries used. The first comes with the next sweep. */
const WAITS = [0, 1, 2, 4, 8, 16].map((h) => h * HOUR);
export const GAMBLING_MAX_TRIES = WAITS.length;
/** Longer than a read can take, so it never runs twice at once (also after a try that did not count). */
const GAP_MS = 20 * MIN;
/** The sweep does not start on the minute: a wait of 1 hour must not become 1.5. */
const SLACK_MS = 5 * MIN;
const PER_RUN = 3;
/** One read of the history; a second one (60% of it) follows at once when it fails. Both fit in one call. */
const READ_MS = 70_000;
/** The backup reader has a call of its own (stopped at 150 s): all its photos, one at a time. */
const BACKUP_MS = 115_000;

/** The parts of a grade this works with; everything else on it is left as it is. */
export type GamblingBits = {
   gambling?: StatementGambling | null;
   left_out_photos?: LeftOut | null;
   late_papers?: LatePapers | null;
   /** What the backup reader saw on the photos above that Gemini could not read. */
   gambling_backup?: GamblingBackup | null;
   flags?: string[];
   income?: { read?: { doc_type?: unknown } | null } | null;
};

export type Unread = { history: boolean; leftOut: boolean; late: boolean };
/**
 * Where photos are still unread because the read failed. Not what can never be read: a file that is too big, a locked
 * PDF, a scan with too many pages. Not where gambling was found anyway: the team has its answer. What the backup reader
 * read is still unread here: Gemini sees more (sites not on our list), so it keeps its tries. Pure.
 */
export const unreadPhotos = (g: GamblingBits | null | undefined): Unread => ({
   history: openHistory(g),
   leftOut: Boolean(g?.left_out_photos && (g.left_out_photos.files.some(openMark) || g.left_out_photos.no_list)),
   late: Boolean(g?.late_papers?.files.some(openMark))
});
const any = (u: Unread) => u.history || u.leftOut || u.late;

export type GamblingRetryRow = Omit<LateRow, 'grade'> &
   Omit<BackupRow, 'graded_by'> & { grade: (GamblingBits & { graded_by?: string | null }) | null; gambling_tries: number | null; gambling_tried_at: string | null };

/** Tries used on what is unread now: a newer grade or a late paper read since starts again at 0. Pure. */
export const gamblingTries = (r: Pick<GamblingRetryRow, 'graded_at' | 'late_tried_at' | 'gambling_tries' | 'gambling_tried_at'>): number => {
   const newest = Math.max(Date.parse(r.graded_at ?? '') || 0, Date.parse(r.late_tried_at ?? '') || 0);
   return r.gambling_tried_at && Date.parse(r.gambling_tried_at) > newest ? (r.gambling_tries ?? 0) : 0;
};

/** Nobody reads or writes on one like this: decided, no card, files gone, too new or too old, or questions are out. Pure. */
const notNow = (r: GamblingRetryRow, o: { asking: boolean; now: number }): boolean => {
   if (r.status !== 'graded' || r.team_decision || !r.team_card || r.files_removed_at || !r.graded_at || o.asking) return true;
   const age = o.now - Date.parse(r.graded_at);
   return age < 10 * MIN || age > GAMBLING_RETRY_DAYS * DAY || Boolean(r.late_tried_at && o.now - Date.parse(r.late_tried_at) < GAP_MS);
};

/**
 * Is there something for the backup reader? Also for somebody whose whole grade waits for Gemini: that wait can be days,
 * and what the backup reader saw stays on the grade after it. `sweep` = not while another run may still be going. Pure.
 */
export const backupDue = (r: GamblingRetryRow, o: { asking: boolean; now: number; sweep?: boolean }): boolean =>
   !notNow(r, o) && backupParts(r.grade).length > 0 && !(o.sweep && r.gambling_tried_at && o.now - Date.parse(r.gambling_tried_at) < GAP_MS);

/**
 * Is it this person's turn? `asking` = questions are out on Messenger. Not while something else is about to read it all
 * or write the same grade: the main AI grading again (videoRetry.ts), or papers sent after applying (latePapersRead.ts). Pure.
 */
export const gamblingRetryDue = (r: GamblingRetryRow, o: { asking: boolean; now: number }): boolean => {
   if (notNow(r, o) || !any(unreadPhotos(r.grade))) return false;
   // Its waits left out on purpose: it will have its turn, so this one keeps off.
   if (wantsMainGrade({ ...r, graded_by: r.grade?.graded_by ?? null, graded_at: null, ai_retried_at: null }, o.now)) return false;
   if (unscoredPapers(r.income_files, r.grade).length && lateTries(r) < LATE_MAX_TRIES) return false;
   const tries = gamblingTries(r);
   if (tries >= GAMBLING_MAX_TRIES) return false;
   return !r.gambling_tried_at || o.now - Date.parse(r.gambling_tried_at) >= Math.max(GAP_MS, tries ? WAITS[tries] - SLACK_MS : 0);
};

/** What the grade can call a paper that is, or may be, a list of payments. */
const MAYBE_HISTORY = new Set(['gcash_history', 'maya_history', 'bank_statement', 'other', 'unknown', '']);
/**
 * The new read of the history over the one that failed, or null when it is no better: then the old one stays. What was
 * read from the PDFs is kept too: one that opened with a password they typed cannot be opened again. Pure.
 */
export const betterHistory = (before: StatementGambling, now: StatementGambling | null, income?: { doc_type?: unknown } | null): StatementGambling | null => {
   if (!now) return null;
   const checked = {
      ...now.checked,
      pdfs: Math.max(before.checked.pdfs, now.checked.pdfs),
      lines: Math.max(before.checked.lines, now.checked.lines),
      skipped: Math.min(before.checked.skipped, now.checked.skipped)
   };
   if (now.count) return { ...now, checked };
   if (now.error) return null;
   // Not one line copied. Right for a payslip; on a history, or when the grade could not say what the paper is, this read
   // saw nothing and that is not a check.
   if (!checked.lines && MAYBE_HISTORY.has(String(income?.doc_type ?? '').toLowerCase())) return null;
   return { ...now, checked };
};

/** The gambling lines of a grade, in the order the grade puts them (preScreening.ts). Pure. */
const linesOf = (g: GamblingBits) => {
   const l = gamblingLines(g);
   return [l.history, l.backup, l.late, l.leftOut];
};
/** The flags with the gambling lines of `now` in place of those of `before`. Pure. */
export const withGamblingFlags = (before: GamblingBits, now: GamblingBits): string[] => {
   const is = linesOf(now).filter((f): f is string => Boolean(f));
   // Also its lines as they were before the backup reader: an old "couldn’t read" is never left standing next to the new one.
   // The same for one from before it said that it can be more.
   const were = [...linesOf(before), ...linesOf({ ...before, gambling_backup: null })];
   const old = new Set([...were, ...were.map((l) => l?.replace(CAN_BE_MORE, '')), ...is]);
   return [...is, ...(before.flags ?? []).filter((f) => !old.has(f))].slice(0, 12);
};

/** Gambling that was not on the grade before. Pure. */
export const newFind = (before: GamblingBits, now: GamblingBits): boolean => {
   const found = (g: GamblingBits) => [
      ...(g.gambling?.count ? g.gambling.names.map((n) => `h:${n.name}`) : []),
      ...[...(g.left_out_photos?.files ?? []), ...(g.late_papers?.files ?? [])].flatMap((f) => [...(f.names ?? []), ...(f.ai ?? [])].map((n) => `${f.path}:${n}`))
   ];
   const had = new Set(found(before));
   return found(now).some((x) => !had.has(x));
};

/** The one post under their card. `out` = no try is left. Pure. */
export const gamblingRetryText = (name: string, before: GamblingBits, now: GamblingBits, out: boolean): string | null => {
   const find = newFind(before, now);
   const left = any(unreadPhotos(now));
   if (!find && left && !out) return null;
   // The backup reader has read them and the team was told so: "still can’t read" would be news about nothing.
   if (!find && left && backupCovers(now)) return null;
   const flags = linesOf(now).filter((f): f is string => Boolean(f));
   const ai = now.gambling?.count ? (now.gambling.ai_names ?? []).slice(0, 3) : [];
   // Only the history was open and it is not one (a payslip, an ID): "no gambling found" would say more than we know.
   const was = unreadPhotos(before);
   const noList = was.history && !was.leftOut && !was.late && !now.gambling?.count && !now.gambling?.checked.lines;
   return [
      find
         ? `🎰 ${name}: our AI could not read all their photos for gambling before. It has now, and found some.`
         : left
           ? `🎰 ${name}: our AI tried ${GAMBLING_MAX_TRIES} more times and still can’t read all their photos for gambling. Open them in Admin before you decide.`
           : `🔎 ${name}: our AI could not check all their photos for gambling before. It has now: ${noList ? 'there is no money history on them, so there was nothing to check.' : 'no gambling found.'}`,
      ...flags.map((f) => (find || left ? f : `Still open: ${f}`)),
      ...(ai.length ? [`Not on our list, only our AI calls it betting: ${ai.join(', ')}. Open the photo.`] : []),
      'The score did not change and nothing was decided. Your call: ✅ or ❌ on the card.'
   ].join('\n');
};

// ── the database and the outside world ──────────────────────────────────────────────────────────────
type FullRow = GamblingRetryRow & { token: string | null; score: number | null; asks: Record<string, unknown> | null };
const FIELDS =
   'id, token, name, user_id, status, created_at, sent_at, graded_at, grade, grade_error, score, asks, team_decision, team_card, followup_sent_at, files_removed_at, income_files, ai_retries, ai_retried_at, late_tries, late_tried_at, gambling_tries, gambling_tried_at';

const askingNow = async (r: FullRow, now: number) => {
   const { loopActive } = await import('./preScreeningAsk.ts');
   return loopActive(r, now);
};

/**
 * Who has unread photos → one call each, fewest tries first. Names, for the sweep's answer ("(backup reader)" = read by
 * that one). Gemini first, always: the backup reader gets somebody only when Google is down, or when Gemini has just
 * tried their photos and could not (then the call that tried starts it; here only if that one got lost). Never throws.
 */
export async function startGamblingRetry(svc: SupabaseClient, opts: { dry?: boolean; now?: number } = {}): Promise<string[]> {
   const now = opts.now ?? Date.now();
   try {
      const { data, error } = await svc
         .from('pre_screenings')
         .select(FIELDS)
         .eq('status', 'graded')
         .is('team_decision', null)
         .is('files_removed_at', null)
         .gte('graded_at', new Date(now - GAMBLING_RETRY_DAYS * DAY).toISOString())
         .order('graded_at', { ascending: true })
         .limit(200);
      if (error) throw new Error(error.message);
      const waiting: Array<{ r: FullRow; main: boolean; backup: boolean }> = [];
      for (const r of (data ?? []) as unknown as FullRow[]) {
         const o = { asking: await askingNow(r, now), now };
         const [main, backup] = [gamblingRetryDue(r, o), backupDue(r, { ...o, sweep: true })];
         if (main || backup) waiting.push({ r, main, backup });
      }
      if (!waiting.length) return [];
      const [shut, backupOn] = await Promise.all([
         closedUsers(
            svc,
            waiting.flatMap((w) => w.r.user_id ?? [])
         ),
         backupReaderOn(svc)
      ]);
      const open = waiting.filter((w) => !w.r.user_id || !shut.has(w.r.user_id)).filter((w) => w.main || backupOn);
      if (!open.length) return [];
      const up = await mainAiUp(svc);
      const go = open
         .map((w) => ({ ...w, use: up && w.main ? ('main' as const) : backupOn && w.backup && (!up || gamblingTries(w.r) > 0) ? ('backup' as const) : null }))
         .filter((w) => w.use)
         .sort((a, b) => gamblingTries(a.r) - gamblingTries(b.r))
         .slice(0, PER_RUN);
      if (!opts.dry) for (const w of go) callSelf({ prescreen_gambling_retry: w.r.id, ...(w.use === 'backup' ? { backup_reader: true } : {}) });
      const still = up ? 0 : open.filter((w) => w.main && !go.some((g) => g.r.id === w.r.id)).length;
      return [...go.map((w) => `${w.r.name ?? 'Someone'}${w.use === 'backup' ? ' (backup reader)' : ''}`), ...(still ? [`waiting for our AI: ${still}`] : [])];
   } catch (err) {
      console.error('gambling retry: sweep failed', err instanceof Error ? err.message : err);
      return [];
   }
}

/** The files of the history check, as the grade picks them (preScreening.ts): no bills, no papers sent after applying. */
const historyFiles = (files: unknown): PaperFile[] =>
   (Array.isArray(files) ? (files as Array<PaperFile | null>) : []).filter((f): f is PaperFile => Boolean(f?.path) && !f!.added_at && (!f!.kind || f!.kind === 'history' || f!.kind === 'gcash'));

/** Google itself said no (busy, out of credit, broken), so it is not the photo. A read that ran out of time may be either. Pure. */
export const googleSaidNo = (why: string | null): boolean => /\bgemini (402|429|5\d\d)\b/.test(why ?? '');

/** The team's list, and their own names (a surname like Casiño is not a casino). */
async function matchBy(svc: SupabaseClient, row: FullRow): Promise<{ merchants: readonly string[]; ownNames: string[] }> {
   const { otherNamesFrom } = await import('./preScreening.ts');
   const { data: u } = row.user_id ? await svc.from('users').select('display_name, facebook_name').eq('id', row.user_id).maybeSingle() : { data: null };
   const me = u as { display_name?: string | null; facebook_name?: string | null } | null;
   const name = row.name ?? '';
   return { merchants: await loadGamblingMerchants(svc), ownNames: [name, ...otherNamesFrom(name, [me?.display_name, me?.facebook_name])].filter((n) => n.trim()) };
}
/** The history's files (one opened before: its copy), with the passwords that open the locked ones by the published rules. */
async function loadHistory(svc: SupabaseClient, row: FullRow) {
   const files = await Promise.all(
      historyFiles(row.income_files).map(async (f) => {
         const got = await svc.storage.from(BUCKET).download(f.path);
         if (got.error || !got.data) throw new Error('download failed');
         return await asOpened(svc, BUCKET, f.path, { name: f.name || f.path.split('/').pop() || 'file', mime: f.mime || got.data.type, bytes: new Uint8Array(await got.data.arrayBuffer()) });
      })
   );
   const unlocked = files.some(isLockedPdf) ? await unlockLockedPdfs(files, isLockedPdf, await loadPasswordAccount(svc, row.user_id), 'unknown') : null;
   return { files, passwords: unlocked?.passwords ?? null };
}

/** Reads what is unread. Never throws: a part that does not work stays as it was. `why` = what stopped the history read. */
async function readAgain(svc: SupabaseClient, row: FullRow, grade: GamblingBits): Promise<{ read: GamblingBits; why: string | null }> {
   let why: string | null = null;
   const open = unreadPhotos(grade);
   const { data: key } = await svc.rpc('gemini_api_key');
   const geminiKey = typeof key === 'string' && key.trim() ? key.trim() : null;
   const base = { geminiKey, ...(await matchBy(svc, row)) };

   const history = async (): Promise<StatementGambling | null> => {
      const got = await scanForGambling({ ...(await loadHistory(svc, row)), ...base, timeoutMs: READ_MS, feature: 'retry_gambling' });
      const better = betterHistory(grade.gambling!, got, grade.income?.read);
      if (!better) why = got?.error ?? 'not one line read';
      return better;
   };
   const quiet = (what: string) => (err: unknown) => {
      const said = err instanceof Error ? err.message : String(err);
      if (what === 'history') why = said;
      console.warn('gambling retry: not read', what, row.id, said);
      return null;
   };
   const [h, left, late] = await Promise.all([
      open.history ? history().catch(quiet('history')) : null,
      open.leftOut
         ? checkLeftOutPhotos(svc, {
              id: row.id,
              token: row.token,
              sent: (Array.isArray(row.income_files) ? (row.income_files as Array<PaperFile | null>) : []).flatMap((f) => f?.path ?? []),
              ...base,
              before: grade.left_out_photos
           })
         : undefined,
      open.late
         ? checkLatePapers(svc, { files: latePapersOf(row.income_files), userId: row.user_id, ...base, before: grade.late_papers!.files }).catch(quiet('late papers'))
         : null
   ]);
   return {
      read: {
         ...(h ? { gambling: h } : {}),
         // Null = their folder opened this time and nothing was left out. It never throws: a failed read gives the old marks.
         ...(left !== undefined ? { left_out_photos: left } : {}),
         ...(late ? { late_papers: { ...grade.late_papers!, files: late } } : {})
      },
      why
   };
}

export type GamblingRetryResult = { ok: boolean; error?: string; saved?: boolean; left?: boolean; why?: string | null; text?: string | null; now?: GamblingBits; backup?: Omit<BackupRun, 'parts' | 'errors'> };

const loadRow = async (svc: SupabaseClient, id: string) => (await svc.from('pre_screenings').select(FIELDS).eq('id', id).maybeSingle()).data as unknown as FullRow | null;
/** One run per person at a time: true when nobody else has taken this one since it was read. */
async function claimRow(svc: SupabaseClient, row: FullRow, tries: number, stamp: string): Promise<boolean> {
   const claim = svc.from('pre_screenings').update({ gambling_tries: tries, gambling_tried_at: stamp }).eq('id', row.id).is('team_decision', null);
   const { data } = await (row.gambling_tried_at ? claim.eq('gambling_tried_at', row.gambling_tried_at) : claim.is('gambling_tried_at', null)).select('id').maybeSingle();
   return Boolean(data);
}
/** Read again just before saving: only the gambling parts change, and only on the grade they belong to. Null = decided or graded meanwhile. */
async function saveBits(svc: SupabaseClient, row: FullRow, change: (grade: GamblingBits) => GamblingBits): Promise<{ before: GamblingBits; after: GamblingBits } | null> {
   const fresh = await loadRow(svc, row.id);
   if (!fresh?.grade || fresh.team_decision || fresh.graded_at !== row.graded_at || fresh.late_tried_at !== row.late_tried_at) return null;
   const bits = change(fresh.grade);
   const after: GamblingBits = { ...fresh.grade, ...bits };
   if (!Object.keys(bits).length) return { before: fresh.grade, after };
   const { data: saved } = await svc
      .from('pre_screenings')
      .update({ grade: { ...after, flags: withGamblingFlags(fresh.grade, after) } })
      .eq('id', row.id)
      .eq('status', 'graded')
      .eq('graded_at', row.graded_at ?? '')
      .is('team_decision', null)
      .select('id')
      .maybeSingle();
   return saved ? { before: fresh.grade, after } : null;
}
async function postUnderCard(row: FullRow, text: string | null) {
   if (text && row.team_card)
      await sendTelegramMessage(row.team_card.chat, text, { replyToMessageId: row.team_card.msg }).catch((err) =>
         console.error('gambling retry: post failed', row.id, err instanceof Error ? err.message : err)
      );
}

/** {"prescreen_gambling_retry": "<id>"}: one person's unread photos. `dry` = any graded row, changes nothing anywhere. */
export async function retryGamblingPhotos(svc: SupabaseClient, id: string, opts: { dry?: boolean; now?: number } = {}): Promise<GamblingRetryResult> {
   const now = opts.now ?? Date.now();
   const row = await loadRow(svc, id);
   if (!row) return { ok: false, error: 'not found' };
   if (!row.grade || !any(unreadPhotos(row.grade)) || !(opts.dry ? row.status === 'graded' && !row.files_removed_at : gamblingRetryDue(row, { asking: await askingNow(row, now), now }))) return { ok: false, error: 'nothing to do' };
   const stamp = new Date(now).toISOString();
   const used = gamblingTries(row);
   if (!opts.dry) {
      if (row.user_id && (await closedUsers(svc, [row.user_id])).size) return { ok: false, error: 'account closed' };
      // Counted before the read: a run that gets killed still uses up a try, and two runs never do the same one.
      if (!(await claimRow(svc, row, used + 1, stamp))) return { ok: false, error: 'taken' };
   }
   const { read, why } = await readAgain(svc, row, row.grade);
   const left = any(unreadPhotos({ ...row.grade, ...read }));
   // Some are still unread: is that the photo, or our AI? Ours = the try is given back (it waits for the next sweep).
   const down = left && (googleSaidNo(why) || !(await mainAiUp(svc)));
   const out = used + 1 >= GAMBLING_MAX_TRIES && !down;
   const name = row.name ?? 'Someone';
   if (opts.dry) {
      const after = { ...row.grade, ...read };
      return { ok: !left, left, why, text: gamblingRetryText(name, row.grade, after, out), now: { ...read, flags: withGamblingFlags(row.grade, after) } };
   }
   if (down)
      await svc.from('pre_screenings').update({ gambling_tries: used }).eq('id', id).eq('gambling_tried_at', stamp);

   const saved = await saveBits(svc, row, () => read);
   if (!saved) return { ok: false, error: 'decided or graded meanwhile' };
   const text = gamblingRetryText(name, saved.before, saved.after, out);
   await postUnderCard(row, text);
   // Gemini could not: the backup reader's turn, in a call of its own (this one has used most of its time).
   const backup = backupParts(saved.after).length > 0 && (await backupReaderOn(svc));
   if (backup) callSelf({ prescreen_gambling_retry: id, backup_reader: true });
   console.log(JSON.stringify({ evt: 'gambling_retry', id, tries: down ? used : used + 1, left, why, down, posted: Boolean(text), backup }));
   return { ok: !left, saved: Object.keys(read).length > 0, left, why, text };
}

/**
 * {"prescreen_gambling_retry": "<id>", "backup_reader": true}: the photos Gemini could not read, by the backup reader, one at a
 * time. What it sees goes on grade.gambling_backup and nowhere else (gamblingBackup.ts says why). Gemini's tries are not
 * touched. `dry` = any graded row with unread photos, also ones it has read before; changes nothing anywhere.
 */
export async function backupGamblingPhotos(svc: SupabaseClient, id: string, opts: { dry?: boolean; now?: number } = {}): Promise<GamblingRetryResult> {
   const deadline = Date.now() + BACKUP_MS;
   const now = opts.now ?? Date.now();
   const row = await loadRow(svc, id);
   if (!row) return { ok: false, error: 'not found' };
   const key = Deno.env.get('DEEPSEEK_API_KEY');
   if (!key || !(await backupReaderOn(svc))) return { ok: false, error: 'the backup reader is off' };
   const parts = opts.dry ? openParts(row.grade) : backupParts(row.grade);
   if (!row.grade || !parts.length || !(opts.dry ? row.status === 'graded' && !row.files_removed_at : backupDue(row, { asking: await askingNow(row, now), now }))) return { ok: false, error: 'nothing to do' };
   const stamp = new Date(now).toISOString();
   if (!opts.dry) {
      if (row.user_id && (await closedUsers(svc, [row.user_id])).size) return { ok: false, error: 'account closed' };
      if (!(await claimRow(svc, row, gamblingTries(row), stamp))) return { ok: false, error: 'taken' };
   }
   const unread = new Set(row.grade.gambling?.unread ?? []);
   const late = new Map(latePapersOf(row.income_files).map((f) => [f.path, f]));
   const jobs = parts.map(
      (part): BackupJob => ({
         part,
         load: async () => {
            if (part === HISTORY) {
               const h = await loadHistory(svc, row);
               const { photos } = await photosIn(h.files, h.passwords);
               // Only the ones Gemini could not read, when the grade says which (older grades don't). A scan with too many
               // pages has its own line on the card.
               const these = photos.filter((f) => unread.has(f.name));
               return { photos: these.length ? these : photos, more: false };
            }
            const got = await svc.storage.from(BUCKET).download(part);
            if (got.error || !got.data) throw new Error('download failed');
            const name = late.get(part)?.name || part.split('/').pop() || 'file';
            return await photosIn([{ name, mime: late.get(part)?.mime || mimeOf({ name }, got.data.type), bytes: new Uint8Array(await got.data.arrayBuffer()) }]);
         }
      })
   );
   const { parts: seen, errors, ...run } = await runBackup(jobs, { key, deadline, calls: { callTimeoutMs: BACKUP_READ_MS }, ...(await matchBy(svc, row)) });
   const name = row.name ?? 'Someone';
   const add = (g: GamblingBits): GamblingBits => (Object.keys(seen).length ? { gambling_backup: mergeBackup(g.gambling_backup, seen, stamp) } : {});
   const why = errors.join('; ').slice(0, 400) || null;
   if (opts.dry) {
      const after = { ...row.grade, ...add(row.grade) };
      const left = !backupCovers(after);
      return { ok: !left, left, why, text: backupText(name, { ...row.grade, gambling_backup: null }, after), now: { ...add(row.grade), flags: withGamblingFlags(row.grade, after) }, backup: run };
   }
   const saved = await saveBits(svc, row, add);
   if (!saved) return { ok: false, error: 'decided or graded meanwhile' };
   const left = !backupCovers(saved.after);
   const text = backupText(name, saved.before, saved.after);
   await postUnderCard(row, text);
   // Its price is per page, not per token, so it is not in ai_usage: this line is where the cost is.
   console.log(JSON.stringify({ evt: 'gambling_backup', id, parts: Object.keys(seen).length, ...run, left, why, posted: Boolean(text) }));
   return { ok: !left, saved: Object.keys(seen).length > 0, left, why, text, backup: run };
}
