// EVIDENCE apps recording (switch evidence_apps_recording): the one Gemini call that reads the apps screen recording or
// the screenshots (prompt and parsing: appsRead.ts). The same model as the pre-screening video read (geminiModel.ts).
// A recording small enough is sent inline; a bigger one goes through the Gemini Files API first (as creatorGrade.ts
// does for creator clips). Throws on any failure: the caller saves a failed read and the phone moves on. The business
// branch's "Something else" video uses the same call with its own prompt (readVideoWithGemini).
import { withToday } from './aiToday.ts';
import { geminiTokens, logAiUsage } from './aiUsage.ts';
import { APPS_SYSTEM } from './appsRead.ts';
import { GEMINI_MODEL } from './geminiModel.ts';

export { GEMINI_MODEL as APPS_MODEL };
const API = 'https://generativelanguage.googleapis.com';
// Gemini's inline request limit is 20 MB, and base64 grows a file by a third (as geminiPreScreen.ts).
export const APPS_MAX_INLINE_BYTES = 14 * 1024 * 1024;

const toBase64 = (bytes: Uint8Array) => {
   let s = '';
   for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
   return btoa(s);
};

/** Gemini's names for phone formats (an iPhone .mov comes in as video/quicktime). Pure. */
export const appsGeminiMime = (mime: string): string => {
   const m = mime.toLowerCase();
   if (m === 'video/quicktime') return 'video/mov';
   return m;
};

/** Gemini Files API: upload, wait until it's processed, return its uri. */
async function uploadVideo(key: string, bytes: Uint8Array, mime: string): Promise<string> {
   const start = await fetch(`${API}/upload/v1beta/files`, {
      method: 'POST',
      headers: {
         'x-goog-api-key': key,
         'X-Goog-Upload-Protocol': 'resumable',
         'X-Goog-Upload-Command': 'start',
         'X-Goog-Upload-Header-Content-Length': String(bytes.length),
         'X-Goog-Upload-Header-Content-Type': mime,
         'Content-Type': 'application/json'
      },
      body: JSON.stringify({ file: { display_name: 'apps-recording' } }),
      signal: AbortSignal.timeout(20_000)
   });
   const uploadUrl = start.headers.get('x-goog-upload-url');
   if (!start.ok || !uploadUrl) throw new Error(`gemini upload start ${start.status}`);
   const done = await fetch(uploadUrl, {
      method: 'POST',
      headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize', 'Content-Length': String(bytes.length) },
      body: bytes,
      signal: AbortSignal.timeout(40_000)
   });
   if (!done.ok) throw new Error(`gemini upload ${done.status}`);
   let file = ((await done.json()) as { file?: { name?: string; uri?: string; state?: string } }).file ?? {};
   for (let i = 0; i < 15 && file.state === 'PROCESSING' && file.name; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const res = await fetch(`${API}/v1beta/${file.name}`, { headers: { 'x-goog-api-key': key } });
      if (res.ok) file = (await res.json()) as typeof file;
   }
   if (file.state !== 'ACTIVE' || !file.uri) throw new Error(`gemini video not ready (${file.state ?? 'unknown'})`);
   return file.uri;
}

/**
 * One read of the recording (one video) or the screenshots (images, in order; those past the inline limit are left
 * out). Returns the model's json, unchecked (appsRead.normalizeApps checks it).
 */
export async function readAppsWithGemini(
   key: string,
   files: Array<{ mime: string; bytes: Uint8Array }>,
   timeoutMs = 60_000
): Promise<unknown> {
   const parts: unknown[] = [];
   const video = files.length === 1 && files[0].mime.startsWith('video/') ? files[0] : null;
   if (video) {
      parts.push({ text: 'The screen recording:' });
      parts.push(await videoPart(key, video));
   } else {
      let used = 0;
      const shots = files.filter((f) => {
         if (used + f.bytes.length > APPS_MAX_INLINE_BYTES) return false;
         used += f.bytes.length;
         return true;
      });
      if (!shots.length) throw new Error('apps read: screenshots too big to send');
      shots.forEach((f, i) => {
         parts.push({ text: `Screenshot ${i + 1} of ${shots.length}:` });
         parts.push({ inlineData: { mimeType: f.mime, data: toBase64(f.bytes) } });
      });
   }
   parts.push({ text: 'Which apps are on this phone? Reply in json.' });
   return generateJson(key, parts, APPS_SYSTEM, 'apps_recording_read', 3000, timeoutMs);
}

/** One video part: inline when small enough, else through the Files API. */
const videoPart = async (key: string, video: { mime: string; bytes: Uint8Array }) =>
   video.bytes.length <= APPS_MAX_INLINE_BYTES
      ? { inlineData: { mimeType: appsGeminiMime(video.mime), data: toBase64(video.bytes) } }
      : { fileData: { mimeType: appsGeminiMime(video.mime), fileUri: await uploadVideo(key, video.bytes, appsGeminiMime(video.mime)) } };

/**
 * EVIDENCE business branch (switch evidence_business): one short video read with its own prompt (bizRead.ts
 * BIZ_VIDEO_SYSTEM, the "Something else" video). Returns the model's json, unchecked. Throws on any failure.
 */
export async function readVideoWithGemini(
   key: string,
   video: { mime: string; bytes: Uint8Array },
   system: string,
   feature: string,
   timeoutMs = 50_000
): Promise<unknown> {
   const parts: unknown[] = [{ text: 'The video:' }, await videoPart(key, video), { text: 'What does this video show? Reply in json.' }];
   return generateJson(key, parts, system, feature, 800, timeoutMs);
}

async function generateJson(key: string, parts: unknown[], system: string, feature: string, maxOutputTokens: number, timeoutMs: number) {
   const res = await fetch(`${API}/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
         systemInstruction: { parts: [{ text: withToday(system) }] },
         contents: [{ role: 'user', parts }],
         generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
            maxOutputTokens,
            thinkingConfig: { thinkingLevel: 'low' }
         }
      })
   });
   if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
   const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
   logAiUsage(feature, GEMINI_MODEL, geminiTokens(json));
   const text = (json.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('');
   return JSON.parse(text || '{}') as unknown;
}
