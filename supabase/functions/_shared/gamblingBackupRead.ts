// The backup reader for gambling photos: the reading. What it is for, what it may never do and the words for it:
// gamblingBackup.ts. Who gets it and when: gamblingRetry.ts (pre-screening), and photoBackup below for the 30-day money
// history (statementRead.ts) and proof of income (incomeDocs.ts).
//
// DeepSeek's text reader (statementOcr.ts) copies the words off one photo; code then looks for the names on the team's
// list. On 2026-12-17 it caught all 7 known gamblers in our benchmark and flagged none of the 13 clean people, for about
// 1 US cent in all (gamblingBenchText.ts runs the same code).
//
// One photo at a time: DeepSeek allows about 15 reads at once on the key that also reads income papers, and those come
// first. Everything shares one deadline, because the call is stopped at 150 s: a photo with no time left stays unread.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type CallOptions, callWithRetries } from './statementCalls.ts';
import { type GamblingFile, gamblingInLines, hasPdfText, pdfLines, type PhotoCheck, scanPages } from './statementGambling.ts';
import { OCR_USD_PER_PAGE, type OcrPurpose, ocrText, ocrTry } from './statementOcr.ts';

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const plain = (s: string) =>
   s
      .replace(/<[^>]*>/g, ' ')
      .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (_, e: string) => ENTITIES[e.toLowerCase()] ?? ' ')
      .replace(/&#(\d{1,6});/g, (_, n: string) => (Number(n) <= 0x10ffff ? String.fromCodePoint(Number(n)) : ' '))
      // The layout mode's own marks: "text [[27,374,998,667]] ".
      .replace(/\b[a-z_]+ \[\[[\d,\s]+\]\]/g, ' ')
      // Words the reader ran together: "PurchasedOKBET" is "Purchased OKBET" (a name is only found as whole words).
      .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim();

/**
 * The reader's text → lines to search. A table arrives as html on ONE line: each of its rows becomes one line (the
 * cells with spaces between), or the matcher would only see the first 160 letters of the whole table. Pure.
 */
export const textLines = (text: string): string[] =>
   text
      .replace(/<\/(?:tr|table|caption|p|div|li|h[1-6])\s*>|<br\s*\/?>/gi, '\n')
      .split('\n')
      .map(plain)
      .filter(Boolean);

export type PhotoReader = { key: string; deadline: number; purpose?: OcrPurpose; fetchImpl?: typeof fetch; calls?: Partial<CallOptions> };
/** `error` = it was not read in full; `lines` then holds what was seen anyway. `again` = it took the other mode too. */
export type PhotoText = { lines: string[]; pages: number; again: boolean; error: string | null };

/**
 * One photo. A read that is cut off (it got stuck repeating itself), empty or failed is done once more in the other
 * mode; if that breaks too, what both did see is given back. Never throws.
 */
export async function readPhotoText(f: GamblingFile, o: PhotoReader): Promise<PhotoText> {
   const purpose = o.purpose ?? 'text_recognition';
   const once = async (mode: OcrPurpose) => {
      const r = await callWithRetries(
         (signal) =>
            ocrTry(
               o.key,
               { name: f.name, mime: f.mime, bytes: new Uint8Array(f.bytes) as Uint8Array<ArrayBuffer> },
               mode,
               signal,
               o.fetchImpl ?? fetch
            ),
         { ...o.calls, deadline: o.deadline }
      );
      const t = ocrText(r.raw);
      const lines = textLines(t.text);
      return {
         lines,
         pages: t.pages,
         error: r.error?.slice(0, 160) ?? (r.cut_off ? 'the text was cut off' : lines.length ? null : 'no text came back')
      };
   };
   const first = await once(purpose);
   if (!first.error) return { ...first, again: false };
   const second = await once(purpose === 'text_recognition' ? 'rich_layout_recognition' : 'text_recognition');
   return {
      lines: [...(second.error ? first.lines : []), ...second.lines],
      pages: first.pages + second.pages,
      again: true,
      error: second.error ? `${first.error}, then ${second.error}` : null
   };
}

/** `more` = a scan has pages that can't be taken out, or too many: then it is never "read in full". */
export type PhotoSet = { photos: GamblingFile[]; more: boolean };
/** The photos among one part's files: images and the pages of scanned PDFs. A PDF with text was searched in code already. */
export async function photosIn(files: readonly GamblingFile[], passwords?: Record<string, string> | null): Promise<PhotoSet> {
   const out: PhotoSet = { photos: [], more: false };
   for (const f of files) {
      if (f.mime !== 'application/pdf' && !/\.pdf$/i.test(f.name)) {
         out.photos.push(f);
         continue;
      }
      const text = await pdfLines(f.bytes, passwords?.[f.name] ?? null);
      if (!text || hasPdfText(text)) continue;
      const scan = scanPages(f);
      out.photos.push(...scan.pages);
      if (scan.more || !scan.pages.length) out.more = true;
   }
   return out;
}

/** One part: 'history' (all its photos together) or one file. `load` gives its photos. */
export type BackupJob = { part: string; load: () => Promise<PhotoSet> };
export type BackupRun = {
   /** Only the parts that were started. ok = every photo in it was read. */
   parts: Record<string, { ok: boolean; names: string[] }>;
   photos: number;
   read: number;
   /** Pages paid for (a photo read twice is two). */
   pages: number;
   usd: number;
   ms: number;
   /** Why a photo was not read, for the log. */
   errors: string[];
};

/** Under this there is no time for another photo (callWithRetries would not start it). */
const MIN_LEFT_MS = 12_000;
/** The parts one after the other, photo by photo. Never throws. */
export async function runBackup(
   jobs: readonly BackupJob[],
   o: PhotoReader & { merchants: readonly string[]; ownNames: readonly string[] }
): Promise<BackupRun> {
   const started = Date.now();
   const out: BackupRun = { parts: {}, photos: 0, read: 0, pages: 0, usd: 0, ms: 0, errors: [] };
   for (const job of jobs) {
      if (o.deadline - Date.now() < MIN_LEFT_MS) break;
      const lines: string[] = [];
      let ok = false;
      try {
         const { photos, more } = await job.load();
         out.photos += photos.length;
         let read = 0;
         if (!photos.length || more) out.errors.push(photos.length ? 'a scan has more pages than we read' : 'no photo to read');
         for (const f of photos) {
            const r = await readPhotoText(f, o);
            out.pages += r.pages;
            lines.push(...r.lines);
            if (r.error) out.errors.push(r.error);
            else read += 1;
         }
         out.read += read;
         ok = !more && photos.length > 0 && read === photos.length;
      } catch (err) {
         out.errors.push(err instanceof Error ? err.message.slice(0, 160) : String(err));
      }
      out.parts[job.part] = { ok, names: [...new Set(gamblingInLines(lines, o.merchants, o.ownNames).map((h) => h.name))] };
   }
   out.usd = Math.round(out.pages * OCR_USD_PER_PAGE * 1e6) / 1e6;
   out.ms = Date.now() - started;
   out.errors = [...new Set(out.errors)].slice(0, 5);
   return out;
}

/** The off switch: telegram_bot_settings.gambling_backup_reader = off. Not set = on; can't be read = not this time. */
export async function backupReaderOn(svc: SupabaseClient): Promise<boolean> {
   if (!Deno.env.get('DEEPSEEK_API_KEY')) return false;
   const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', 'gambling_backup_reader').maybeSingle();
   return !error && (data as { value?: string | null } | null)?.value?.trim().toLowerCase() !== 'off';
}

/** The longest one photo may take. */
export const BACKUP_READ_MS = 45_000;
/**
 * The whole photo check of one upload, Gemini and this one together: what Gemini's two tries could already take (45 s and
 * 27 s). So an upload never waits longer than before, and after a Gemini that hung there is no time left for this one.
 */
export const PHOTO_BACKUP_MS = 72_000;

export type BackupFiles = {
   files: readonly GamblingFile[];
   passwords?: Record<string, string> | null;
   merchants: readonly string[];
   ownNames?: ReadonlyArray<string | null | undefined>;
};
/**
 * For one upload of a money history or a proof of income: gives a function that takes Gemini's photo check and adds
 * `backup`, what this reader saw on the photos Gemini could not read. Every photo read by Gemini → the check as it was,
 * and nothing is asked of DeepSeek. `ok`, `listed` and `ai` are never touched: what is found here is for the team to look
 * at, it never turns anyone down and never counts as checked. Never throws.
 *
 * Make ONE for an upload: its files are checked side by side, and their photos still go one at a time, to one deadline.
 */
export const photoBackup = (
   svc: SupabaseClient,
   source: 'statement' | 'income',
   o: { ms?: number; fetchImpl?: typeof fetch; calls?: Partial<CallOptions> } = {}
) => {
   const deadline = Date.now() + (o.ms ?? PHOTO_BACKUP_MS);
   let on: Promise<boolean> | null = null;
   let queue: Promise<unknown> = Promise.resolve();
   const read = async (c: PhotoCheck, b: BackupFiles): Promise<PhotoCheck> => {
      const key = Deno.env.get('DEEPSEEK_API_KEY');
      const { names, only } = c.unread ?? { names: [], only: false };
      if (!key || deadline - Date.now() < MIN_LEFT_MS || !(await (on ??= backupReaderOn(svc)))) return c;
      const { parts, errors, ...run } = await runBackup(
         [
            {
               part: 'photos',
               load: async () => {
                  const set = await photosIn(b.files, b.passwords);
                  const these = names ? set.photos.filter((f) => names.includes(f.name)) : set.photos;
                  return { photos: these.length ? these : set.photos, more: set.more };
               }
            }
         ],
         {
            key,
            deadline,
            merchants: b.merchants,
            ownNames: (b.ownNames ?? []).filter((n): n is string => typeof n === 'string' && n.trim().length > 0),
            fetchImpl: o.fetchImpl,
            calls: { callTimeoutMs: BACKUP_READ_MS, ...o.calls }
         }
      );
      const seen = parts.photos;
      // Its price is per page, not per token, so it is not in ai_usage: this line is where the cost is.
      console.log(JSON.stringify({ evt: 'gambling_backup', source, ...run, ok: Boolean(seen?.ok), found: seen?.names.length ?? 0, why: errors.join('; ').slice(0, 400) || null }));
      return seen ? { ...c, backup: { ok: seen.ok && only, names: seen.names } } : c;
   };
   return (check: PhotoCheck | null, b: BackupFiles): Promise<PhotoCheck | null> => {
      if (!check?.unread || check.ok) return Promise.resolve(check);
      const mine = queue.then(() => read(check, b)).catch((err) => {
         console.warn('gambling backup failed', source, err instanceof Error ? err.message.slice(0, 160) : 'failed');
         return check;
      });
      queue = mine;
      return mine;
   };
};
