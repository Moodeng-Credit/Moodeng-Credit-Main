// Claude reads the papers, Gemini is the backup (George 2026-12-28: "I cannot afford to pay for Gemini anymore", "Claude
// needs to be able to label the information like Gemini does", "Gemini will be a backup").
//
// Claude does not run on our server. It runs in batches in the Claude desktop app on George's Mac (the skill
// claude-batch). So a question for it waits in a line:
//
//   switch     telegram_bot_settings.paper_reader = 'claude'. Anything else, or no row = Gemini, exactly as before.
//   asked      the question Gemini would have got (the same instructions, the same pictures) is saved in claude_line,
//              and the caller gets "529 waits for Claude". To the caller that is our AI not answering, so the paper
//              waits and is read again by itself (paperWait.ts).
//   answered   the batch writes Claude's answer on the row. The same question asked again gets it back in the shape of
//              a Gemini answer, so everything after it (rules, flags, questions, posts) is the code that ran before.
//   failed     Claude could not answer it: Gemini is asked, as before.
//   waiting for more than 20 hours (no batch ran): Gemini is asked, so nobody's paper waits on a Mac that is off.
//   closed     their account was closed meanwhile: the paper is still read, for the team only (paperRetry.ts sortPapers).
//   no wait    where a paper can't wait (the switch paper_retry is off) the line is not asked at all: Gemini, at once.
//   broken     the line can't be reached: Gemini is asked, as before.
//   new words  a question that was asked before the newest words in it were there keeps its place and its answer (hashesBefore).
//   only for   a call that names its line (geminiFetch's last argument). Chat never does, and a question with a video or a
//              sound in it is never taken, except the score of a sign-up (SIGNUP_GRADE).
//   Gemini off nobody else answers, so a question waits for the next batch however long that takes (noBackup).
//
// Claude never decides about a person here. It answers the question it is given, which is what Gemini did.
import { fromBase64 } from './base64.ts';
import { GCASH_ROW_NOTE } from './gcashRow.ts';
import { LIST_TOP_NOTE } from './listTop.ts';

// The website's type check also reads this file and does not know Deno.
declare const Deno: { env: { get(name: string): string | undefined } };
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

export const PAPER_READER_KEY = 'paper_reader';
/** What a read by the batch is signed with (income_documents.model, extracted.read_by). */
export const CLAUDE_MODEL = 'claude-batch';
/** Not 429 / 500 / 503: those are tried again at once (statementCalls.ts), and nothing changes in a second. */
export const WAITS_STATUS = 529;
export const WAITS_WORDS = 'waits for Claude';
export const LINE_BUCKET = 'claude-line';
export const ANSWERED_BY = 'x-answered-by';
const TTL_MS = 60_000;

export const readerIsClaude = (value: unknown): boolean =>
   String(value ?? '')
      .replace(/"/g, '')
      .trim()
      .toLowerCase() === 'claude';
/** Is this error a paper waiting for the batch (not an outage)? Pure. */
export const waitsForClaude = (message: string | null | undefined): boolean => (message ?? '').includes(WAITS_WORDS);

const FILE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

/**
 * The score of a sign-up has the recorded answers in it. The batch on the Mac makes stills of a clip and writes down the speech
 * (clips.py), so this one question may hold a video or a sound. The Claude API can't open those: claude_line_late() never hands it over.
 */
export const SIGNUP_GRADE = 'prescreen_grade';
const CLIP_TYPES: Record<string, string> = {
   'video/mp4': 'mp4',
   'video/webm': 'webm',
   'video/quicktime': 'mov',
   'audio/wav': 'wav',
   'audio/x-wav': 'wav',
   'audio/webm': 'webm',
   'audio/mp4': 'm4a',
   'audio/x-m4a': 'm4a'
};

export type LinePart = { text: string } | { file: string; mime: string };
export type LineTurn = { role: string; parts: LinePart[] };
export type LineFile = { sha: string; name: string; mime: string; data: string };
export type LineQuestion = { hash: string; feature: string; system: string; system_sha: string; turns: LineTurn[]; files: LineFile[] };
export type LineRow = { status: string; answer: unknown; asked_at?: string | null };

/** Two batches missed (they are 6 hours apart, 12 over the night): the paper stops waiting and Gemini reads it. */
export const WAITED_TOO_LONG_MS = 20 * 60 * 60_000;

/** Has this question waited so long that no batch is coming for it (the Mac is off, the app is closed)? Pure. */
export const waitedTooLong = (row: Pick<LineRow, 'status' | 'asked_at'> | null, now = Date.now()): boolean => {
   const asked = row?.status === 'waiting' && row.asked_at ? Date.parse(row.asked_at) : NaN;
   return Number.isFinite(asked) && now - asked > WAITED_TOO_LONG_MS;
};
export type LineStore = {
   on: () => Promise<boolean>;
   find: (hash: string) => Promise<LineRow | null>;
   add: (q: LineQuestion) => Promise<void>;
};

const hex = (buf: ArrayBuffer): string => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sha256 = async (text: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

/** The date line every prompt starts with (aiToday.ts) changes each day: the same question tomorrow is the same question. Pure. */
export const withoutToday = (system: string): string => system.replace(/^Today is [^\n]*\n\n/, '');

type GeminiPartIn = { text?: unknown; inlineData?: { mimeType?: unknown; data?: unknown }; fileData?: unknown; file_data?: unknown };
type GeminiBody = {
   systemInstruction?: { parts?: GeminiPartIn[] };
   contents?: Array<{ role?: unknown; parts?: GeminiPartIn[] }>;
   generationConfig?: { responseMimeType?: unknown };
};

/**
 * A Gemini generateContent body → the question for the line, or null when it is not one for Claude: no JSON asked
 * for, a video or a sound (only the score of a sign-up may have those), a file type the batch can't open, or nothing to answer.
 */
export const questionOf = async (feature: string, body: string): Promise<LineQuestion | null> => {
   let b: GeminiBody;
   try {
      b = JSON.parse(body) as GeminiBody;
   } catch {
      return null;
   }
   if (b.generationConfig?.responseMimeType !== 'application/json') return null;
   const files = new Map<string, LineFile>();
   const turns: LineTurn[] = [];
   for (const c of b.contents ?? []) {
      const parts: LinePart[] = [];
      for (const p of c.parts ?? []) {
         if (p.fileData || p.file_data) return null;
         if (p.inlineData) {
            // A phone can say "video/webm;codecs=vp8,opus".
            const mime = String(p.inlineData.mimeType ?? '').toLowerCase().split(';')[0].trim();
            const data = typeof p.inlineData.data === 'string' ? p.inlineData.data : '';
            const ext = FILE_TYPES[mime] ?? (feature === SIGNUP_GRADE ? CLIP_TYPES[mime] : undefined);
            if (!ext || !data) return null;
            const sha = await sha256(data);
            files.set(sha, { sha, name: `${sha}.${ext}`, mime, data });
            parts.push({ file: `${sha}.${ext}`, mime });
         } else if (typeof p.text === 'string' && p.text) parts.push({ text: p.text });
      }
      if (parts.length) turns.push({ role: c.role === 'model' ? 'model' : 'user', parts });
   }
   if (!turns.length) return null;
   const system = withoutToday((b.systemInstruction?.parts ?? []).map((p) => (typeof p.text === 'string' ? p.text : '')).join('\n'));
   const system_sha = await sha256(system);
   return {
      hash: await sha256(JSON.stringify({ s: system_sha, t: turns })),
      feature: feature.slice(0, 40),
      system,
      system_sha,
      turns,
      files: [...files.values()]
   };
};

/** Words that were put into a question later, the newest first: LIST_TOP_NOTE 2026-12-31, GCASH_ROW_NOTE 2027-01-01. */
const NEW_WORDS = [GCASH_ROW_NOTE, LIST_TOP_NOTE];
/**
 * The same question before the newest words were in it, the last one first; none when it never had them. New words change the hash, so without this
 * every paper in the line at the moment of the upload would be asked a second time and wait for one more batch, with its answer lying there. Such an
 * answer only lacks what the new words ask for, as every older read. A line can go once no question from before is left in claude_line.
 */
export const hashesBefore = async (q: Pick<LineQuestion, 'system' | 'turns'>): Promise<string[]> => {
   const out: string[] = [];
   let system = q.system;
   for (const words of NEW_WORDS) {
      if (!system.includes(words)) continue;
      system = system.replace(words, '');
      out.push(await sha256(JSON.stringify({ s: await sha256(system), t: q.turns })));
   }
   return out;
};

/** Claude's answer in the shape of a Gemini generateContent answer. Pure. */
export const answeredAs = (answer: unknown): Response =>
   new Response(
      JSON.stringify({
         candidates: [
            { finishReason: 'STOP', content: { parts: [{ text: typeof answer === 'string' ? answer : JSON.stringify(answer ?? {}) }] } }
         ],
         usageMetadata: { promptTokenCount: 0, candidatesTokenCount: 0, thoughtsTokenCount: 0 },
         modelVersion: CLAUDE_MODEL
      }),
      { status: 200, headers: { 'Content-Type': 'application/json', [ANSWERED_BY]: 'claude' } }
   );

export const waitsAnswer = (): Response =>
   new Response(
      JSON.stringify({
         error: { code: WAITS_STATUS, message: `${WAITS_WORDS}: it is read at the next batch`, status: 'WAITS_FOR_CLAUDE' }
      }),
      {
         status: WAITS_STATUS,
         headers: { 'Content-Type': 'application/json', [ANSWERED_BY]: 'claude' }
      }
   );
/** Did Claude give this answer (or is it the one waiting)? */
export const byClaude = (res: Response): boolean => res.headers?.get?.(ANSWERED_BY) === 'claude';

let cachedOn: { at: number; on: boolean } | null = null;
const realStore = (fetchImpl: typeof fetch = fetch): LineStore | null => {
   const url = Deno.env.get('SUPABASE_URL');
   const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
   if (!url || !service) return null;
   const auth = { apikey: service, Authorization: `Bearer ${service}` };
   const json = { ...auth, 'Content-Type': 'application/json' };
   const rest = async (path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
      const res = await fetchImpl(`${url}/rest/v1/${path}`, {
         ...init,
         headers: { ...json, ...init.headers },
         signal: AbortSignal.timeout(8_000)
      });
      if (!res.ok) throw new Error(`claude line ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
      return res;
   };
   const ignore = { Prefer: 'resolution=ignore-duplicates,return=minimal' };
   return {
      on: async () => {
         if (cachedOn && Date.now() - cachedOn.at < TTL_MS) return cachedOn.on;
         const rows = (await (await rest(`telegram_bot_settings?key=eq.${PAPER_READER_KEY}&select=value`)).json()) as Array<{
            value?: unknown;
         }>;
         cachedOn = { at: Date.now(), on: readerIsClaude(rows[0]?.value) };
         return cachedOn.on;
      },
      find: async (hash) =>
         ((await (await rest(`claude_line?hash=eq.${hash}&select=status,answer,asked_at`)).json()) as LineRow[])[0] ?? null,
      add: async (q) => {
         await Promise.all(
            q.files.map(async (f) => {
               const res = await fetchImpl(`${url}/storage/v1/object/${LINE_BUCKET}/${f.name}`, {
                  method: 'POST',
                  headers: { ...auth, 'Content-Type': f.mime, 'x-upsert': 'true' },
                  body: fromBase64(f.data),
                  signal: AbortSignal.timeout(25_000)
               });
               if (!res.ok) throw new Error(`claude line file ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
               await res.body?.cancel();
            })
         );
         await rest('claude_line_texts?on_conflict=sha', {
            method: 'POST',
            headers: ignore,
            body: JSON.stringify({ sha: q.system_sha, body: q.system })
         });
         await rest('claude_line?on_conflict=hash', {
            method: 'POST',
            headers: ignore,
            body: JSON.stringify({
               hash: q.hash,
               feature: q.feature,
               system_sha: q.system_sha,
               turns: q.turns,
               files: q.files.map((f) => ({ name: f.name, mime: f.mime }))
            })
         });
      }
   };
};

let testStore: LineStore | null = null;
/** Tests only. */
export const setLineStore = (store: LineStore | null): void => {
   testStore = store;
   cachedOn = null;
};

/**
 * Inside a try of a made-up paper (paperTry.ts) the line is a list in memory: paperTryNet.ts hands it out there, and only there. Outside of a
 * try there is none, and the real line is asked. By a name on globalThis, as geminiAlert.ts does: this file may not import that one.
 */
const tryStore = (): LineStore | null => (globalThis as { paperTryLine?: () => LineStore | null }).paperTryLine?.() ?? null;

/**
 * The door. Null = ask Gemini as before (reader is Gemini, not a question for Claude, Claude failed on it, or the line
 * is broken). Else the answer: Claude's, or "waits for Claude". Never throws.
 */
export const claudeInstead = async (
   feature: string,
   body: string,
   store: LineStore | null = tryStore() ?? testStore ?? realStore(),
   /** Gemini is switched off: nobody else answers, so the question is never handed on for having waited too long. */
   noBackup = false
): Promise<Response | null> => {
   if (!store) return null;
   try {
      if (!(await store.on())) return null;
      const q = await questionOf(feature, body);
      if (!q) return null;
      let row = await store.find(q.hash);
      if (!row) for (const before of await hashesBefore(q)) if ((row = await store.find(before))) break;
      if (row?.status === 'answered') return answeredAs(row.answer);
      if (row?.status === 'failed') return null;
      // No batch came for it: Gemini reads it now. The question stays in the line, so a late batch can still answer it.
      if (!noBackup && waitedTooLong(row)) {
         console.warn(JSON.stringify({ evt: 'claude_line_waited_too_long', feature, hash: q.hash.slice(0, 12) }));
         return null;
      }
      if (!row) {
         // The caller stops at the first picture that waits: the others of the same send must still get into the line.
         const saved = store.add(q);
         if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(saved.catch(() => undefined));
         await saved;
      }
      return waitsAnswer();
   } catch (err) {
      console.warn(
         JSON.stringify({ evt: 'claude_line_broken', feature, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) })
      );
      return null;
   }
};
