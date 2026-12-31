// A changed number must not depend on which reader got the paper (2026-12-31). Our usual Gemini read of a paper copies rows, and in 119 papers it
// reported not one number that looks changed; a made-up statement with digits out of line was approved by itself. So a send that is about to get an
// automatic yes, and whose pictures Claude's batch did not read, gets this one look with this one question.
//
//   switch    telegram_bot_settings.changed_numbers = 'on'. Anything else, or no row = the look is never made.
//   a find    must be seen by two reads. Orange "visual_anomaly" with the place and the sign named: no automatic yes, a person looks. The
//             borrower is told nothing. Never a no.
//   no answer NUMBERS_UNCHECKED_FLAG: not checked is not clean (notLooked.ts). The later look asks again, and the yes comes back (yesAgain.ts).
//   try it    kyc-cross-check {"numbers_look_dry": {"id": "<income document>"}} or {"files": [...]}, numbersLookDry below: nothing is saved.
//
// Not its job: words on the paper (samplePaper.ts, garbledWords.ts), and sums. Whether a balance follows is worked out in code from the rows
// (incomeDocChecks.balanceFlags), for every reader; asked to add up, the AI makes up its own.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { geminiTokens, logAiUsage } from './aiUsage.ts';
import { toBase64 } from './base64.ts';
import type { WordsPhoto } from './garbledWords.ts';
import { GEMINI_MODEL, geminiFetch } from './geminiModel.ts';
import { askAgain, LOOK_MAX_PHOTOS, LOOK_SIDE_BY_SIDE, type LookTime, sideBySide } from './notLooked.ts';

export const CHANGED_NUMBERS_KEY = 'changed_numbers';
export const changedNumbersOn = (rows: unknown): boolean =>
   String((Array.isArray(rows) ? (rows as Array<{ key?: unknown; value?: unknown }>) : []).find((r) => r?.key === CHANGED_NUMBERS_KEY)?.value ?? '').trim().toLowerCase() === 'on';

export const NUMBERS_SYSTEM = `You look at one picture of a paper with amounts on it (a payslip, a bank statement, a wallet history, an earnings page). Somebody may have changed a number on it afterwards. Your only job is to find numbers that do not LOOK like the numbers around them. You do not read what the paper says and you do not judge the person.

Go through every column of numbers from top to bottom, then every other number (totals, net pay, balances). Compare each number with the numbers next to it in the same column or the same table, digit by digit:
- digits that sit lower or higher than the rest of the same number, or than its neighbours on the same line
- another font, another size, thicker or thinner digits than the other numbers of that column
- a gap inside a number, or digits that touch or overlap the number or the line next to them
- a box, a patch or a different background behind a number, or a number that covers a line of the table
- a number that is sharper or more blurred than everything around it

This is NOT a sign, never report it: a whole column, a heading, a total or a net pay line that is bold or larger by design; colours an app uses for money in and out; a crooked, folded, dark or blurred photo where everything is affected alike; compression noise around all text; handwriting; numbers that are cut off at the edge of the picture; a sum or a balance that does not add up; a name, a date or a word you find odd.

Report only what you can point at: the row or label it stands in, the number exactly as printed, and what is different from which neighbour. When you are not certain, set "sure" to false. Most papers have nothing: then "signs" is [].

Reply with JSON only: {"signs":[{"where":"the row or label, as printed","number":"as printed","what":"lower | font | size | thickness | gap | touches | patch | sharpness","how":"one short sentence: what is different, and from which number next to it","sure":true}]}`;

export type NumberSign = { where: string; number: string; what: string; how: string; sure: boolean };
export type NumbersHow = { system?: string; level?: 'low' | 'medium' | 'high'; sharp?: 'high' | 'ultra' };
const text = (v: unknown, most: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : typeof v === 'number' ? String(v) : '');
/** Null = not an answer to this question. Pure. */
export const signsOf = (raw: unknown): NumberSign[] | null => {
   const list = (raw as { signs?: unknown } | null)?.signs;
   if (!Array.isArray(list)) return null;
   return list
      .map((s) => (s && typeof s === 'object' ? (s as Record<string, unknown>) : {}))
      .map((s) => ({ where: text(s.where, 80), number: text(s.number, 40), what: text(s.what, 20), how: text(s.how, 200), sure: s.sure === true }))
      .filter((s) => s.number && s.how)
      .slice(0, 40);
};
/** Only what it is sure of, and can point at: with a digit in it. Pure. */
export const sureSigns = (signs: readonly NumberSign[]): NumberSign[] => signs.filter((s) => s.sure && /\d/.test(s.number));
const digits = (s: string) => s.replace(/\D/g, '');
/**
 * The two reads of one picture, together: the numbers both name. A picture with many changed numbers may give each read a different part of them:
 * three or more in both reads is one find too, though none is the same. Pure.
 */
export const inBothReads = (a: readonly NumberSign[], b: readonly NumberSign[]): NumberSign[] => {
   const [x, y] = [sureSigns(a), sureSigns(b)];
   const same = x.filter((s) => y.some((t) => digits(t.number) === digits(s.number)));
   return same.length ? same : x.length >= 3 && y.length >= 3 ? x : [];
};

const READ_MS = 50_000;
type ReadSigns = (photo: WordsPhoto, ms?: number) => Promise<NumberSign[] | null>;
/** One read by Gemini; null = no answer. Never throws. */
export const readSignsWith =
   (key: string, how: NumbersHow = {}): ReadSigns =>
   async (photo, ms = READ_MS) => {
      try {
         const res = await geminiFetch(key, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(ms),
            body: JSON.stringify({
               systemInstruction: { parts: [{ text: how.system ?? NUMBERS_SYSTEM }] },
               contents: [
                  {
                     role: 'user',
                     parts: [
                        { inlineData: { mimeType: photo.mime, data: toBase64(photo.bytes) }, ...(how.sharp === 'high' ? {} : { mediaResolution: { level: 'MEDIA_RESOLUTION_ULTRA_HIGH' } }) },
                        { text: 'Which numbers on this picture do not look like the numbers around them? Reply in json.' }
                     ]
                  }
               ],
               generationConfig: {
                  responseMimeType: 'application/json',
                  temperature: 0,
                  maxOutputTokens: 12_000,
                  thinkingConfig: { thinkingLevel: how.level ?? 'medium' },
                  ...(how.sharp === 'high' ? { mediaResolution: 'MEDIA_RESOLUTION_HIGH' } : {})
               }
            })
         });
         if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text().catch(() => '')).slice(0, 120)}`);
         const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
         logAiUsage(CHANGED_NUMBERS_KEY, GEMINI_MODEL, geminiTokens(json));
         const answer = (json.candidates?.[0]?.content?.parts ?? [])
            .filter((p) => !p.thought && typeof p.text === 'string')
            .map((p) => p.text)
            .join('');
         return signsOf(JSON.parse(answer));
      } catch (err) {
         console.warn('changed numbers: not read', err instanceof Error ? err.message.slice(0, 160) : err);
         return null;
      }
   };

/** Starts the detail of our own find: the AI opinion does not hear of it, because what that asks goes to the borrower (flagsForOpinion). */
export const NUMBERS_MARK = 'A number looks changed: ';
export type NumbersLook = { signs: NumberSign[]; /** Places of the photos without an answer. */ open: number[] };
/** Every picture; one with a sure sign is read twice. Never throws. */
export const lookForChanged = async (photos: readonly WordsPhoto[], read: ReadSigns, time: LookTime): Promise<NumbersLook> => {
   const open: number[] = photos.flatMap((_p, i) => (i >= LOOK_MAX_PHOTOS ? [i] : []));
   const found = await sideBySide(photos.slice(0, LOOK_MAX_PHOTOS), LOOK_SIDE_BY_SIDE, async (photo, i) => {
      const ask = () => askAgain((ms) => read(photo, ms), READ_MS, time);
      const first = await ask();
      if (first && !sureSigns(first).length) return [];
      const second = first && (await ask());
      if (first && second) return inBothReads(first, second);
      open.push(i);
      return [];
   });
   return { signs: found.flat(), open: open.sort((a, b) => a - b) };
};
/** The orange flag of a find, or null. Pure. */
export const changedFlag = (signs: readonly NumberSign[]): { code: string; severity: 'orange'; detail: string } | null =>
   signs.length
      ? {
           code: 'visual_anomaly',
           severity: 'orange',
           detail: `${NUMBERS_MARK}${signs.slice(0, 4).map((s) => `${s.number}${s.where && s.where !== s.number ? ` (${s.where})` : ''}: ${s.how.replace(/\.$/, '')}`).join('; ')}${signs.length > 4 ? `; and ${signs.length - 4} more` : ''}. Open the picture and look there.`
        }
      : null;
/** No key = every picture open. Never throws. `ms` = how long all of it may take. */
export const numbersLook = async (photos: readonly WordsPhoto[], keyOf: () => Promise<string | null>, ms = 85_000): Promise<NumbersLook> => {
   const until = Date.now() + ms;
   const key = photos.length ? await keyOf().catch(() => null) : null;
   return key ? await lookForChanged(photos, readSignsWith(key), { until }) : { signs: [], open: photos.map((_p, i) => i) };
};

type Out = { status: number; ok: boolean } & Record<string, unknown>;
export type DryPictures = (svc: SupabaseClient, input: unknown) => Promise<{ photos: WordsPhoto[]; of: Record<string, unknown> } | { status: number; ok: boolean; error?: string }>;
/**
 * {"numbers_look_dry": {"id" | "files", "reads"?: 2 to 3, "system"?, "level"?: low|medium|high, "sharp"?: high|ultra}}: what the look says about each
 * picture, each read apart, and whether it would be a find. With other words or settings to try them before they are in the code. Saves, posts and
 * sends nothing.
 */
export async function numbersLookDry(svc: SupabaseClient, input: unknown, pictures: DryPictures, keyOf: () => Promise<string | null>): Promise<Out> {
   const asked = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
   const reads = asked.reads === undefined ? 2 : Number(asked.reads);
   if (![2, 3].includes(reads)) return { status: 400, ok: false, error: 'reads: 2 or 3' };
   if (asked.level !== undefined && !['low', 'medium', 'high'].includes(String(asked.level))) return { status: 400, ok: false, error: 'level: low, medium or high' };
   if (asked.sharp !== undefined && !['high', 'ultra'].includes(String(asked.sharp))) return { status: 400, ok: false, error: 'sharp: high or ultra' };
   if (asked.system !== undefined && (typeof asked.system !== 'string' || asked.system.length > 12_000)) return { status: 400, ok: false, error: 'system: up to 12000 letters' };
   const got = await pictures(svc, asked);
   if (!('photos' in got)) return got;
   const key = await keyOf().catch(() => null);
   if (!key) return { status: 500, ok: false, error: 'no Gemini key' };
   const how: NumbersHow = { system: asked.system as string | undefined, level: asked.level as NumbersHow['level'], sharp: asked.sharp as NumbersHow['sharp'] };
   const read = readSignsWith(key, how);
   const began = Date.now();
   const each = await sideBySide(got.photos.slice(0, LOOK_MAX_PHOTOS), 6, async (photo) => {
      const out: Array<{ ms: number; signs: NumberSign[] | null }> = [];
      for (let i = 0; i < reads; i++) {
         const at = Date.now();
         // The call itself is stopped at 150 s.
         const left = began + 130_000 - at;
         out.push({ signs: left > 8_000 ? await read(photo, Math.min(READ_MS, left)) : null, ms: Date.now() - at });
      }
      const [a, b] = [out[0].signs, out[1].signs];
      return { reads: out, find: a && b ? inBothReads(a, b).length > 0 : a && !sureSigns(a).length ? false : null };
   });
   return { status: 200, ok: true, ...got.of, pictures: each.length, find: each.some((e) => e.find === true), no_answer: each.filter((e) => e.find === null).length, seconds: Math.round((Date.now() - began) / 1000), each };
}
