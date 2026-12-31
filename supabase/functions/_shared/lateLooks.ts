// A photo nobody looked at for "SAMPLE" or garbled print, looked at later (notLooked.ts, 2026-12-31). The look got no answer when the paper
// was read, so the paper waits for a person with an orange flag. The 30-minute prescreen-sweep finds those and starts one kyc-cross-check call
// each: {"late_looks": "<income document id>"}  ("dry": true = look and say it, nothing saved or posted; "run" = what the sweep does).
//
// All photos answered: the orange flag goes, and what was found takes its place. A find decides nothing: no no, no message to the borrower, one
// post to the team. Nothing found, and nothing else held the paper: it gets the automatic yes it would have had at once (yesAgain.ts). Never on
// a paper somebody decided about.
// The tries are kept on the flag itself. Four of them, over a day; then the flag stays and a person looks.
//
// The same id may be a saved copy of a paper (a proof link, a bill, a history page) or a sign-up: lateCopies.ts has those. Or a proof link with
// a file we have no copy of: lateLinkFiles.ts.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { changedFlag, numbersLook } from './changedNumbers.ts';
import { rowOverlap } from './fileForensics.ts';
import { garbledLook } from './garbledWords.ts';
import { reusedFlags } from './incomeDocChecks.ts';
import { incomeDocLinkRows } from './incomeDocCards.ts';
import { geminiKeyOf } from './incomeDocPapers.ts';
import {
   buildSections,
   type CheckSection,
   type Extracted,
   type Flag,
   type Metrics,
   notePicturePdfs,
   pdfWords,
   photosForSample,
   photosForWords,
   riskOf,
   scoreOf,
   verdictOf
} from './incomeDocs.ts';
import { copiesDue, LATE_DAYS, LATE_WAITS_H, lateScanLook, lateSignLook, SCAN_FIELDS, SIGN_FIELDS } from './lateCopies.ts';
import { linksDue, lateLinkFiles } from './lateLinkFiles.ts';
import { lateLinkRead, linkReadsDue } from './lateLinkReads.ts';
import { GARBLED_UNCHECKED_FLAG, type LookAnswer, LATER_LOOKS, notLooked, NUMBERS_UNCHECKED_FLAG, OTHERS_UNCHECKED_FLAG, SAMPLE_UNCHECKED_FLAG } from './notLooked.ts';
import { seenOnOthers } from './othersLook.ts';
import { notTheirOwn } from './ownAccounts.ts';
import { openPhotos, sampleFlag, sampleIn } from './samplePaper.ts';
import { sendTelegramMessage } from './telegram.ts';
import { callSelf, mainAiUp } from './videoRetry.ts';
import { heldYesOf, yesAgain, yesWaiting } from './yesAgain.ts';

const HOUR = 3_600_000;
const PER_SWEEP = 3;

type OpenFlag = Flag & { tries?: number };
type Row = {
   id: string;
   user_id: string;
   status: string;
   decision: string | null;
   verdict: string | null;
   doc_type: string;
   created_at: string;
   analyzed_at: string | null;
   files: Array<{ path: string; name?: string; mime?: string }> | null;
   flags: OpenFlag[] | null;
   checks: CheckSection[] | null;
   memo: string | null;
   score: number | null;
   extracted: Extracted | null;
   metrics: Metrics | null;
   file_hashes: string[] | null;
   row_keys: string[] | null;
   id_hashes: string[] | null;
};
const FIELDS =
   'id, user_id, status, decision, verdict, doc_type, created_at, analyzed_at, files, flags, checks, memo, score, extracted, metrics, file_hashes, row_keys, id_hashes';
const triesOf = (r: Pick<Row, 'flags'>) => Math.max(0, ...(r.flags ?? []).filter((f) => LATER_LOOKS.has(f.code)).map((f) => f.tries ?? 0));

/** Is it this paper's turn? Pure. */
export const lateLookDue = (r: Pick<Row, 'status' | 'decision' | 'flags' | 'created_at' | 'analyzed_at'>, now: number): boolean => {
   const wait = LATE_WAITS_H[triesOf(r)];
   return (
      r.status === 'done' &&
      !r.decision &&
      (r.flags ?? []).some((f) => LATER_LOOKS.has(f.code)) &&
      wait !== undefined &&
      now - Date.parse(r.created_at) < LATE_DAYS * 24 * HOUR &&
      now - Date.parse(r.analyzed_at ?? r.created_at) >= wait * HOUR
   );
};

export type Looked = { found: Flag[]; /** Of these codes every photo got an answer now. */ settled: string[]; looks: LookAnswer[] };
/** The paper after a later look: what to save. Pure. */
export const afterLateLook = (
   r: Pick<Row, 'flags' | 'checks' | 'memo' | 'verdict' | 'doc_type' | 'score' | 'extracted' | 'metrics'>,
   l: Looked
) => {
   const gone = (r.flags ?? []).filter((f) => l.settled.includes(f.code));
   const kept = (r.flags ?? []).filter((f) => !l.settled.includes(f.code));
   const flags: Flag[] = [...kept, ...l.found.filter((f) => !kept.some((k) => k.code === f.code))];
   const before = (r.checks ?? []).find((c) => c.key === 'not_ai')?.looks ?? [];
   // Only the checks this was about, as they are with the flags of now.
   const again = new Map(
      buildSections(flags, { ok: true })
         .filter((c) => (c.key === 'unique' ? l.settled.includes(OTHERS_UNCHECKED_FLAG) : c.key === 'authentic' ? l.settled.includes(NUMBERS_UNCHECKED_FLAG) : c.key === 'not_ai' && l.looks.length > 0))
         .map((c): [string, CheckSection] => [c.key, c.key === 'not_ai' ? { ...c, looks: [...before.filter((b) => !l.looks.some((x) => x.look === b.look)), ...l.looks] } : c])
   );
   // Only what the open look had changed can change back: a paper that is with a person for something else stays there.
   const verdict = r.verdict === 'needs_review' ? verdictOf(flags, r.doc_type as Extracted['doc_type']).verdict : r.verdict;
   return {
      flags,
      risk: riskOf(flags),
      verdict: verdict === 'resend' ? r.verdict : verdict,
      ...(l.found.length && r.score != null && r.extracted && r.metrics ? { score: scoreOf(r.extracted, r.metrics, flags) } : {}),
      checks: (r.checks ?? []).map((c) => again.get(c.key) ?? c),
      memo: [
         ...(r.memo ?? '').split('\n').filter((line) => !gone.some((f) => line.includes(f.detail))),
         ...l.found.map((f) => `${f.severity === 'red' ? '🔴' : '🟠'} ${f.detail}`)
      ].join('\n')
   };
};

export type LateLookDeps = {
   now: () => number;
   aiUp: () => Promise<boolean>;
   look: (files: Array<{ name: string; mime: string; bytes: Uint8Array<ArrayBuffer> }>, codes: readonly string[], row: Row) => Promise<Looked>;
};
export const lateLookDeps = (svc: SupabaseClient): LateLookDeps => ({
   now: () => Date.now(),
   aiUp: () => mainAiUp(svc),
   look: async (files, codes, row) => {
      const out: Looked = { found: [], settled: [], looks: [] };
      if (codes.includes(OTHERS_UNCHECKED_FLAG)) {
         const keys = row.row_keys ?? [];
         const seen = await seenOnOthers(svc, row.user_id, { hashes: row.file_hashes ?? [], keys, idHashes: row.id_hashes ?? [] });
         if (seen.answered) {
            const strangers = await notTheirOwn(svc, row.user_id, [...seen.files, ...seen.rows, ...seen.ids].map((r) => r.user_id));
            out.settled.push(OTHERS_UNCHECKED_FLAG);
            if (row.extracted)
               out.found.push(
                  ...reusedFlags(row.extracted, {
                     duplicateOf: seen.files.filter((r) => strangers.has(r.user_id)),
                     rowMatches: seen.rows.filter((r) => strangers.has(r.user_id)).map((r) => ({ user_id: r.user_id, share: rowOverlap(keys, r.row_keys ?? []) })),
                     idMatches: new Set(seen.ids.map((r) => r.user_id).filter((u) => strangers.has(u))).size
                  })
               );
         }
      }
      // Side by side: each may take a minute and a half, and a call is stopped after two and a half.
      await Promise.all([
         (async () => {
            if (!codes.includes(SAMPLE_UNCHECKED_FLAG)) return;
            const texts = await pdfWords(files);
            const photos = photosForSample(files, texts);
            const print = await sampleIn(photos, texts, () => geminiKeyOf(svc));
            const open = openPhotos(print, photos).length;
            if (print?.sample) out.found.push(sampleFlag(print.sample));
            if (!open) out.settled.push(SAMPLE_UNCHECKED_FLAG);
            out.looks.push({ look: 'sample', photos: photos.length, answered: photos.length - open });
         })(),
         (async () => {
            if (!codes.includes(GARBLED_UNCHECKED_FLAG)) return;
            const photos = photosForWords(files);
            const { flag, open } = await garbledLook(photos, () => geminiKeyOf(svc));
            if (flag) out.found.push(flag);
            if (flag || !open.length) out.settled.push(GARBLED_UNCHECKED_FLAG);
            out.looks.push({ look: 'garbled', photos: photos.length, answered: photos.length - open.length });
         })(),
         (async () => {
            if (!codes.includes(NUMBERS_UNCHECKED_FLAG)) return;
            const photos = photosForWords(files);
            const { signs, open } = await numbersLook(photos, () => geminiKeyOf(svc));
            const flag = changedFlag(signs);
            if (flag) out.found.push(flag);
            if (flag || !open.length) out.settled.push(NUMBERS_UNCHECKED_FLAG);
            out.looks.push({ look: 'numbers', photos: photos.length, answered: photos.length - open.length });
         })()
      ]);
      return out;
   }
});

/** {"late_looks": "<id>"}: one paper, whichever of the three it is. */
export async function lateLook(svc: SupabaseClient, id: string, opts: { dry?: boolean } = {}, deps: LateLookDeps = lateLookDeps(svc)) {
   const { data } = await svc.from('income_documents').select(FIELDS).eq('id', id).maybeSingle();
   const r = data as Row | null;
   if (!r) {
      const { data: scan } = await svc.from('document_scans').select(SCAN_FIELDS).eq('id', id).maybeSingle();
      if (scan) return await lateScanLook(svc, scan as unknown as Parameters<typeof lateScanLook>[1], opts, { now: deps.now });
      const { data: sign } = await svc.from('pre_screenings').select(SIGN_FIELDS).eq('id', id).maybeSingle();
      return sign ? await lateSignLook(svc, sign as unknown as Parameters<typeof lateSignLook>[1], opts, { now: deps.now }) : ((await lateLinkRead(svc, id, { dry: opts.dry, now: deps.now() })) ?? (await lateLinkFiles(svc, id, opts)));
   }
   // Every look has its answer and only the yes is still to be given (it was night, or a question to our database failed).
   if (heldYesOf(r) && !notLooked(r.flags)) return await yesAgain(svc, id, { dry: opts.dry, now: deps.now() });
   if (!opts.dry && !lateLookDue(r, deps.now())) return { ok: false, error: 'not due' };
   const codes = [...new Set((r.flags ?? []).filter((f) => LATER_LOOKS.has(f.code)).map((f) => f.code))];
   if (!codes.length) return { ok: false, error: 'nothing open' };
   const stamp = new Date(deps.now()).toISOString();
   if (!opts.dry) {
      // Counted before the look, and by one run only: whoever comes second finds another time on the row.
      const flags = (r.flags ?? []).map((f) => (LATER_LOOKS.has(f.code) ? { ...f, tries: (f.tries ?? 0) + 1 } : f));
      let mine = svc.from('income_documents').update({ flags, analyzed_at: stamp }).eq('id', id).is('decision', null);
      mine = r.analyzed_at ? mine.eq('analyzed_at', r.analyzed_at) : mine.is('analyzed_at', null);
      const { data: claimed } = await mine.select('id');
      if (!claimed?.length) return { ok: false, error: 'taken' };
      r.flags = flags;
   }
   const files = [];
   for (const f of r.files ?? []) {
      const { data: blob } = await svc.storage.from('income-docs').download(f.path);
      if (!blob) return { ok: false, error: 'a file is gone' };
      files.push({ name: f.name ?? f.path, mime: (f.mime ?? blob.type).toLowerCase(), bytes: new Uint8Array(await blob.arrayBuffer()) });
   }
   await notePicturePdfs(files);
   const looked = await deps.look(files, codes, r);
   const found = looked.found.map((f) => f.code);
   if (opts.dry || !looked.settled.length)
      return { ok: !!looked.settled.length, looks: looked.looks, found, left: codes.filter((c) => !looked.settled.includes(c)) };
   const { data: saved } = await svc
      .from('income_documents')
      .update(afterLateLook(r, looked))
      .eq('id', id)
      .eq('analyzed_at', stamp)
      .is('decision', null)
      .select('id');
   if (!saved?.length) return { ok: false, error: 'changed meanwhile' };
   if (looked.found.length) {
      const [{ data: chat }, { data: user }] = await Promise.all([
         svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle(),
         svc.from('users').select('username, display_name').eq('id', r.user_id).maybeSingle()
      ]);
      const who =
         (user as { display_name?: string | null; username?: string | null } | null)?.display_name ??
         (user as { username?: string | null } | null)?.username ??
         'Someone';
      const to = (chat as { value?: string } | null)?.value;
      const text = `📄 ${who}: our check of their proof of income got no answer before. It has now:\n${looked.found.map((f) => f.detail).join('\n')}\nNothing was decided and they were told nothing.`;
      if (to)
         await sendTelegramMessage(to, text.slice(0, 3900), { inlineKeyboard: incomeDocLinkRows(id, r.user_id) }).catch((err) =>
            console.error('late look: post failed', id, err instanceof Error ? err.message : err)
         );
   }
   const left = codes.filter((c) => !looked.settled.includes(c));
   const yes = !left.length && !looked.found.length ? await yesAgain(svc, id, { now: deps.now() }) : null;
   return { ok: true, looks: looked.looks, found, left, ...(yes ? { yes: yes.yes, why: yes.why } : {}) };
}

/** What the sweep starts. Never throws. */
export async function startLateLooks(
   svc: SupabaseClient,
   opts: { dry?: boolean; now?: number } = {},
   start: (id: string) => void = (id) => callSelf({ late_looks: id }),
   up: () => Promise<boolean> = () => mainAiUp(svc)
): Promise<string[]> {
   try {
      const now = opts.now ?? Date.now();
      const lists = await Promise.all(
         [...LATER_LOOKS].map((code) =>
            svc
               .from('income_documents')
               .select('id, status, decision, flags, created_at, analyzed_at')
               .eq('status', 'done')
               .is('decision', null)
               .gte('created_at', new Date(now - LATE_DAYS * 24 * HOUR).toISOString())
               .contains('flags', JSON.stringify([{ code }]))
               .order('created_at', { ascending: false })
               .limit(50)
         )
      );
      const rows = new Map(
         lists
            .flatMap((l) => (l.data ?? []) as Array<Pick<Row, 'id' | 'status' | 'decision' | 'flags' | 'created_at' | 'analyzed_at'>>)
            .map((r) => [r.id, r])
      );
      const due = [...[...rows.values()].filter((r) => lateLookDue(r, now)).map((r) => ({ id: r.id, tries: triesOf(r) })), ...(await copiesDue(svc, now)), ...(await linksDue(svc)), ...(await linkReadsDue(svc, now)), ...(await yesWaiting(svc, now))].sort((a, b) => a.tries - b.tries);
      if (!due.length) return [];
      if (!(await up())) return [`waiting for our AI: ${due.length}`];
      const go = due.slice(0, PER_SWEEP);
      if (!opts.dry) for (const r of go) start(r.id);
      return [...go.map((r) => r.id.slice(0, 8)), ...(due.length > go.length ? [`more waiting: ${due.length - go.length}`] : [])];
   } catch (err) {
      console.error('late looks: sweep failed', err instanceof Error ? err.message : err);
      return [];
   }
}
