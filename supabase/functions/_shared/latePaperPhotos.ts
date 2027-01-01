// Photos nobody checked for betting, checked later, on the two other ways in: proof of income (income_documents) and
// proof links (proof_requests). The 30-day money history has the same in statementPhotoRecheck.ts.
//
// The 30-min prescreen-sweep finds the papers and starts one kyc-cross-check call each:
//   {"late_paper_photos": "<income document or proof request id>"}   ("dry": true = read and say it; nothing is claimed,
//                                                                      saved or posted)
//   {"late_paper_photos": "run"}                 = what the sweep does, by hand
//   {"late_paper_photos": "<id>", "start": true} = start that one now, answer at once
//
// IT NEVER TURNS ANYONE DOWN, holds, closes or grades again. What it read is kept in app_private.late_photo_checks
// (20261225220000_late_photo_checks.sql). Since 2026-12-31 the result goes on a proof of income too (lateBetsOnPaper.ts): every photo read and nothing
// found = its "not checked" mark goes, and a paper that only waited for that gets the automatic yes it would have had (yesAgain.ts). A find is
// written into that mark, which stays: a person looks. Never call checkProofBets or rejectForGambling from here:
// those turn people down by themselves. A find is one post to the team and a line on the Approve card.
//
// "Could not be read" is never "no betting": a photo is read only when Gemini copied lines from it. The backup reader
// looks at what Gemini could not read, and a name it saw is for the team too, but that photo stays "not read".
//
// A paper on which betting was found already is read too (2026-12-27): the rows can hold a part of it. When the photos
// add up to ₱500 more than the paper says, that amount is a find (lateBets.ts).
//
// The waits, the 4 tries, the 60 days, which photo goes first and how marks are kept are statementPhotoRecheck.ts's own.
// Different here: a try is one go at ALL its open photos (more than twelve = the next call goes on with the same try), and
// it is given back only when our AI did not answer at all.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { photoBackup } from './gamblingBackupRead.ts';
import { settleBets } from './lateBetsOnPaper.ts';
import { betRows, type LateBet, lateBetOf, lateBetWords } from './lateBets.ts';
import type { PhotoMark } from './photoGambling.ts';
import { checkPhotosForGambling, loadGamblingMerchants, type PhotoCheck } from './statementGambling.ts';
import {
   markAfter,
   openPhotos,
   photosForRun,
   type RecheckDeps,
   recheckDeps,
   recheckDue,
   type RecheckFile,
   type RecheckRow
} from './statementPhotoRecheck.ts';
import { shortDate } from './statementWords.ts';
import { callSelf, mainAiUp } from './videoRetry.ts';

const MIN = 60_000;
/** Papers started by one sweep, both kinds together: next to the three histories of the statement check. */
const PER_SWEEP = 3;
const SIDE_BY_SIDE = 3;
/** No photo is started after this: one read may take 72 s, a call has 150 s. */
const START_WITHIN_MS = 55_000;
/** The backup reader is done by then. */
const BACKUP_MS = 100_000;
/** Longer than a run can take. */
const GAP_MS = 20 * MIN;
/** A find whose post did not go out is posted by a later sweep, this long. */
const TELL_WITHIN_MS = 3 * 24 * 60 * MIN;

/** One row of public.late_photo_papers. */
export type LatePaper = {
   paper: 'income' | 'link';
   paper_id: string;
   user_id: string;
   /** What kind of paper it is (income) or what we asked for (link). */
   kind: string | null;
   sent_at: string;
   /** Its files are kept under this folder: their account id, or the link's token. */
   folder: string;
   /** The pictures of the history, each with the mark of an earlier late read. */
   photos: RecheckFile[];
   /** How many are still not read; 0 when our own check has read them. */
   open: number;
   /** Where the paper already says betting: a name in here is no news. */
   known: string[] | null;
   /** Every file of it is a photo, all of them read now, and the paper itself still says "not checked". */
   clean?: boolean;
   /** Names an earlier late read saw that are not in `known`. */
   found: { names?: string[]; ai?: string[] } | null;
   /** Why it is left alone; null = it is not. */
   skip: string | null;
   /** They have a loan request or a loan form open. */
   waiting: boolean;
   tries: number;
   tried_at: string | null;
   /** The team already got every name in `found`. */
   told: boolean;
   /** The names the team was told: each is posted once, also when the paper is sent again. */
   told_names: string[] | null;
   /** Pesos of betting the paper itself says; null = none. */
   counted?: number | null;
   /** The photos show ₱500 more than that, and the team was not told yet. */
   bet_news?: boolean;
};

const uniq = (v: string[]) => [...new Set(v)];
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : []);
const never = (p: LatePaper) => p.photos.some((f) => !f.gambling);

/** The paper as statementPhotoRecheck.recheckDue reads a sent history: the same waits, tries and age. */
const asRow = (p: LatePaper, tries: number): RecheckRow => ({
   id: p.paper_id,
   user_id: p.user_id,
   status: 'complete',
   source_app: null,
   files: p.photos,
   bet_names: null,
   created_at: p.sent_at,
   submitted_at: p.sent_at,
   photo_check_tries: tries,
   photo_check_at: p.tried_at
});

/** `again` = a run that did not reach every photo asks for the rest: that is still the same try. Pure. */
export const sameTry = (p: LatePaper, again?: boolean): boolean => Boolean(again) && p.tries > 0 && never(p);
/** Is this paper due for a late read? Pure. */
export const latePaperDue = (p: LatePaper, now: number, o: { again?: boolean } = {}): boolean =>
   !p.skip && p.open > 0 && recheckDue(asRow(p, sameTry(p, o.again) ? 0 : p.tries), now, o);
/** A find the team was never told about: the run was stopped, or Telegram refused the post. Pure. */
export const findUntold = (p: LatePaper, now: number): boolean => {
   const last = p.tried_at ? Date.parse(p.tried_at) : Number.NaN;
   return !p.skip && ((Boolean(p.found) && !p.told) || p.bet_news === true) && now - last >= GAP_MS && now - last < TELL_WITHIN_MS;
};
/**
 * Which paper goes first: people with a request or a loan form open, then fewest tries, then never tried (or tried
 * longest ago), then the newest. Pure.
 */
export const latePaperOrder = (a: LatePaper, b: LatePaper): number =>
   Number(b.waiting) - Number(a.waiting) ||
   a.tries - b.tries ||
   (a.tried_at ? Date.parse(a.tried_at) : 0) - (b.tried_at ? Date.parse(b.tried_at) : 0) ||
   Date.parse(b.sent_at) - Date.parse(a.sent_at);

type Finds = { listed: string[]; ai: string[] };
/** The names on these marks that the paper did not say before. The same rule as `found` in late_photo_papers. Pure. */
export const lateFinds = (known: readonly string[] | null, marks: ReadonlyArray<PhotoMark | null | undefined>): Finds => {
   const said = list(known).map((k) => k.toLowerCase());
   const fresh = (k: 'names' | 'ai') =>
      uniq(marks.flatMap((m) => list(m?.[k]))).filter((n) => !said.some((s) => s.includes(n.toLowerCase())));
   const listed = fresh('names');
   return { listed, ai: fresh('ai').filter((n) => !listed.includes(n)) };
};

const KIND: Record<string, string> = { gcash_history: 'GCash history', maya_history: 'Maya history', bank_statement: 'bank statement' };
const what = (p: Pick<LatePaper, 'paper' | 'kind'>): string =>
   p.paper === 'link'
      ? `“${(p.kind ?? '').trim().slice(0, 60) || 'Money history'}”, sent on their proof link`
      : `Their ${KIND[p.kind ?? ''] ?? 'money history'}, sent as proof of income`;

/** All of them: a name counts as told once this went out. So many that the post would not fit: it says how many more. */
const named = (names: readonly string[]) => `${names.slice(0, 20).join(', ')}${names.length > 20 ? ` and ${names.length - 20} more` : ''}`;

/**
 * The one post to the team; null = nothing found. `left` = photos that still could not be read; `bet` = what the photos add
 * up to, said when it is much more than the paper says. Pure.
 */
export const latePaperText = (
   name: string,
   p: Pick<LatePaper, 'paper' | 'kind' | 'sent_at' | 'counted'>,
   f: Finds,
   left: number,
   bet: LateBet | null = null
): string | null => {
   const amount = lateBetWords(bet, p.counted, left);
   if (!f.listed.length && !f.ai.length && !amount) return null;
   const sent = shortDate(p.sent_at);
   const names = [
      f.listed.length ? `on our list: ${named(f.listed)}` : null,
      f.ai.length ? `our AI says it may be betting: ${named(f.ai)}` : null
   ]
      .filter(Boolean)
      .join('. Also ');
   return [
      `🎰 Late betting check: ${name}`,
      amount
         ? `${what(p)}${sent ? ` ${sent}` : ''}. ${amount}${names ? ` Found ${names}.` : bet!.names.length ? ` Most of it: ${named(bet!.names.slice(0, 5))}.` : ''}`
         : `${what(p)}${sent ? ` ${sent}` : ''}. May be betting, please look. Found ${names}.`,
      ...(left ? [`${left} photo${left === 1 ? '' : 's'} could not be read yet: please open ${left === 1 ? 'it' : 'them'} too.`] : []),
      'Nobody was turned down, held or messaged. Please look before you approve or fund.'
   ].join('\n');
};

/** Where its file is kept; null = not a path of this paper. Pure. */
export const paperBucket = (p: Pick<LatePaper, 'paper' | 'folder'>, path: string): 'income-docs' | 'proof-requests' | null =>
   !p.folder || path.includes('..') || path.length > 400 || !path.startsWith(`${p.folder}/`)
      ? null
      : p.paper === 'income'
        ? 'income-docs'
        : 'proof-requests';

export type LatePaperDeps = Pick<RecheckDeps, 'now' | 'names' | 'aiUp' | 'post' | 'read' | 'again'> & {
   load: (id: string) => Promise<LatePaper | null>;
   /** One run per paper at a time: the run's stamp, or null when another run has it or took it since it was loaded. */
   claim: (p: LatePaper, tries: number) => Promise<string | null>;
   done: (p: LatePaper, stamp: string, giveBack: boolean) => Promise<void>;
   save: (p: LatePaper, marks: Record<string, PhotoMark>) => Promise<number>;
   /** true = "I am posting these names": yes to one caller only. false = the post did not go out. */
   told: (p: LatePaper, told: boolean, names: string[], bet?: number | null) => Promise<boolean>;
   /** The result on the paper itself; a proof of income only. */
   settle?: (p: LatePaper, finds: string[]) => Promise<void>;
   /** What the betting rows on all its photos add up to. */
   bet: (p: LatePaper, bet: LateBet) => Promise<void>;
   download: (p: LatePaper, path: string) => Promise<{ mime: string; bytes: Uint8Array<ArrayBuffer> } | null>;
};

const papersOf = async (svc: SupabaseClient, id: string | null): Promise<LatePaper[]> => {
   const { data, error } = await svc.rpc('late_photo_papers', id ? { p_id: id } : {});
   if (error) throw new Error(error.message);
   return Array.isArray(data) ? (data as LatePaper[]) : [];
};

export const latePaperDeps = (svc: SupabaseClient): LatePaperDeps => {
   // The post, their own names and "is our AI up" are the statement check's own.
   const { now, names, aiUp, post } = recheckDeps(svc);
   const backup = photoBackup(svc, 'income', { ms: BACKUP_MS });
   let ready: Promise<{ geminiKey: string | null; merchants: readonly string[] }> | null = null;
   const setup = () =>
      (ready ??= Promise.all([svc.rpc('gemini_api_key'), loadGamblingMerchants(svc)]).then(([{ data }, merchants]) => ({
         geminiKey: typeof data === 'string' && data.trim() ? data.trim() : null,
         merchants
      })));
   const ask = async <T>(fn: string, args: Record<string, unknown>): Promise<T | null> => {
      const { data, error } = await svc.rpc(fn, args);
      if (error) throw new Error(`${fn}: ${error.message}`);
      return (data as T | null) ?? null;
   };
   return {
      now,
      names,
      aiUp,
      post,
      load: async (id) => (await papersOf(svc, id))[0] ?? null,
      claim: (p, tries) =>
         ask<string>('late_photo_claim', {
            p_paper: p.paper,
            p_id: p.paper_id,
            p_user: p.user_id,
            p_seen: p.tried_at,
            p_tries: tries
         }),
      done: async (p, stamp, giveBack) => {
         await ask('late_photo_done', { p_paper: p.paper, p_id: p.paper_id, p_stamp: stamp, p_give_back: giveBack });
      },
      save: async (p, marks) => Number(await ask('late_photo_marks', { p_paper: p.paper, p_id: p.paper_id, p_marks: marks })) || 0,
      told: async (p, told, names, bet) =>
         (await ask('late_photo_told', { p_paper: p.paper, p_id: p.paper_id, p_told: told, p_names: names, p_bet: bet ?? null })) === true,
      settle: (p, finds) => settleBets(svc, p.paper_id, finds),
      bet: async (p, bet) => {
         await ask('late_photo_bet', { p_paper: p.paper, p_id: p.paper_id, p_bet: bet });
      },
      download: async (p, path) => {
         const bucket = paperBucket(p, path);
         if (!bucket) return null;
         const { data, error } = await svc.storage.from(bucket).download(path);
         return error || !data ? null : { mime: data.type, bytes: new Uint8Array(await data.arrayBuffer()) };
      },
      read: async (file, ownNames) => {
         const these = { files: [file], merchants: (await setup()).merchants, ownNames };
         return backup(
            await checkPhotosForGambling({ ...these, geminiKey: (await setup()).geminiKey, feature: 'late_paper_gambling', keepHits: true }),
            these
         );
      },
      again: (id) => callSelf({ late_paper_photos: id, again: true })
   };
};

export type LatePaperResult = {
   ok: boolean;
   error?: string;
   paper?: LatePaper['paper'];
   /** Photos this run took. */
   read?: number;
   /** Of those, read in full. */
   checked?: number;
   /** Photos of this paper still not read. */
   left?: number;
   why?: string | null;
   text?: string | null;
   marks?: Record<string, PhotoMark>;
   /** "dry" only: what the photos add up to, and what the paper says. */
   bet?: LateBet | null;
   counted?: number | null;
   posted?: boolean;
   more?: boolean;
};

/** One post about what the late reads of a paper saw and the team was not told yet. False = nothing to say, or it was said before. */
const tell = async (deps: LatePaperDeps, id: string, name: string): Promise<{ text: string | null; posted: boolean }> => {
   const p = await deps.load(id);
   if (!p || p.skip === 'account closed') return { text: null, posted: false };
   const bet = lateBetOf(p.photos.map((f) => f.gambling));
   // Kept for the team's screens, also when it is no news. A count that is not saved is no reason to keep the names back.
   if (bet) await deps.bet(p, bet).catch((err) => console.error('late paper photos: amount not saved', id, err instanceof Error ? err.message : err));
   const amount = bet && lateBetWords(bet, p.counted) ? bet.php : null;
   if (p.told && amount == null) return { text: null, posted: false };
   const finds = lateFinds(
      [...list(p.known), ...list(p.told_names)],
      p.photos.map((f) => f.gambling)
   );
   const names = [...finds.listed, ...finds.ai];
   const text = latePaperText(name, p, finds, p.open, bet);
   if (!text || !(await deps.told(p, true, names, amount))) return { text, posted: false };
   const posted = await deps.post(text, p.user_id);
   if (!posted) {
      console.error('late paper photos: the team was not told', id);
      await deps.told(p, false, names, amount);
   }
   return { text, posted };
};

/** The result goes on the paper when nothing is left to read. Asked again: what this run saved, and what earlier runs did. */
const settleOn = async (deps: LatePaperDeps, id: string): Promise<void> => {
   const p = await deps.load(id);
   if (!p || p.skip || !deps.settle) return;
   const bet = lateBetOf(p.photos.map((f) => f.gambling));
   const f = lateFinds(p.known, p.photos.map((x) => x.gambling));
   const amount = bet ? lateBetWords(bet, p.counted) : null;
   const finds = [...f.listed, ...f.ai, ...(amount ? [amount] : [])];
   if (finds.length || p.clean) await deps.settle(p, finds);
};

/** {"late_paper_photos": "<id>"}: one paper's unread photos. `dry` = any paper with such photos; changes nothing anywhere. */
export async function readLatePaper(
   deps: LatePaperDeps,
   id: string,
   opts: { dry?: boolean; again?: boolean } = {}
): Promise<LatePaperResult> {
   const now = deps.now();
   const p = await deps.load(id);
   if (!p) return { ok: false, error: 'not found, or nothing to do' };
   if (!opts.dry && p.skip) return { ok: false, error: p.skip };
   if (!opts.dry && !latePaperDue(p, now, { again: opts.again })) {
      if (!findUntold(p, now)) return { ok: false, error: p.open ? 'not due' : 'nothing to do' };
      const own = await deps.names(p.user_id).catch(() => [] as string[]);
      return { ok: p.open === 0, paper: p.paper, read: 0, left: p.open, ...(await tell(deps, id, own[0] ?? 'Someone')) };
   }
   if (!p.open) return { ok: false, error: 'nothing to do' };
   const same = sameTry(p, opts.again);
   // Counted before the read: a run that gets killed has used up the try, and two runs never read the same paper.
   const stamp = opts.dry ? null : await deps.claim(p, same ? p.tries : p.tries + 1);
   if (!opts.dry && !stamp) return { ok: false, error: 'taken' };

   const own = await deps.names(p.user_id).catch(() => [] as string[]);
   // Going on with a try: only what it did not reach. One that failed a minute ago waits for the next try.
   const open = openPhotos(p.photos);
   const todo = same
      ? photosForRun(
           open.filter((f) => !f.gambling),
           0
        )
      : photosForRun(open, p.tries);
   const marks: Record<string, PhotoMark> = {};
   const whys: string[] = [];
   let saved = 0;
   const save = async (m: Record<string, PhotoMark>) => {
      if (opts.dry || !Object.keys(m).length) return;
      try {
         saved += await deps.save(p, m);
      } catch (err) {
         whys.unshift('not saved');
         console.error('late paper photos: not saved', id, err instanceof Error ? err.message : err);
      }
   };
   let next = 0;
   const one = async () => {
      while (next < todo.length && deps.now() - now < START_WITHIN_MS) {
         const i = next++;
         const f = todo[i];
         const got = await deps.download(p, f.path).catch(() => null);
         const check: PhotoCheck | null = got
            ? await deps
                 .read(
                    { name: `file-${i + 1}`, mime: /^image\//i.test(got.mime) ? got.mime : (f.mime ?? 'image/jpeg'), bytes: got.bytes },
                    own
                 )
                 .catch(() => null)
            : null;
         if (!check?.ok) whys.push(!got ? 'file not found' : (check?.error ?? 'not read'));
         else if (!check.lines) whys.push('no line on it');
         // A history has lines: a read that copied none did not read the photo.
         const bets = betRows(check?.hits);
         const mark: PhotoMark = { ...markAfter(f.gambling, check, true), ...(bets.length ? { bets } : {}) };
         marks[f.path] = mark;
         // At once: what was read stays read when this run is killed.
         if (mark.ok || mark.names || mark.ai) await save({ [f.path]: mark });
      }
   };
   await Promise.all(Array.from({ length: SIDE_BY_SIDE }, one));

   const read = Object.keys(marks).length;
   const checked = Object.values(marks).filter((m) => m.ok).length;
   const left = p.open - checked;
   const why = whys[0] ?? null;
   if (opts.dry) {
      const all = p.photos.map((f) => marks[f.path ?? ''] ?? f.gambling);
      const bet = lateBetOf(all);
      return {
         ok: left === 0,
         paper: p.paper,
         read,
         checked,
         left,
         why,
         marks,
         bet,
         counted: p.counted ?? null,
         text: latePaperText(own[0] ?? 'Someone', p, lateFinds(p.known, all), left, bet)
      };
   }
   // Not one photo was read: is that the photos, or our AI? Ours = this try did not count.
   const down = checked === 0 && !(await deps.aiUp());
   if (!down) await save(Object.fromEntries(Object.entries(marks).filter(([, m]) => !m.ok && !m.names && !m.ai)));
   // Photos this run did not reach: the next call goes on with the same try. Never after a run that saved nothing.
   const more = !down && saved > 0 && open.some((f) => !f.gambling && !marks[f.path]);
   await deps.done(p, stamp!, down && !same);
   if (more) deps.again(id);
   // One post, when this go at the paper is over. A run killed before it: a later sweep posts it (findUntold).
   const said = more ? { text: null, posted: false } : await tell(deps, id, own[0] ?? 'Someone');
   // Told first: what stands on the paper is no news to `tell`.
   if (!more && p.paper === 'income') await settleOn(deps, id).catch((err) => console.error('late paper photos: not written on the paper', id, err instanceof Error ? err.message : err));
   console.log(
      JSON.stringify({
         evt: 'late_paper_photos',
         paper: p.paper,
         id,
         tries: down && !same ? p.tries : same ? p.tries : p.tries + 1,
         read,
         checked,
         left,
         why,
         down,
         posted: said.posted,
         more
      })
   );
   return { ok: left === 0, paper: p.paper, read, checked, left, why, more, ...said };
}

/** {"start": true}: the same checks as a run, so the answer is the real one, then the run in a call of its own. */
export async function startOneLatePaper(deps: LatePaperDeps, id: string): Promise<{ started: boolean; error?: string }> {
   const p = await deps.load(id);
   const no = !p
      ? 'not found, or nothing to do'
      : (p.skip ?? (!p.open ? 'nothing to do' : !latePaperDue(p, deps.now(), { again: true }) ? 'not due' : null));
   if (no) return { started: false, error: no };
   deps.again(id);
   return { started: true };
}

/** What this sweep starts, and how many wait. Pure. */
export const latePapersNow = (papers: LatePaper[], now: number): { tell: LatePaper[]; read: LatePaper[] } => ({
   read: papers.filter((p) => latePaperDue(p, now)).sort(latePaperOrder),
   tell: papers.filter((p) => !latePaperDue(p, now) && findUntold(p, now))
});

/** Which papers have photos nobody read → one call each, in latePaperOrder. What it started, for the sweep's answer. Never throws. */
export async function startLatePaperPhotos(svc: SupabaseClient, opts: { dry?: boolean; now?: number } = {}): Promise<string[]> {
   try {
      const { read, tell: untold } = latePapersNow(await papersOf(svc, null), opts.now ?? Date.now());
      const up = !read.length || (await mainAiUp(svc));
      const go = [...untold, ...(up ? read : [])].slice(0, PER_SWEEP);
      if (!opts.dry) for (const p of go) callSelf({ late_paper_photos: p.paper_id });
      const left = untold.length + read.length - go.length;
      return [
         ...(up ? [] : [`waiting for our AI: ${read.length}`]),
         ...go.map((p) => `${p.paper} ${p.paper_id.slice(0, 8)}: ${p.open} photo(s)`),
         ...(up && left ? [`more waiting: ${left}`] : [])
      ];
   } catch (err) {
      console.error('late paper photos: sweep failed', err instanceof Error ? err.message : err);
      return [];
   }
}
