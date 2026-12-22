// A second AI listens to the recorded video answers (George 2026-12-19: "triangle of truth" → "Build it"). Gemini
// watches and listens when it grades; here Alibaba's speech AI hears the same answer on its own, and heardCompare.ts
// says if the two wrote down the same pay and the same words. When they did not, the sound is hard to hear and the
// team sees both versions (src/app/admin/secondListen.ts).
//
// For the team only: nothing here reaches the score, the flags, a decision or the borrower.
//   - Only the sound file the phone saves next to each video is sent (a wav). Never the video: no face leaves. No wav
//     = not checked.
//   - On from the day in telegram_bot_settings.second_listener (migration 20261219090000): only people graded after it.
//     'off', or no DASHSCOPE_API_KEY, = nothing is sent.
//   - Kept in pre_screenings.second_listen, apart from `grade`, which every new grade writes again.
//   - Their side being down (no credit, the free amount used up, busy) = no result, no try used up, next run goes on.
//
// Started by the 30-min prescreen-sweep as its own kyc-cross-check call ({"second_listen": "run"}).
// {"second_listen": "<id>", "dry": true} = one person, show it, save nothing.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { logAiUsage } from './aiUsage.ts';
import { compareHeard, type HeardResult } from './heardCompare.ts';

const BUCKET = 'pre-screenings';
export const SECOND_LISTENER_MODEL = 'qwen-audio-3.1-asr-flash';
/** Our workspace in Singapore (not a secret; the key is). */
const HOST = 'ws-z41v330zckrqvh3g.ap-southeast-1.maas.aliyuncs.com';
/** They take 10 MB as base64; 45 seconds of our wav is 1.5 MB. */
const MAX_WAV = 7_000_000;
const DAY = 86_400_000;
export const LOOKBACK_DAYS = 3;
export const PER_RUN = 8;
const RUN_MS = 90_000;
/** Tries on a sound file they refuse (their side being down does not count). */
export const MAX_TRIES = 3;

export type SecondAnswer = HeardResult & { q: string; audio: string; heard: string | null };
export type SecondListen = {
   /** The grade it was compared with: a new grade is compared again, without listening again. */
   graded_at: string | null;
   at: string;
   model: string;
   tries: number;
   answers: SecondAnswer[];
   error?: string | null;
};
export type ListenRow = {
   id: string;
   name: string | null;
   status: string;
   graded_at: string | null;
   files_removed_at: string | null;
   answers: Array<{ q: string; video?: string | null; audio?: string | null; text?: string | null }> | null;
   grade: { graded_by?: string | null; answers?: Array<{ q: string; transcript?: string | null }> | null } | null;
   second_listen: SecondListen | null;
};
const FIELDS = 'id, name, status, graded_at, files_removed_at, answers, grade, second_listen';

/** Recorded answers with a sound file that Gemini also listened to (typed over = the typed words count, skip). Pure. */
export const clipsOf = (r: ListenRow) =>
   (Array.isArray(r.answers) ? r.answers : []).flatMap((a) => {
      const graded = r.grade?.answers?.find((g) => g?.q === a.q);
      return a.video && a.audio && !a.text?.trim() && graded ? [{ q: a.q, audio: a.audio, first: graded.transcript ?? null }] : [];
   });

/** Anything left to do for this person? Pure. */
export const listenDue = (r: ListenRow): boolean => {
   if (r.status !== 'graded' || r.files_removed_at || !/^gemini/i.test(r.grade?.graded_by ?? '') || !clipsOf(r).length) return false;
   const before = r.second_listen;
   if (!before) return true;
   // A new grade, or a file they refused that still has tries left.
   return before.error ? before.tries < MAX_TRIES : before.graded_at !== r.graded_at;
};

/** What they typed about their work and pay, to settle it. Pure. */
export const typedOf = (r: ListenRow): string[] =>
   (Array.isArray(r.answers) ? r.answers : []).flatMap((a) =>
      /^(job|job_q\d|money_q1)$/.test(a.q) && a.text?.trim() ? [a.text.trim()] : []
   );

/** When it was switched on, or null = off. Pure. */
export const onSince = (value: unknown): string | null => {
   const s = typeof value === 'string' ? value.replace(/"/g, '').trim() : '';
   return s && Number.isFinite(Date.parse(s)) ? s : null;
};

/** Their side is the trouble (key, credit, free amount used up, busy, no answer), not this file. */
export class ListenerDown extends Error {}

export const toBase64 = (bytes: Uint8Array) => {
   let s = '';
   const chunk = 0x8000;
   for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
   return btoa(s);
};

/** One sound file → the words, '' when it heard none. Throws ListenerDown, or an Error about this file. */
export async function listen(
   key: string,
   wav: Uint8Array,
   call: typeof fetch = fetch,
   opts: { timeoutMs?: number; feature?: string } = {}
): Promise<string> {
   if (wav.length > MAX_WAV) throw new Error('sound file too big');
   let res: Response;
   try {
      res = await call(`https://${HOST}/api/v1/services/aigc/multimodal-generation/generation`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
         signal: AbortSignal.timeout(opts.timeoutMs ?? 40_000),
         body: JSON.stringify({
            model: SECOND_LISTENER_MODEL,
            input: { messages: [{ role: 'user', content: [{ audio: `data:audio/wav;base64,${toBase64(wav)}` }] }] },
            parameters: { format: 'wav', sample_rate: 16000 }
         })
      });
   } catch (err) {
      throw new ListenerDown(err instanceof Error ? err.message : 'no answer');
   }
   if (!res.ok) {
      const why = `${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`;
      // "No words in this sound" comes as an error, but it is an answer: they heard nothing (2 of 30 clips, 2026-12-19).
      if (res.status === 400 && /HAVE_NO_WORDS/i.test(why)) return '';
      // 400 is about the file; a wrong key or an unpaid account can come as a 400 too.
      if (res.status === 400 && !/api.?key|arrear|quota|overdue/i.test(why)) throw new Error(why);
      throw new ListenerDown(why);
   }
   const json = (await res.json().catch(() => null)) as {
      output?: { text?: unknown; sentence?: { text?: unknown } };
      usage?: { input_tokens?: unknown; output_tokens?: unknown };
   } | null;
   const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
   logAiUsage(opts.feature ?? 'second_listener', SECOND_LISTENER_MODEL, {
      input: n(json?.usage?.input_tokens),
      output: n(json?.usage?.output_tokens)
   });
   const text = json?.output?.text ?? json?.output?.sentence?.text;
   if (!json?.output) throw new ListenerDown('empty answer');
   return typeof text === 'string' ? text.trim() : '';
}

export type ListenDeps = { now(): number; sound(path: string): Promise<Uint8Array>; hear(wav: Uint8Array): Promise<string> };

/** One person: listens to what was not heard yet and compares it with the grade they have now. Throws ListenerDown. */
export async function secondListen(deps: ListenDeps, r: ListenRow): Promise<SecondListen> {
   const before = r.second_listen;
   const answers: SecondAnswer[] = [];
   let error: string | null = null;
   for (const c of clipsOf(r)) {
      let heard = before?.answers?.find((a) => a.q === c.q && a.audio === c.audio)?.heard;
      if (heard === undefined) {
         try {
            heard = (await deps.hear(await deps.sound(c.audio))) || null;
         } catch (err) {
            if (err instanceof ListenerDown) throw err;
            error = (err instanceof Error ? err.message : String(err)).slice(0, 200);
            continue;
         }
      }
      answers.push({ q: c.q, audio: c.audio, heard, ...compareHeard({ first: c.first, second: heard, typed: typedOf(r), name: r.name }) });
   }
   return {
      graded_at: r.graded_at,
      at: new Date(deps.now()).toISOString(),
      model: SECOND_LISTENER_MODEL,
      tries: error ? (before?.tries ?? 0) + 1 : 0,
      answers,
      ...(error ? { error } : {})
   };
}

const apiKey = () => Deno.env.get('DASHSCOPE_API_KEY')?.trim() || null;
const realDeps = (svc: SupabaseClient, key: string): ListenDeps => ({
   now: () => Date.now(),
   sound: async (path) => {
      const { data, error } = await svc.storage.from(BUCKET).download(path);
      if (error || !data) throw new Error('sound file not found');
      return new Uint8Array(await data.arrayBuffer());
   },
   hear: (wav) => listen(key, wav)
});

/** {"second_listen": "<id>"}: one person. `dry` = show it, save nothing. */
export async function secondListenOne(svc: SupabaseClient, id: string, opts: { dry?: boolean } = {}) {
   const key = apiKey();
   if (!key) return { ok: false, error: 'DASHSCOPE_API_KEY is not set' };
   const { data } = await svc.from('pre_screenings').select(FIELDS).eq('id', id).maybeSingle();
   const row = data as ListenRow | null;
   if (!row || !listenDue(opts.dry ? { ...row, second_listen: null } : row)) return { ok: false, error: 'nothing to do' };
   try {
      const result = await secondListen(realDeps(svc, key), row);
      if (!opts.dry) await save(svc, row, result);
      return { ok: true, dry: opts.dry === true, result };
   } catch (err) {
      return { ok: false, down: err instanceof ListenerDown, error: err instanceof Error ? err.message.slice(0, 200) : 'failed' };
   }
}

/** Only while this is still the grade it was compared with. */
const save = async (svc: SupabaseClient, r: ListenRow, result: SecondListen) => {
   const { error } = await svc
      .from('pre_screenings')
      .update({ second_listen: result })
      .eq('id', r.id)
      .eq('graded_at', r.graded_at ?? '');
   if (error) throw new Error(error.message);
};

/** {"second_listen": "run"}: the newest graded people not listened to yet. Stops when their side is down. */
export async function secondListenRun(svc: SupabaseClient, opts: { dry?: boolean; now?: number; deps?: ListenDeps } = {}) {
   const out = { on: false, due: 0, done: 0, different: 0, failed: 0, down: null as string | null };
   const key = apiKey();
   const now = opts.now ?? Date.now();
   const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'second_listener').maybeSingle();
   const since = onSince((setting as { value?: unknown } | null)?.value);
   if (!since || (!key && !opts.deps)) return out;
   out.on = true;
   const from = new Date(Math.max(Date.parse(since), now - LOOKBACK_DAYS * DAY)).toISOString();
   const { data, error } = await svc
      .from('pre_screenings')
      .select(FIELDS)
      .eq('status', 'graded')
      .gte('graded_at', from)
      .order('graded_at', { ascending: false })
      .limit(100);
   if (error) {
      console.error('second listener: rows', error.message);
      return out;
   }
   const due = ((data ?? []) as unknown as ListenRow[]).filter(listenDue);
   out.due = due.length;
   if (opts.dry) return out;
   const deps = opts.deps ?? realDeps(svc, key!);
   const started = Date.now();
   for (const r of due.slice(0, PER_RUN)) {
      if (Date.now() - started > RUN_MS) break;
      try {
         const result = await secondListen(deps, r);
         await save(svc, r, result);
         if (result.error) out.failed += 1;
         else out.done += 1;
         if (result.answers.some((a) => a.result === 'different')) out.different += 1;
      } catch (err) {
         if (err instanceof ListenerDown) {
            out.down = err.message.slice(0, 200);
            break;
         }
         out.failed += 1;
         console.error('second listener', r.id, err instanceof Error ? err.message : err);
      }
   }
   if (out.due) console.log(JSON.stringify({ evt: 'second_listen', ...out }));
   return out;
}
