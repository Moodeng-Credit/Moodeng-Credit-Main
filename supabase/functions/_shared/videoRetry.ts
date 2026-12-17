// Videos our AI could not read, tried again by itself (George 2026-12-16: "check for all the borrowers whose videos
// and photos failed … try again" → "Yes, build it"). Google had no credit 12-07 to 12-15, then was busy on 12-16:
// 37 recorded answers of 8 people were tried once, saved as "could not be read" and never looked at again, and the
// people graded in those days were graded by the backup AI, which sees no video and no photo.
//
// Started by the 30-min prescreen-sweep as its own kyc-cross-check call ({"video_retry": true}; "dry": true = say
// what it would do):
//   1. recorded interview answers with no read → read now, kept NEXT to the first result (LateRead,
//      intakeInterviewServer.ts). The interview, its questions and its decision do not change; the borrower sees
//      and hears nothing. When all of a person's are done, the team gets ONE post under their card.
//   2. a pre-screening the backup AI graded → graded once more by the main AI, quietly: no message to them, no
//      automatic ✅ or ❌, one post under the card with the old and the new score.
// Our AI being down uses up no try: two in a row and the run stops, the next one starts over. A refused video counts
// only when our AI works (a read in the same run, or a tiny test question): an account problem never uses up the queue.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { backupFlag, type GamblingBackup, withoutBackupRead } from './gamblingBackup.ts';
import { nextQuestion, type VideoRead } from './intakeInterview.ts';
import type { VideoTry } from './intakeInterviewAi.ts';
import { aiMissed, lateOf, type LateRead, type Loaded, replay, type StepRow } from './intakeInterviewServer.ts';
import { realDeps, supabaseStore } from './intakeInterviewWire.ts';
import { type LatePapers, latePapersFlag } from './latePapers.ts';
import { type LeftOut, leftOutFlag } from './leftOutPhotos.ts';
import { geminiSmallJson } from './prescreenV2.ts';
import { sendTelegramMessage, type TelegramInlineKeyboard } from './telegram.ts';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const MIN = 60_000;
const DAY = 86_400_000;
/** Older than this nobody is waiting for it any more. */
export const RETRY_DAYS = 7;
/** A clip takes 12–25 s: this many at most, and none started after RUN_MS. No phone is waiting, so each may take longer. */
export const PER_RUN = 6;
const RUN_MS = 90_000;
const PATIENT_MS = 45_000;
/** Tries on a file that will not read (our AI being down does not count). */
export const MAX_TRIES = 3;
const DOWN_IN_A_ROW = 2;

type Card = { chat: number | string; msg: number };
/** One recorded answer waiting for a read. */
export type Waiting = {
   id: string;
   seq: number;
   video_path: string | null;
   server: Record<string, unknown> | null;
   created_at: string;
   name: string;
   card: Card | null;
   decided: boolean;
   closed: boolean;
};

/** Still worth a try? Pure. */
export const isDue = (w: Waiting, now: number): boolean => {
   if (w.decided || w.closed || !aiMissed(w)) return false;
   const late = lateOf(w);
   return !late?.read && !late?.gave_up && now - Date.parse(w.created_at) < RETRY_DAYS * DAY;
};
/**
 * Fewest tries first, then the one waiting longest since its last try, then the oldest: a bad file, or one that is
 * always too slow (which looks like our AI being down), goes to the back and never holds up the rest. Pure.
 */
export const inOrder = (rows: Waiting[]): Waiting[] => {
   const key = (w: Waiting) => [lateOf(w)?.tries ?? 0, Date.parse(lateOf(w)?.at ?? '') || 0, Date.parse(w.created_at)];
   return [...rows].sort((a, b) => {
      const [x, y] = [key(a), key(b)];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
   });
};

/** What this recording was asked, from the server's own replay; a plain line when the replay no longer lands on it. Pure. */
export const askedIn = (l: Loaded, step: StepRow) => {
   const r = replay(l, { channel: step.channel, seq: step.seq });
   const q = nextQuestion(r.state, r.ev, 'en');
   const same = !q.done && q.id === step.qid;
   return {
      kind: (step.qid.includes('v_show') ? 'show' : 'answer') as 'show' | 'answer',
      question: same && !q.done ? q.text : 'A question about their work, pay or costs',
      work: r.state.story.workKind,
      options: same && !q.done ? q.options : []
   };
};

export type LateLine = { question: string; read: VideoRead; url: string | null };
/** The one post under their card. Pure. */
export const lateText = (name: string, lines: LateLine[], left: number): string =>
   [
      `🎥 ${name}: ${lines.length} video${lines.length === 1 ? '' : 's'} read now. Our AI could not read ${lines.length === 1 ? 'it' : 'them'} before.`,
      ...lines.flatMap((l, i) => [
         '',
         `${i + 1}. ${l.question.replace(/\*\*/g, '').slice(0, 110)}${l.read.answers ? '' : ' (no clear answer)'}`,
         ...(l.read.english.trim() ? l.read.english.split('\n').slice(0, 2) : ['No words heard.']).map((x) => `   ${x}`.slice(0, 220))
      ]),
      ...(left ? ['', `${left} more could not be read at all: open ${left === 1 ? 'it' : 'them'} in Admin.`] : []),
      '',
      '⚠️ The AI can mishear quiet videos. Watch before you decide.'
   ]
      .join('\n')
      .slice(0, 3900);
/** ▶️ 1, ▶️ 2 … four in a row, each opens its video. Pure. */
export const videoButtons = (lines: LateLine[]): TelegramInlineKeyboard => {
   const all = lines.flatMap((l, i) => (l.url ? [{ text: `▶️ ${i + 1}`, url: l.url }] : []));
   return Array.from({ length: Math.ceil(all.length / 4) }, (_, i) => all.slice(i * 4, i * 4 + 4));
};

export type RetryDeps = {
   now(): number;
   waiting(since: string): Promise<Waiting[]>;
   load(id: string): Promise<Loaded | null>;
   read(path: string, input: ReturnType<typeof askedIn>): Promise<VideoTry>;
   /** Saves the late read of one step; false when the step changed meanwhile (never overwrites a read). */
   save(id: string, step: StepRow, late: LateRead): Promise<boolean>;
   videoUrl(path: string): Promise<string | null>;
   /** Is the main AI answering at all? One tiny question. */
   aiUp(): Promise<boolean>;
   tell(card: Card, text: string, buttons: TelegramInlineKeyboard): Promise<boolean>;
};
export type RetryResult = { waiting: number; read: string[]; failed: string[]; told: string[]; down: boolean };

/** One run. Never throws for one person's trouble: the rest go on. */
export async function retryVideos(deps: RetryDeps, opts: { dry?: boolean } = {}): Promise<RetryResult> {
   const started = deps.now();
   const rows = await deps.waiting(new Date(started - RETRY_DAYS * DAY).toISOString());
   const due = inOrder(rows.filter((w) => isDue(w, started)));
   const out: RetryResult = { waiting: due.length, read: [], failed: [], told: [], down: false };
   if (opts.dry) {
      // What it would ask, so a replay that no longer lands on the question shows here first.
      for (const w of due.slice(0, PER_RUN)) {
         const l = await deps.load(w.id);
         const step = l?.steps.find((s) => s.channel === 'app' && s.seq === w.seq);
         out.read.push(`${w.name} #${w.seq}: ${l && step ? askedIn(l, step).question.slice(0, 80) : 'no step'}`);
      }
      return out;
   }
   let down = 0;
   // Does our AI work right now? Known after one read; else asked once, only when a video was refused.
   let up: boolean | null = null;
   // Also who was read before but whose post did not go out.
   const touched = new Set(rows.filter((w) => !w.decided && !w.closed && w.card && lateOf(w)?.read && !lateOf(w)?.told).map((w) => w.id));
   for (const w of due.slice(0, PER_RUN)) {
      if (deps.now() - started > RUN_MS) break;
      try {
         const l = await deps.load(w.id);
         const step = l?.steps.find((s) => s.channel === 'app' && s.seq === w.seq);
         if (!l || !step?.video_path || l.ps.team_decision || !aiMissed(step) || lateOf(step)?.read) continue;
         const asked = askedIn(l, step);
         const got = await deps.read(step.video_path, asked);
         const at = new Date(deps.now()).toISOString();
         const tries = lateOf(step)?.tries ?? 0;
         if (got.read) {
            down = 0;
            up = true;
            // No card yet: the card will show this read itself, so no extra post later.
            const late: LateRead = { tries, at, read: got.read, question: asked.question, ...(w.card ? {} : { told: at }) };
            if (!(await deps.save(w.id, step, late))) continue;
            out.read.push(`${w.name} #${w.seq}`);
            touched.add(w.id);
         } else if (got.fail === 'down' || (got.fail !== 'file' && !(up ??= await deps.aiUp()))) {
            down += 1;
            out.down = true;
            await deps.save(w.id, step, { tries, at });
            if (down >= DOWN_IN_A_ROW) break;
         } else {
            down = 0;
            const gave_up = got.fail === 'file' || tries + 1 >= MAX_TRIES;
            await deps.save(w.id, step, { tries: tries + 1, at, ...(gave_up ? { gave_up } : {}) });
            out.failed.push(`${w.name} #${w.seq}`);
            if (gave_up) touched.add(w.id);
         }
      } catch (err) {
         console.error('video retry: one failed', w.id, w.seq, err instanceof Error ? err.message : err);
      }
   }
   for (const id of touched) {
      const told = await tellTeam(deps, rows.find((w) => w.id === id)!).catch((err) => {
         console.error('video retry: post failed', id, err instanceof Error ? err.message : err);
         return false;
      });
      if (told) out.told.push(rows.find((w) => w.id === id)!.name);
   }
   return out;
}

/** One post when nothing of theirs is waiting any more. No card yet (not sent) = their card will show the reads. */
const tellTeam = async (deps: RetryDeps, w: Waiting): Promise<boolean> => {
   if (!w.card) return false;
   const l = await deps.load(w.id);
   if (!l || l.ps.team_decision) return false;
   const mine = l.steps.filter((s) => s.channel === 'app' && aiMissed(s));
   // One that is too old to be tried again never holds back the others.
   if (mine.some((s) => !lateOf(s)?.read && !lateOf(s)?.gave_up && deps.now() - Date.parse(s.created_at) < RETRY_DAYS * DAY)) return false;
   const fresh = mine.filter((s) => lateOf(s)?.read && !lateOf(s)?.told);
   if (!fresh.length) return false;
   const lines = await Promise.all(
      fresh.map(async (s) => ({
         question: lateOf(s)!.question ?? s.qid,
         read: lateOf(s)!.read!,
         url: await deps.videoUrl(s.video_path!).catch(() => null)
      }))
   );
   if (!(await deps.tell(w.card, lateText(w.name, lines, mine.filter((s) => !lateOf(s)?.read).length), videoButtons(lines)))) return false;
   const told = new Date(deps.now()).toISOString();
   for (const s of fresh) await deps.save(w.id, s, { ...lateOf(s)!, told });
   return true;
};

// ── the real database and outside world ─────────────────────────────────────────────────────────────
const CLOSED = (u: { loan_access_status?: string | null; blocked_for_good_at?: string | null } | undefined) =>
   u?.loan_access_status === 'rejected' || Boolean(u?.blocked_for_good_at);

export const closedUsers = async (svc: SupabaseClient, ids: string[]): Promise<Set<string>> => {
   if (!ids.length) return new Set();
   const { data } = await svc.from('users').select('id, loan_access_status, blocked_for_good_at').in('id', ids);
   return new Set(
      ((data ?? []) as Array<{ id: string; loan_access_status: string | null; blocked_for_good_at: string | null }>)
         .filter(CLOSED)
         .map((u) => u.id)
   );
};

export const realRetryDeps = (svc: SupabaseClient): RetryDeps => {
   const store = supabaseStore(svc);
   const deps = realDeps(svc);
   return {
      now: () => Date.now(),
      waiting: async (since) => {
         const { data, error } = await svc
            .from('intake_interview_steps')
            .select('pre_screening_id, seq, video_path, server, created_at, pre_screenings!inner(name, user_id, team_decision, team_card)')
            .eq('channel', 'app')
            .not('video_path', 'is', null)
            .is('server->>read', null) // ->> : a JSON null read is SQL NULL; isDue checks the rest
            .gte('created_at', since)
            .order('created_at', { ascending: true })
            .limit(200);
         if (error) throw new Error(error.message);
         const rows = (data ?? []) as unknown as Array<
            Omit<Waiting, 'id' | 'name' | 'card' | 'decided' | 'closed'> & {
               pre_screening_id: string;
               pre_screenings: { name: string | null; user_id: string | null; team_decision: string | null; team_card: Card | null };
            }
         >;
         const closed = await closedUsers(svc, [...new Set(rows.flatMap((r) => r.pre_screenings.user_id ?? []))]);
         return rows.map((r) => ({
            id: r.pre_screening_id,
            seq: r.seq,
            video_path: r.video_path,
            server: r.server,
            created_at: r.created_at,
            name: r.pre_screenings.name ?? 'Someone',
            card: r.pre_screenings.team_card,
            decided: Boolean(r.pre_screenings.team_decision),
            closed: Boolean(r.pre_screenings.user_id && closed.has(r.pre_screenings.user_id))
         }));
      },
      load: (id) => store.byId(id),
      read: (path, input) => deps.readVideo(path, { ...input, maxMs: PATIENT_MS }),
      // Only `server`, and only while it has no read: what the phone was given back (`pub`) stays as it is.
      save: async (id, step, late) => {
         const { data, error } = await svc
            .from('intake_interview_steps')
            .update({ server: { ...(step.server ?? {}), late } })
            .eq('pre_screening_id', id)
            .eq('channel', step.channel)
            .eq('seq', step.seq)
            .is('server->>read', null)
            .select('seq');
         if (error) console.error('video retry: not saved', error.message);
         return Boolean(data?.length);
      },
      videoUrl: (path) => deps.videoUrl(path),
      aiUp: () => mainAiUp(svc),
      tell: async (card, text, buttons) =>
         Boolean(
            await sendTelegramMessage(card.chat, text, {
               replyToMessageId: card.msg,
               ...(buttons.length ? { inlineKeyboard: buttons } : {})
            })
         )
   };
};

// ── graded by the backup AI ─────────────────────────────────────────────────────────────────────────
export type BackupRow = {
   id: string;
   name: string | null;
   user_id: string | null;
   status: string;
   created_at: string;
   graded_at: string | null;
   team_decision: string | null;
   team_card: Card | null;
   followup_sent_at: string | null;
   ai_retries: number | null;
   ai_retried_at: string | null;
   graded_by: string | null;
   grade_error: string | null;
};
const BACKUP_FIELDS =
   'id, name, user_id, status, created_at, graded_at, team_decision, team_card, followup_sent_at, ai_retries, ai_retried_at, grade_error, graded_by:grade->>graded_by';

/**
 * Graded by the backup AI because the main one failed, and still open? Not while questions are out on Messenger
 * (their replies change the score), not without a card (preScreenCatchUp.ts grades those in full). Pure.
 */
export const wantsMainGrade = (r: BackupRow, now: number): boolean =>
   r.status === 'graded' &&
   !r.team_decision &&
   Boolean(r.team_card) &&
   !r.followup_sent_at &&
   r.graded_by === 'deepseek' &&
   /\bgemini:/.test(r.grade_error ?? '') &&
   (r.ai_retries ?? 0) < MAX_TRIES &&
   now - Date.parse(r.created_at) < RETRY_DAYS * DAY &&
   now - Date.parse(r.graded_at ?? r.created_at) > 10 * MIN &&
   (!r.ai_retried_at || now - Date.parse(r.ai_retried_at) > 20 * MIN);

type GradeBits = {
   score: number | null;
   grade: {
      answers?: Array<{ q: string; transcript?: string | null; photo_check?: { note?: string | null } | null }>;
      gambling?: { count?: number; names?: Array<{ name: string; count: number }>; error?: string | null } | null;
      gambling_backup?: GamblingBackup | null;
      left_out_photos?: LeftOut | null;
      late_papers?: LatePapers | null;
      medical?: { severity?: string | null; ungraded?: boolean; consistent?: boolean | null } | null;
      flags?: string[];
   } | null;
};
/** The post after the main AI graded it. Pure. */
export const regradedText = (name: string, before: number | null, after: GradeBits): string => {
   const answers = after.grade?.answers ?? [];
   const intro = answers.find((a) => a.q === 'intro')?.transcript?.trim();
   const photos = answers.flatMap((a) => (a.photo_check?.note?.trim() ? [a.photo_check.note.trim()] : []));
   const gambling = after.grade?.gambling?.names ?? [];
   const backup = backupFlag(after.grade);
   const leftOut = leftOutFlag(withoutBackupRead(after.grade?.left_out_photos, after.grade?.gambling_backup));
   const late = latePapersFlag(withoutBackupRead(after.grade?.late_papers, after.grade?.gambling_backup));
   // The sweep's own rule (autoDeclineDue, preScreeningAsk.ts): said here, so it never comes as a surprise.
   const med = after.grade?.medical;
   const declines = med?.severity === 'high' && !med.ungraded && med.consistent !== false;
   return [
      `🔁 ${name}: ${before ?? '?'} → ${after.score ?? '?'}/100. The backup AI graded this first and could not see the video or photos. Our main AI has now.`,
      ...(gambling.length
         ? [
              `🎰 Gambling in their history: ${gambling
                 .slice(0, 3)
                 .map((g) => `${g.name} ×${g.count}`)
                 .join(', ')}`
           ]
         : []),
      ...(backup ? [backup] : []),
      ...(late ? [late] : []),
      ...(leftOut ? [leftOut] : []),
      ...(declines ? ['🏥 High medical costs: turned down by itself in 2 hours unless you decide first.'] : []),
      ...(intro ? [`🎥 Intro: “${intro.slice(0, 220)}”`] : []),
      ...photos.slice(0, 2).map((p) => `📸 ${p.slice(0, 160)}`),
      'Nothing was decided. Your call: ✅ or ❌ on the card.'
   ].join('\n');
};

/** {"prescreen_main_retry": "<id>"}: one backup-graded pre-screening, read by the main AI. Saves nothing when that fails. */
export async function regradeWithMain(svc: SupabaseClient, id: string, now = Date.now()) {
   const { data } = await svc.from('pre_screenings').select(`${BACKUP_FIELDS}, score`).eq('id', id).maybeSingle();
   const row = data as (BackupRow & { score: number | null }) | null;
   if (!row || !wantsMainGrade(row, now)) return { ok: false, error: 'nothing to do' };
   if (row.user_id && (await closedUsers(svc, [row.user_id])).size) return { ok: false, error: 'account closed' };
   // Counted before the call: a run that gets killed still uses up a try.
   const { data: claimed } = await svc
      .from('pre_screenings')
      .update({ ai_retries: (row.ai_retries ?? 0) + 1, ai_retried_at: new Date(now).toISOString() })
      .eq('id', id)
      .eq('ai_retries', row.ai_retries ?? 0)
      .is('team_decision', null)
      .select('id')
      .maybeSingle();
   if (!claimed) return { ok: false, error: 'taken' };
   const { gradePreScreening } = await import('./preScreening.ts');
   const done = await gradePreScreening(svc, id, Deno.env.get('DEEPSEEK_API_KEY'), { quiet: true, mainOnly: true });
   if (!done.ok) return done;
   const { data: after } = await svc.from('pre_screenings').select('score, grade, team_decision').eq('id', id).maybeSingle();
   const a = after as (GradeBits & { team_decision: string | null }) | null;
   if (a && !a.team_decision && row.team_card)
      await sendTelegramMessage(row.team_card.chat, regradedText(row.name ?? 'Someone', row.score, a), {
         replyToMessageId: row.team_card.msg
      }).catch((err) => console.error('main grade: post failed', id, err instanceof Error ? err.message : err));
   return done;
}

export const callSelf = (body: Record<string, unknown>) => {
   const base = Deno.env.get('SUPABASE_URL') ?? '';
   const run = fetch(`${base}/functions/v1/kyc-cross-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': Deno.env.get('ADMIN_API_TOKEN') ?? '' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(140_000)
   })
      .then((r) => r.body?.cancel())
      .catch((err) => console.error('video retry: call failed', Object.keys(body)[0], err instanceof Error ? err.message : err));
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(run);
};
/** The 30-min sweep starts it in its own call: reading videos takes minutes and the sweep can't wait. */
export const startVideoRetry = () => callSelf({ video_retry: true });

/** Is the main AI answering? One tiny question, so a pre-screening's try is never spent on an outage. */
export const mainAiUp = async (svc: SupabaseClient): Promise<boolean> => {
   try {
      const { data: key } = await svc.rpc('gemini_api_key');
      if (typeof key !== 'string' || !key.trim()) return false;
      await geminiSmallJson(key.trim(), 'Reply with this JSON only: {"ok": true}', { ping: 1 }, 15_000, undefined, {
         feature: 'video_retry_ping'
      });
      return true;
   } catch (err) {
      console.warn('video retry: main AI not answering', err instanceof Error ? err.message : err);
      return false;
   }
};

/** {"video_retry": true}: the recorded answers, then (one per run) a pre-screening the backup AI graded. */
export async function videoRetry(svc: SupabaseClient, opts: { dry?: boolean } = {}) {
   const videos = await retryVideos(realRetryDeps(svc), opts);
   const now = Date.now();
   const { data, error } = await svc
      .from('pre_screenings')
      .select(BACKUP_FIELDS)
      .eq('status', 'graded')
      .is('team_decision', null)
      .eq('grade->>graded_by', 'deepseek')
      .gte('created_at', new Date(now - RETRY_DAYS * DAY).toISOString())
      .order('created_at', { ascending: true })
      .limit(50);
   if (error) console.error('video retry: backup rows', error.message);
   const rows = ((data ?? []) as unknown as BackupRow[]).filter((r) => wantsMainGrade(r, now));
   const closed = await closedUsers(
      svc,
      rows.flatMap((r) => r.user_id ?? [])
   );
   const due = rows.filter((r) => !r.user_id || !closed.has(r.user_id));
   const next = due[0];
   let regrading: string | null = null;
   if (next && !videos.down && (opts.dry || (await mainAiUp(svc)))) {
      regrading = next.name ?? next.id;
      if (!opts.dry) callSelf({ prescreen_main_retry: next.id });
   }
   const result = { ...videos, backup_graded: due.length, regrading };
   if (!opts.dry && (videos.waiting || due.length))
      console.log(
         JSON.stringify({
            evt: 'video_retry',
            ...result,
            read: videos.read.length,
            failed: videos.failed.length,
            told: videos.told.length,
            regrading: Boolean(regrading)
         })
      );
   return result;
}
