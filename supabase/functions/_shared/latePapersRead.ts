// Papers sent after the pre-screening was sent: the reading (latePapers.ts says what this may never do). The 30-min
// prescreen-sweep finds who has some and starts one kyc-cross-check call per person: {"prescreen_late": "<id>"}.
//   1. each new paper is read line by line for gambling;
//   2. their proof of income is graded again with all their papers and the score is worked out again (not while questions
//      are out on Messenger);
//   3. one post under their card with what changed. Nobody is approved, turned down or messaged.
// Our main AI being down uses up no try, and neither does waiting for Claude's batch (signupGrader.ts): nothing is saved or posted then. After three tries that did not work the team is told to open the papers.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type GamblingBackup, withoutBackupRead } from './gamblingBackup.ts';
import type { LeftOutFile } from './leftOutPhotos.ts';
import { LATE_MAX_TRIES, lateTries, type LatePapers, latePapersOf, latePostText, type LateRow, lateWork, uncheckedPapers, unscoredPapers, withLateFlag } from './latePapers.ts';
import { checkLatePapers } from './leftOutRead.ts';
import { askToUnlockPdf } from './lockedPdfAsk.ts';
import { noteLockedPdf } from './lockedPdfs.ts';
import { editedCheck } from './preScreenCard.ts';
import { loadGamblingMerchants } from './statementGambling.ts';
import { claudeScores } from './signupGrader.ts';
import { sendTelegramMessage } from './telegram.ts';
import { type BackupRow, callSelf, closedUsers, mainAiUp, wantsMainGrade } from './videoRetry.ts';

const DAY = 86_400_000;
/** A read takes 1-2 minutes of its own call; the next sweep takes the rest. */
const PER_RUN = 3;

type Grade = {
   pdf_unlock_asked_at?: string | null;
   late_papers?: LatePapers | null;
   gambling_backup?: GamblingBackup | null;
   graded_by?: string | null;
   flags?: string[];
   income?: { score?: number | null; note?: string | null; read?: Record<string, unknown> | null } | null;
   medical?: { severity?: string | null; ungraded?: boolean; consistent?: boolean | null } | null;
};
type FullRow = Omit<LateRow, 'grade'> &
   Omit<BackupRow, 'graded_by'> & { grade: Grade | null; score: number | null; asks: Record<string, unknown> | null; intake_reads: Record<string, never> | null };
const FIELDS =
   'id, name, user_id, status, created_at, sent_at, graded_at, grade, grade_error, score, asks, team_decision, team_card, followup_sent_at, files_removed_at, income_files, intake_reads, ai_retries, ai_retried_at, late_tries, late_tried_at';

const workFor = async (r: FullRow, now: number) => {
   const { loopActive } = await import('./preScreeningAsk.ts');
   return lateWork(r, { asking: loopActive(r, now), mainDue: wantsMainGrade({ ...r, graded_by: r.grade?.graded_by ?? null }, now), now });
};

/** Who has papers waiting → one call each. Names, for the sweep's answer. Never throws. */
export async function startLatePapers(svc: SupabaseClient, opts: { dry?: boolean; now?: number } = {}): Promise<string[]> {
   const now = opts.now ?? Date.now();
   try {
      const { data, error } = await svc
         .from('pre_screenings')
         .select(FIELDS)
         .eq('status', 'graded')
         .is('team_decision', null)
         .is('files_removed_at', null)
         .not('income_files', 'is', null)
         .gte('sent_at', new Date(now - 31 * DAY).toISOString())
         .order('graded_at', { ascending: true })
         .limit(200);
      if (error) throw new Error(error.message);
      const rows = ((data ?? []) as unknown as FullRow[]).filter((r) => latePapersOf(r.income_files).length);
      const due: FullRow[] = [];
      for (const r of rows) if (await workFor(r, now)) due.push(r);
      if (!due.length) return [];
      const closed = await closedUsers(
         svc,
         due.flatMap((r) => r.user_id ?? [])
      );
      const go = due.filter((r) => !r.user_id || !closed.has(r.user_id)).slice(0, PER_RUN);
      if (!go.length) return [];
      if (!opts.dry) {
         if (!(await claudeScores(svc)) && !(await mainAiUp(svc))) return [`waiting for our AI: ${go.length}`];
         for (const r of go) callSelf({ prescreen_late: r.id });
      }
      return go.map((r) => r.name ?? 'Someone');
   } catch (err) {
      console.error('late papers: sweep failed', err instanceof Error ? err.message : err);
      return [];
   }
}

export type LateResult = { ok: boolean; waits?: true; saved?: boolean; did?: 'score' | 'check'; error?: string; before?: number | null; after?: number | null; text?: string; grade?: unknown };

/** {"prescreen_late": "<id>"}: one person's late papers. `dry` = any graded row, nothing is claimed, saved or posted. */
export async function readLatePapers(svc: SupabaseClient, id: string, opts: { dry?: boolean; now?: number } = {}): Promise<LateResult> {
   const now = opts.now ?? Date.now();
   const load = async () => (await svc.from('pre_screenings').select(FIELDS).eq('id', id).maybeSingle()).data as unknown as FullRow | null;
   const row = await load();
   if (!row) return { ok: false, error: 'not found' };
   const work = opts.dry ? (row.status === 'graded' ? 'score' : null) : await workFor(row, now);
   if (!work) return { ok: false, error: 'nothing to do' };
   if (!opts.dry) {
      if (row.user_id && (await closedUsers(svc, [row.user_id])).size) return { ok: false, error: 'account closed' };
      // Counted before the read: a run that gets killed still uses up a try, and two runs never do the same one.
      const claim = svc
         .from('pre_screenings')
         .update({ late_tries: lateTries(row) + 1, late_tried_at: new Date(now).toISOString() })
         .eq('id', id)
         .is('team_decision', null);
      const { data: claimed } = await (row.late_tried_at ? claim.eq('late_tried_at', row.late_tried_at) : claim.is('late_tried_at', null)).select('id').maybeSingle();
      if (!claimed) return { ok: false, error: 'taken' };
   }
   const lastTry = lateTries(row) + 1 >= LATE_MAX_TRIES;
   const all = latePapersOf(row.income_files);
   const fresh = work === 'check' ? uncheckedPapers(row.income_files, row.grade) : unscoredPapers(row.income_files, row.grade);
   const before = row.grade?.late_papers ?? null;

   const { data: key } = await svc.rpc('gemini_api_key');
   const claudes = await claudeScores(svc, typeof key === 'string' ? key : null);
   const marks: LeftOutFile[] = await checkLatePapers(svc, {
      files: all,
      userId: row.user_id,
      geminiKey: typeof key === 'string' && key.trim() ? key.trim() : null,
      merchants: await loadGamblingMerchants(svc),
      ownNames: [row.name],
      before: before?.files,
      ...(claudes ? { line: true } : {})
   });
   let waits = marks.some((m) => m.waits);
   const markOf = new Map(marks.map((m) => [m.path, m]));
   const locked = fresh.filter((f) => markOf.get(f.path)?.locked).map((f) => f.path);
   // Only files nobody can open: the score has nothing new to read.
   const onlyLocked = work === 'score' && fresh.length > 0 && locked.length === fresh.length;

   // Remembered here, before we ask: a password they type in the chat then opens them, as for every other file (lockedPdfs.ts).
   if (row.user_id && !opts.dry)
      for (const path of locked) {
         const { data } = await svc.storage.from('pre-screenings').download(path);
         if (data) await noteLockedPdf(svc, { bucket: 'pre-screenings', path, userId: row.user_id, source: 'pre_screening', sourceId: id, bytes: new Uint8Array(await data.arrayBuffer()) }, null, null);
      }

   // A PDF nobody can open is asked for, the same as one they sent at Send (George 2026-12-22). Not while questions are out
   // on Messenger ('check'): the read after them does it.
   const askPassword = async () => {
      if (opts.dry || work !== 'score' || !locked.length || !row.user_id) return;
      const now = await load();
      if (!now || now.team_decision) return;
      if (!now.grade?.pdf_unlock_asked_at) return await askToUnlockPdf(svc, id);
      // Asked before, about another file (or they sent the same one again): once per file.
      const { askPdfPassword } = await import('./lockedPdfChat.ts');
      const line = await askPdfPassword(svc, row.user_id, 'pre-screenings', locked);
      if (line) await post(`🔒 ${line}`);
   };

   const base = {
      name: row.name ?? 'Someone',
      papers: fresh.length,
      locked: locked.length,
      before: row.score
   };
   const post = async (text: string) => {
      if (opts.dry || !row.team_card) return;
      await sendTelegramMessage(row.team_card.chat, text, { replyToMessageId: row.team_card.msg }).catch((err) =>
         console.error('late papers: post failed', id, err instanceof Error ? err.message : err)
      );
   };

   let why: 'asking' | 'failed' | 'locked' = work === 'check' ? 'asking' : 'locked';
   let error: string | undefined;
   if (work === 'score' && !onlyLocked) {
      const { gradePreScreening } = await import('./preScreening.ts');
      const done = (await gradePreScreening(svc, id, Deno.env.get('DEEPSEEK_API_KEY'), { late: { marks, dry: opts.dry } }).catch((err) => ({
         ok: false,
         error: err instanceof Error ? err.message : String(err)
      }))) as { ok: boolean; changed?: boolean; error?: string; score?: number | null; grade?: Grade; waits?: boolean };
      if (done.waits) waits = true;
      if (done.changed) return { ok: false, error: done.error };
      if (done.ok && !waits) {
         const after = opts.dry ? { ...row, score: done.score ?? null, grade: done.grade ?? null } : await load();
         const text = latePostText({
            ...base,
            after: after?.score ?? null,
            income: after?.grade?.income
               ? {
                    before: row.grade?.income?.score ?? null,
                    after: after.grade.income.score ?? null,
                    note: after.grade.income.note ?? null,
                    edited: editedCheck({ grade: after.grade, intake_reads: after.intake_reads } as unknown as Parameters<typeof editedCheck>[0])
                 }
               : null,
            late: after?.grade?.late_papers ?? null
         });
         // Decided while it ran: the team has its answer, no more posts.
         if (!after?.team_decision) await post(text);
         await askPassword();
         return { ok: true, saved: !opts.dry, did: 'score', before: row.score, after: after?.score ?? null, text, ...(opts.dry ? { grade: after?.grade } : {}) };
      }
      why = 'failed';
      error = done.error;
      if (!waits) console.error('late papers: not graded', id, error);
   }
   // It waits for Claude's batch: the try is given back, and the sweep asks again. Only the time of this look stays.
   if (waits) {
      if (!opts.dry)
         await svc
            .from('pre_screenings')
            .update({ late_tries: lateTries(row) })
            .eq('id', id)
            .eq('late_tried_at', new Date(now).toISOString());
      return { ok: false, waits: true, error: 'waits for Claude' };
   }

   // The gambling check alone is kept: questions are out on Messenger, the files are locked, or the grade did not work.
   const given = new Set([...(before?.scored ?? []), ...(why === 'locked' || (why === 'failed' && lastTry) ? fresh.map((f) => f.path) : [])]);
   const late: LatePapers = { files: marks, scored: [...given] };
   const text = latePostText({ ...base, after: null, why, late });
   if (opts.dry) return { ok: !error, did: work, error, before: row.score, after: null, text };
   // Read again just before saving: only the marks and their line change, and only on the grade they belong to.
   const nowRow = await load();
   if (!nowRow || nowRow.team_decision || nowRow.graded_at !== row.graded_at) return { ok: false, error: 'decided or graded meanwhile' };
   // The line as the grade has it: without the papers the backup reader has read (gamblingBackup.ts).
   const read = (l: LatePapers | null | undefined) => withoutBackupRead(l, nowRow.grade?.gambling_backup);
   const { data: saved } = await svc
      .from('pre_screenings')
      .update({ grade: { ...nowRow.grade, late_papers: late, ...(locked.length ? { pdf_locked: true } : {}), flags: withLateFlag(nowRow.grade?.flags, read(nowRow.grade?.late_papers), read(late)!) } })
      .eq('id', id)
      .eq('graded_at', row.graded_at ?? '')
      .is('team_decision', null)
      .select('id')
      .maybeSingle();
   if (!saved) return { ok: false, error: 'decided or graded meanwhile' };
   // A grade that did not work is tried again in half an hour: said now only when there is gambling, or no try is left.
   if (why !== 'failed' || lastTry || marks.some((m) => (m.names?.length || m.ai?.length) && !before?.files.some((b) => b.path === m.path && (b.names?.length || b.ai?.length)))) await post(text);
   await askPassword();
   return { ok: !error, saved: true, did: work, error, before: row.score, after: null, text };
}
