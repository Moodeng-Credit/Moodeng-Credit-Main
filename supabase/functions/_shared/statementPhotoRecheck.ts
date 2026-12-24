// History photos nobody checked for betting, checked later (George 2026-12-25: "how can the ai miss that, thats a big
// problem, make sure that doesn't happen again").
//
// The line-by-line betting read of history photos began on 2026-12-16 (photoGambling.ts). Photos sent before that day
// carry no mark, and a read that failed was never tried again: 45 histories said "couldn't be checked for gambling"
// and stayed that way, and a request was put on the board with five such photos.
//
// The 30-min prescreen-sweep finds the histories with such photos and starts one kyc-cross-check call each:
//   {"statement_photo_recheck": "<statement id>"}   ("dry": true = read and say it; nothing is claimed, saved or posted)
//   {"statement_photo_recheck": "run"}              = what the sweep does, by hand
//   {"statement_photo_recheck": "<id>", "start": true} = start that one now, answer at once
//
// What it may never do (the rule for every late read, gamblingRetry.ts: "you and Emma still decide"):
//   - turn anyone down, approve anyone, hold a request or message the borrower.
//   - touch bet_names, bet_total_php or bet_hold: those hold requests and turn people down by themselves. It writes
//     only the photo's mark (files[].gambling, through public.statement_photo_marks). A listed name found late is on
//     the mark, which every screen shows as "may be betting, please look", plus one post to the team.
//   - take a check away: a photo that was read stays read.
//
// Only pictures (image/*). A scanned PDF that failed may need its password and is left to a person. Our AI being down
// uses up no try, and neither does a run that read something new. A photo that will not read is tried 4 times over a
// day and a half; after that the screens keep saying "couldn't be checked" and a person looks.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { withProfileButton } from './adminProfile.ts';
import { photoBackup } from './gamblingBackupRead.ts';
import { type MarkedFile, NOT_COUNTED, type PhotoMark } from './photoGambling.ts';
import { type PhotoCheck, photoMark } from './statementGambling.ts';
import { statementDeps } from './statementRead.ts';
import { shortDate, statementApp } from './statementWords.ts';
import { sendTelegramMessage } from './telegram.ts';
import { callSelf, closedUsers, mainAiUp } from './videoRetry.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Older than this the file may be gone, and nobody decides on it any more. */
export const RECHECK_DAYS = 60;
/** How long to wait before the next try, by tries used. The first comes with the next sweep. */
const WAITS = [0, 2, 8, 24].map((h) => h * HOUR);
export const RECHECK_MAX_TRIES = WAITS.length;
/** Longer than a run can take, so a history is never read twice at once. */
const GAP_MS = 20 * MIN;
/** The sweep does not start on the minute: a wait of 2 hours must not become 2.5. */
const SLACK_MS = 5 * MIN;
/** Just sent: the step's own check may still be running. */
const QUIET_MS = 30 * MIN;
/** Histories started by one sweep. Each reads up to three photos at a time. */
const PER_RUN = 3;
/** Photos one call takes. More than that: the call starts the next one itself. */
export const PER_CALL = 12;
const SIDE_BY_SIDE = 3;
/** No photo is started after this: one read may take 72 s (PHOTO_CHECK_TIMEOUT_MS and its retry), a call has 150 s. */
const START_WITHIN_MS = 55_000;

export type RecheckFile = MarkedFile & { from?: string | null; to?: string | null };
export type RecheckRow = {
   id: string;
   user_id: string;
   status: string;
   source_app: string | null;
   files: RecheckFile[] | null;
   bet_names: string[] | null;
   created_at: string;
   submitted_at: string | null;
   photo_check_tries: number | null;
   photo_check_at: string | null;
};
const FIELDS = 'id, user_id, status, source_app, files, bet_names, created_at, submitted_at, photo_check_tries, photo_check_at';

const uniq = (v: string[]) => [...new Set(v)];
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : []);

/** The photos of a history that still need the check: pictures that count (photoGambling.bettingView) and are not marked read. Pure. */
export const openPhotos = (files: RecheckFile[] | null | undefined): Array<RecheckFile & { path: string }> =>
   (Array.isArray(files) ? files : []).filter(
      (f): f is RecheckFile & { path: string } =>
         Boolean(f) &&
         typeof f.path === 'string' &&
         f.path.length > 0 &&
         /^image\//i.test(f.mime ?? '') &&
         !NOT_COUNTED.has(f.problem ?? '') &&
         f.gambling?.ok !== true
   );

/** Is this history due for a late check? `again` = a run that read something new asks for the next photos right away. Pure. */
export const recheckDue = (r: RecheckRow, now: number, o: { again?: boolean } = {}): boolean => {
   if (!openPhotos(r.files).length) return false;
   const tries = r.photo_check_tries ?? 0;
   if (tries >= RECHECK_MAX_TRIES) return false;
   const made = Date.parse(r.created_at);
   if (!(now - made < RECHECK_DAYS * DAY)) return false;
   // Not sent yet: leave it. The next upload copies `names` into bet_names (statementRead), and the automatic betting
   // rule runs on those: a late find would then decide something by itself. It is due once it has been sent.
   if (r.status === 'open') return false;
   if (now - Date.parse(r.submitted_at ?? r.created_at) < QUIET_MS) return false;
   const last = r.photo_check_at ? Date.parse(r.photo_check_at) : Number.NaN;
   if (Number.isNaN(last) || o.again) return true;
   return now - last >= Math.max(WAITS[tries] ?? 0, GAP_MS) - SLACK_MS;
};

/**
 * A photo's mark after a late read. What an earlier read found stays (names are never lost); `hasRows` = the amount
 * reader found dated rows on it, so a read with no lines at all did not really read it (photoMark). Pure.
 */
export const markAfter = (old: PhotoMark | null | undefined, check: PhotoCheck | null, hasRows: boolean): PhotoMark => {
   const read: PhotoMark = check ? photoMark(check, hasRows ? 1 : 0) : { ok: false };
   const names = uniq([...list(old?.names), ...list(read.names)]).slice(0, 5);
   const ai = uniq([...list(old?.ai), ...list(read.ai)])
      .filter((n) => !names.includes(n))
      .slice(0, 3);
   return { ok: read.ok, ...(names.length ? { names } : {}), ...(ai.length ? { ai } : {}) };
};

export type Finds = { listed: string[]; ai: string[] };
/** What the late read found that the history did not say before: names on our list, and names only the AI calls betting. Pure. */
export const newFinds = (row: Pick<RecheckRow, 'files' | 'bet_names'>, marks: Record<string, PhotoMark>): Finds => {
   const known = new Set(
      [...list(row.bet_names), ...(row.files ?? []).flatMap((f) => [...list(f?.gambling?.names), ...list(f?.gambling?.ai)])].map((n) =>
         n.toLowerCase()
      )
   );
   const fresh = (k: 'names' | 'ai') => uniq(Object.values(marks).flatMap((m) => list(m[k]))).filter((n) => !known.has(n.toLowerCase()));
   const listed = fresh('names');
   return { listed, ai: fresh('ai').filter((n) => !listed.includes(n)) };
};

/** The one post to the team when a late read finds something; null = nothing new. Pure. */
export const findText = (name: string, row: Pick<RecheckRow, 'source_app' | 'created_at' | 'submitted_at'>, f: Finds): string | null => {
   if (!f.listed.length && !f.ai.length) return null;
   const sent = shortDate(row.submitted_at ?? row.created_at);
   const what = [
      f.listed.length ? `on our list: ${f.listed.slice(0, 5).join(', ')}` : null,
      f.ai.length ? `our AI says it may be betting: ${f.ai.slice(0, 3).join(', ')}` : null
   ]
      .filter(Boolean)
      .join('. Also ');
   return [
      `🎰 Late betting check: ${name}`,
      `${statementApp(row.source_app)} history photos${sent ? `, sent ${sent}` : ''}. Found ${what}.`,
      'Nobody was turned down, held or messaged. Please look before you approve or fund.'
   ].join('\n');
};

export type RecheckDeps = {
   now: () => number;
   load: (id: string) => Promise<RecheckRow | null>;
   /** One run per history at a time: true when nobody else has taken it since it was read. */
   claim: (row: RecheckRow, tries: number, stamp: string) => Promise<boolean>;
   giveBack: (id: string, tries: number, stamp: string) => Promise<void>;
   closed: (userId: string) => Promise<boolean>;
   /** Their own names: a transfer to themselves is never a betting name. */
   names: (userId: string) => Promise<string[]>;
   download: (path: string, userId: string) => Promise<{ mime: string; bytes: Uint8Array<ArrayBuffer> } | null>;
   read: (file: { name: string; mime: string; bytes: Uint8Array<ArrayBuffer> }, ownNames: string[]) => Promise<PhotoCheck | null>;
   save: (id: string, marks: Record<string, PhotoMark>) => Promise<number>;
   aiUp: () => Promise<boolean>;
   /** False = the team was not told. Never throws. */
   post: (text: string, userId: string) => Promise<boolean>;
   again: (id: string) => void;
};

/** Where a history's file is kept (statementRead.pathOk): the loan form's in income-docs, the sign-up interview's in pre-screenings. */
export const bucketOf = (path: string, userId: string): 'income-docs' | 'pre-screenings' | null =>
   path.includes('..') || path.length > 200
      ? null
      : path.startsWith(`${userId}/statement-`)
        ? 'income-docs'
        : /^[A-Za-z0-9_-]+\/intake-gcash-[A-Za-z0-9._-]+$/.test(path)
          ? 'pre-screenings'
          : null;

/**
 * The photos of one run: never tried first. The ones that failed before start at a different place on every try, so
 * the same few that will not read cannot use up all the tries of the others. Pure.
 */
export const photosForRun = <T extends RecheckFile>(open: T[], used: number): T[] => {
   const fresh = open.filter((f) => !f.gambling);
   const tried = open.filter((f) => f.gambling);
   const at = tried.length ? (used * Math.max(SIDE_BY_SIDE, Math.ceil(tried.length / RECHECK_MAX_TRIES))) % tried.length : 0;
   return [...fresh, ...tried.slice(at), ...tried.slice(0, at)].slice(0, PER_CALL);
};

/** Which history goes first: fewest tries, then the one that has waited longest since its last run (never run = first). Pure. */
export const recheckOrder = (a: RecheckRow, b: RecheckRow): number =>
   (a.photo_check_tries ?? 0) - (b.photo_check_tries ?? 0) ||
   (a.photo_check_at ? Date.parse(a.photo_check_at) : 0) - (b.photo_check_at ? Date.parse(b.photo_check_at) : 0);

export const recheckDeps = (svc: SupabaseClient): RecheckDeps => {
   // The step's own reader and its own account lookup, so a late read matches a first one. No backup reader: it has
   // its own clock for one upload, and Gemini gets another try here anyway.
   const step = statementDeps(svc, undefined, photoBackup(svc, 'statement', { ms: 0 }));
   return {
      now: () => Date.now(),
      load: async (id) =>
         ((await svc.from('borrower_statements').select(FIELDS).eq('id', id).maybeSingle()).data as RecheckRow | null) ?? null,
      claim: async (row, tries, stamp) => {
         const q = svc
            .from('borrower_statements')
            .update({ photo_check_tries: tries, photo_check_at: stamp })
            .eq('id', row.id)
            .eq('photo_check_tries', row.photo_check_tries ?? 0);
         const { data } = await (row.photo_check_at ? q.eq('photo_check_at', row.photo_check_at) : q.is('photo_check_at', null))
            .select('id')
            .maybeSingle();
         return Boolean(data);
      },
      giveBack: async (id, tries, stamp) => {
         await svc.from('borrower_statements').update({ photo_check_tries: tries }).eq('id', id).eq('photo_check_at', stamp);
      },
      closed: async (userId) => (await closedUsers(svc, [userId])).size > 0,
      names: async (userId) => (await step.account(userId)).names,
      download: async (path, userId) => {
         const bucket = bucketOf(path, userId);
         return bucket ? step.download(bucket, path) : null;
      },
      read: (file, ownNames) => step.photoGambling!(file, null, ownNames),
      save: async (id, marks) => {
         const { data, error } = await svc.rpc('statement_photo_marks', { p_id: id, p_marks: marks });
         if (error) throw new Error(error.message);
         return Number(data) || 0;
      },
      aiUp: () => mainAiUp(svc),
      post: async (text, userId) => {
         const { data } = await svc.from('telegram_bot_settings').select('key, value').eq('key', 'kyc_alert_chat_id').maybeSingle();
         const chat = (data as { value?: string | null } | null)?.value;
         if (!chat) return false;
         // The find is posted once and never again, so a refusal (too many posts at :05 and :35) is tried again here.
         for (const wait of [0, 4_000, 12_000]) {
            if (wait) await new Promise((r) => setTimeout(r, wait));
            try {
               await sendTelegramMessage(chat, text, { inlineKeyboard: withProfileButton([], userId), aboutUserIds: [userId] });
               return true;
            } catch (err) {
               console.error('statement photo recheck: post failed', err instanceof Error ? err.message : err);
            }
         }
         return false;
      },
      again: (id) => callSelf({ statement_photo_recheck: id, again: true })
   };
};

const mimeOf = (f: RecheckFile, got: string) => (/^image\//i.test(got) ? got : (f.mime ?? 'image/jpeg'));

export type RecheckResult = {
   ok: boolean;
   error?: string;
   /** Photos this run read. */
   read?: number;
   /** Of those, read in full. */
   checked?: number;
   /** Photos of this history still not checked. */
   left?: number;
   why?: string | null;
   saved?: number;
   text?: string | null;
   marks?: Record<string, PhotoMark>;
   more?: boolean;
};

/** {"statement_photo_recheck": "<id>"}: one history's unchecked photos. `dry` = any history with such photos; changes nothing anywhere. */
export async function recheckStatementPhotos(
   deps: RecheckDeps,
   id: string,
   opts: { dry?: boolean; again?: boolean } = {}
): Promise<RecheckResult> {
   const now = deps.now();
   const row = await deps.load(id);
   if (!row) return { ok: false, error: 'not found' };
   const open = openPhotos(row.files);
   if (!open.length) return { ok: false, error: 'nothing to do' };
   if (!opts.dry && !recheckDue(row, now, { again: opts.again })) return { ok: false, error: 'not due' };
   const used = row.photo_check_tries ?? 0;
   const stamp = new Date(now).toISOString();
   if (!opts.dry) {
      if (await deps.closed(row.user_id)) return { ok: false, error: 'account closed' };
      // Counted before the read: a run that gets killed still uses up a try, and two runs never read the same history.
      if (!(await deps.claim(row, used + 1, stamp))) return { ok: false, error: 'taken' };
   }
   const own = await deps.names(row.user_id).catch(() => [] as string[]);
   const todo = photosForRun(open, used);
   const marks: Record<string, PhotoMark> = {};
   const whys: string[] = [];
   let next = 0;
   const one = async () => {
      while (next < todo.length && deps.now() - now < START_WITHIN_MS) {
         const i = next++;
         const f = todo[i];
         const got = await deps.download(f.path, row.user_id).catch(() => null);
         const check = got
            ? await deps.read({ name: `file-${i + 1}`, mime: mimeOf(f, got.mime), bytes: got.bytes }, own).catch(() => null)
            : null;
         if (!got) whys.push('file not found');
         else if (!check) whys.push('not read');
         else if (check.error) whys.push(check.error);
         marks[f.path] = markAfter(f.gambling, check, Boolean(f.from || f.to));
      }
   };
   await Promise.all(Array.from({ length: SIDE_BY_SIDE }, one));

   const read = Object.keys(marks).length;
   const checked = Object.values(marks).filter((m) => m.ok).length;
   const left = open.length - checked;
   const why = whys[0] ?? null;
   const text = findText(own[0] ?? 'Someone', row, newFinds(row, marks));
   if (opts.dry) return { ok: left === 0, read, checked, left, why, text, marks };

   // Nothing new was read: is that the photos, or our AI? Ours = the try is given back (it waits for the next sweep).
   // Only when the AI does not answer at all: one photo Google always refuses would otherwise be read for 60 days.
   const down = checked === 0 && !(await deps.aiUp());
   const saved = read ? await deps.save(id, marks) : 0;
   if (down || checked > 0) await deps.giveBack(id, used, stamp);
   const posted = saved && text ? await deps.post(text, row.user_id) : false;
   if (saved && text && !posted) console.error('statement photo recheck: the team was not told', id);
   // It read something and there are more: the next ones now, in a call of their own. A run that read nothing never asks again.
   const more = checked > 0 && left > 0;
   if (more) deps.again(id);
   console.log(
      JSON.stringify({
         evt: 'statement_photo_recheck',
         id,
         tries: down || checked > 0 ? used : used + 1,
         read,
         checked,
         left,
         why,
         down,
         posted,
         more
      })
   );
   return { ok: left === 0, read, checked, left, why, saved, text, more };
}

/** {"start": true}: the same checks as a run, so the answer is the real one, then the run in a call of its own. */
export async function startOneRecheck(deps: RecheckDeps, id: string): Promise<{ started: boolean; error?: string }> {
   const row = await deps.load(id);
   const no = !row
      ? 'not found'
      : !openPhotos(row.files).length
        ? 'nothing to do'
        : !recheckDue(row, deps.now(), { again: true })
          ? 'not due'
          : (await deps.closed(row.user_id))
            ? 'account closed'
            : null;
   if (no) return { started: false, error: no };
   deps.again(id);
   return { started: true };
}

/**
 * Which histories have unchecked photos → one call each, in recheckOrder, then the newest. What it started, for the
 * sweep's answer. Never throws.
 */
export async function startStatementRecheck(svc: SupabaseClient, opts: { dry?: boolean; now?: number } = {}): Promise<string[]> {
   const now = opts.now ?? Date.now();
   try {
      const [{ data, error }, { data: reading }] = await Promise.all([
         svc
            .from('borrower_statements')
            .select(FIELDS)
            .gte('created_at', new Date(now - RECHECK_DAYS * DAY).toISOString())
            .order('created_at', { ascending: false })
            .limit(500),
         // A read of the step itself that began a moment ago: its own check writes the marks.
         svc
            .from('statement_reads')
            .select('statement_id')
            .gte('started_at', new Date(now - QUIET_MS).toISOString())
            .limit(200)
      ]);
      if (error) throw new Error(error.message);
      const busy = new Set(((reading ?? []) as Array<{ statement_id: string }>).map((r) => r.statement_id));
      const due = ((data ?? []) as RecheckRow[]).filter((r) => !busy.has(r.id) && recheckDue(r, now));
      if (!due.length) return [];
      const shut = await closedUsers(svc, uniq(due.map((r) => r.user_id)));
      const open = due.filter((r) => !shut.has(r.user_id)).sort(recheckOrder);
      if (!open.length) return [];
      if (!(await mainAiUp(svc))) return [`waiting for our AI: ${open.length}`];
      const go = open.slice(0, PER_RUN);
      if (!opts.dry) for (const r of go) callSelf({ statement_photo_recheck: r.id });
      return [
         ...go.map((r) => `${r.id.slice(0, 8)}: ${openPhotos(r.files).length} photo(s)`),
         ...(open.length > go.length ? [`more waiting: ${open.length - go.length}`] : [])
      ];
   } catch (err) {
      console.error('statement photo recheck: sweep failed', err instanceof Error ? err.message : err);
      return [];
   }
}
