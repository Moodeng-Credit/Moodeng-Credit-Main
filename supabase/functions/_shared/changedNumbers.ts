// A changed number must not depend on which reader got the paper (2026-12-31). Our usual Gemini read of a paper copies rows, and in 119 papers it
// reported not one number that looks changed; a made-up statement with digits out of line was approved by itself. So a send that is about to get an
// automatic yes, and whose pictures Claude's batch did not read, gets this one look with this one question.
//
//   switch    telegram_bot_settings.changed_numbers = 'on'. Anything else, or no row = the look is never made. OFF, and it stays off for now: pictures read
//             by the backup reader get no automatic yes at all (backup_reader_only, notLooked.ts), and that covers what this look was made for.
//   a find    must be seen by two reads. Orange "visual_anomaly" with the place and the sign named: no automatic yes, a person looks. The
//             borrower is told nothing. Never a no.
//   no answer NUMBERS_UNCHECKED_FLAG: not checked is not clean (notLooked.ts). The later look asks again, and the yes comes back (yesAgain.ts).
//   try it    a made-up paper: kyc-cross-check {"paper_try": {files, door, paper, "numbers_look": {"reads": 3}}}. A real one we have:
//             {"numbers_look_dry": {"id": "<income document>", "reads": 3}}. Both take other words and settings (numbersTry). Nothing is saved.
//
// What it can and can't see (tried 2026-12-31): digits out of line or squeezed together, yes. ONE amount in another font, no: a made-up paper with
// exactly that gave no sign in any read, and "high" thinking took too long to answer. So "nothing found" never means that no number was changed.
// A number that is covered is not a sign either: people cover their balance on purpose, and hidden or cut-off amounts have their own checks.
//
// Not its job: words on the paper (samplePaper.ts, garbledWords.ts), and sums. Whether a balance follows is worked out in code from the rows
// (incomeDocChecks.balanceFlags), for every reader; asked to add up, the AI makes up its own.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { geminiTokens, logAiUsage } from './aiUsage.ts';
import { dayIn } from './balanceOrder.ts';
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
- a number that covers a line of the table, or part of another number
- a number that is sharper or more blurred than everything around it

This is NOT a sign, never report it: a number that somebody covered, crossed out or made black, and a box, patch or other colour over or behind a number; a whole column, a heading, a total or a net pay line that is bold or larger by design; colours an app uses for money in and out; a crooked, folded, dark or blurred photo where everything is affected alike; compression noise around all text; handwriting; numbers that are cut off at the edge of the picture; a sum or a balance that does not add up; a name, a date or a word you find odd.

Report only what you can point at: the row or label it stands in, the number exactly as printed, and what is different from which neighbour. When you are not certain, set "sure" to false. Most papers have nothing: then "signs" is [].

Reply with JSON only: {"signs":[{"where":"the row or label, as printed","number":"as printed","what":"lower | font | size | thickness | gap | touches | sharpness","how":"one short sentence: what is different, and from which number next to it","sure":true}]}`;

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
/** Covered is not changed: said by its name, or in its words. */
const covered = (s: NumberSign): boolean => /patch|cover|box|background/i.test(s.what) || /\b(patch|box|rectang\w*)\b|\bcover(s|ed|ing)? (the|this|part of the) (number|amount|balance)|blacked out|crossed out/i.test(s.how);
/** Only what it is sure of, and can point at: with a digit in it, and not covered. Pure. */
export const sureSigns = (signs: readonly NumberSign[]): NumberSign[] => signs.filter((s) => s.sure && /\d/.test(s.number) && !covered(s));
const digits = (s: string) => s.replace(/\D/g, '');
/** The day and the time of its row, however it is written ("Nov 30, 2026 2:31 PM, Credit"), or null: a day alone has many rows. */
const rowOf = (s: NumberSign): string | null => {
   const day = dayIn(s.where) ?? /\b([A-Z][a-z]{2})[a-z]*\.? \d{1,2}\b/.exec(s.where)?.[0].toLowerCase();
   const time = /\b(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?/i.exec(s.where);
   return day && time ? `${day} ${Number(time[1])}:${time[2]}${(time[3] ?? '').toLowerCase()}` : null;
};
/**
 * The two reads of one picture, together: the numbers both name, or two numbers of one row (its amount in one read, its balance in the other). A picture with many changed numbers may give each read a different part of them:
 * three or more in both reads is one find too, though none is the same. Pure.
 */
export const inBothReads = (a: readonly NumberSign[], b: readonly NumberSign[]): NumberSign[] => {
   const [x, y] = [sureSigns(a), sureSigns(b)];
   const same = x.filter((s) => y.some((t) => digits(t.number) === digits(s.number) || (rowOf(s) !== null && rowOf(s) === rowOf(t))));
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

/** `how` of a try: other instructions or settings than the ones in the code, and how many reads of each picture. */
export type NumbersTry = NumbersHow & { reads: number };
/** {"reads"?: 2 to 5, "system"?, "level"?: low|medium|high, "sharp"?: high|ultra}, or what is wrong with it. Pure. */
export const numbersTry = (raw: unknown): NumbersTry | string => {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'takes an object';
   const b = raw as Record<string, unknown>;
   const odd = Object.keys(b).filter((k) => !['reads', 'system', 'level', 'sharp'].includes(k));
   if (odd.length) return `not known: ${odd.slice(0, 5).join(', ')}`;
   const reads = b.reads === undefined ? 2 : b.reads;
   if (typeof reads !== 'number' || !Number.isInteger(reads) || reads < 2 || reads > 5) return 'reads: 2 to 5';
   if (b.level !== undefined && !['low', 'medium', 'high'].includes(String(b.level))) return 'level: low, medium or high';
   if (b.sharp !== undefined && !['high', 'ultra'].includes(String(b.sharp))) return 'sharp: high or ultra';
   if (b.system !== undefined && (typeof b.system !== 'string' || !b.system.trim() || b.system.length > 12_000)) return 'system: up to 12000 letters';
   return { reads, system: b.system as string | undefined, level: b.level as NumbersHow['level'], sharp: b.sharp as NumbersHow['sharp'] };
};
/**
 * What the look says about each picture, every read apart. `find` = what the first two reads together come to, as on live; `pairs` = the same for each
 * two of the reads, so three reads are three tries. null = no answer. Saves, posts and sends nothing.
 */
export async function tryNumbers(photos: readonly WordsPhoto[], how: NumbersTry, keyOf: () => Promise<string | null>, ms = 125_000) {
   if (!photos.length) return { ok: true, pictures: 0, find: false, note: 'no picture in it (a PDF with text): this look has nothing to do' };
   const key = await keyOf().catch(() => null);
   if (!key) return { ok: false, error: 'no Gemini key' };
   const read = readSignsWith(key, how);
   const began = Date.now();
   const two = (a: NumberSign[] | null, b: NumberSign[] | null) => (a && b ? inBothReads(a, b).length > 0 : null);
   const each = await sideBySide(photos.slice(0, LOOK_MAX_PHOTOS), 6, async (photo) => {
      const reads = await Promise.all(
         Array.from({ length: how.reads }, async () => {
            const at = Date.now();
            const left = began + ms - at;
            return { signs: left > 5_000 ? await read(photo, Math.min(READ_MS, left)) : null, ms: Date.now() - at };
         })
      );
      const signs = reads.map((r) => r.signs);
      return { find: two(signs[0], signs[1]), pairs: signs.flatMap((a, i) => signs.slice(i + 1).map((b) => two(a, b))), sure: signs.map((s) => s && sureSigns(s).length), reads };
   });
   return {
      ok: true,
      how: { reads: how.reads, level: how.level ?? 'medium', sharp: how.sharp ?? 'ultra', own_words: how.system !== undefined },
      pictures: each.length,
      find: each.some((e) => e.find === true),
      pairs: each[0].pairs.map((_p, i) => (each.some((e) => e.pairs[i] === true) ? true : each.some((e) => e.pairs[i] === null) ? null : false)),
      no_answer: each.reduce((n, e) => n + e.sure.filter((x) => x === null).length, 0),
      seconds: Math.round((Date.now() - began) / 1000),
      each
   };
}

type Out = { status: number; ok: boolean } & Record<string, unknown>;
export type DryPictures = (svc: SupabaseClient, id: string) => Promise<{ photos: WordsPhoto[]; of: Record<string, unknown> } | { status: number; ok: boolean; error?: string }>;
/** {"numbers_look_dry": {"id": "<income document>", ...the same settings}}: a real paper we have. Given files go through the try door (paperTry.ts "numbers_look"). */
export async function numbersLookDry(svc: SupabaseClient, input: unknown, pictures: DryPictures, keyOf: () => Promise<string | null>): Promise<Out> {
   const { id, ...rest } = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
   const how = numbersTry(rest);
   if (typeof how === 'string') return { status: 400, ok: false, error: how };
   const got = await pictures(svc, String(id ?? ''));
   if (!('photos' in got)) return got;
   const said = await tryNumbers(got.photos, how, keyOf);
   return { status: said.ok ? 200 : 500, ...got.of, ...said };
}
