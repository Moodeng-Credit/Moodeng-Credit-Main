// TEST ONLY: the gambling benchmark (statementGambling.ts → gamblingBench) with DeepSeek's text reader
// (statementOcr.ts) reading the photos instead of Gemini. George 2026-12-17: can a cheaper reader find the gamblers?
// The photo is read by the same code as the live backup reader (gamblingBackupRead.ts).
//
//   kyc-cross-check {"gambling_bench": true, "reader": "deepseek_ocr" | "deepseek_ocr_layout", "ids": [...]}
//
// Only people on telegram_bot_settings.gambling_benchmark. Writes nothing, and no live check uses this file.
// The text reader only copies words, so only names on the team's list can be found: the marks Gemini adds for sites
// that are not on the list do not exist here. A photo that gave no text was NOT read, which is never "clean".
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type PhotoReader, readPhotoText } from './gamblingBackupRead.ts';
import { ARM_BUDGET_MS } from './statementCalls.ts';
import {
   type BenchCase,
   cleanLine,
   type GamblingFile,
   gamblingInLines,
   hasPdfText,
   loadGamblingMerchants,
   pdfLines,
   scanPages
} from './statementGambling.ts';
import { OCR_TIMEOUT_MS, OCR_USD_PER_PAGE, type OcrPurpose } from './statementOcr.ts';

export const TEXT_READERS: Readonly<Record<string, OcrPurpose>> = {
   deepseek_ocr: 'text_recognition',
   deepseek_ocr_layout: 'rich_layout_recognition'
};

export type TextBenchResult = {
   id: string;
   expected: boolean;
   /** Files to read, and how many of them gave text. */
   files: number;
   read: number;
   /** Photos read a second time in the other mode, because the first read broke. */
   again: number;
   lines: number;
   found: number;
   names: string[];
   /** Up to 12 of the lines that matched, long numbers cut. */
   hits: string[];
   /** A known gambler with nothing found: what the reader saw, long numbers cut, to see why. */
   seen?: string[];
   /** Null = not every file was read and nothing was found, so it says nothing about this person. */
   ok: boolean | null;
   usd: number;
   error: string | null;
};

/** Caught / false alarms, counting only people whose files were read. Pure. */
export const textBenchScore = (rows: readonly Pick<TextBenchResult, 'id' | 'expected' | 'found' | 'ok'>[]) => {
   const told = rows.filter((r) => r.ok !== null);
   const pos = told.filter((r) => r.expected);
   const neg = told.filter((r) => !r.expected);
   const short = (list: typeof told) => list.map((r) => r.id.slice(0, 8));
   return {
      caught: `${pos.filter((r) => r.found > 0).length}/${pos.length}`,
      false_alarms: `${neg.filter((r) => r.found > 0).length}/${neg.length}`,
      missed: short(pos.filter((r) => !r.found)),
      wrongly_flagged: short(neg.filter((r) => r.found > 0)),
      not_read: short(rows.filter((r) => r.ok === null))
   };
};

type ReadDeps = Omit<PhotoReader, 'deadline' | 'purpose'> & { purpose: OcrPurpose; deadline?: number };

/** One person's files with the text reader. Never throws. */
export async function textBenchOne(
   c: BenchCase,
   files: readonly GamblingFile[],
   opts: ReadDeps & { merchants: readonly string[]; ownNames?: readonly string[] }
): Promise<TextBenchResult> {
   const own = (opts.ownNames ?? []).filter(Boolean);
   const lines: string[] = [];
   const photos: GamblingFile[] = [];
   const errors: string[] = [];
   let read = 0;
   for (const f of files) {
      if (f.mime !== 'application/pdf' && !/\.pdf$/i.test(f.name)) {
         photos.push(f);
         continue;
      }
      // A PDF with text is searched in code, as the live check does: no reader is called.
      const text = await pdfLines(f.bytes);
      if (text && hasPdfText(text)) {
         lines.push(...text);
         read += 1;
         continue;
      }
      const scan = text ? scanPages(f) : { pages: [], more: false };
      if (!scan.pages.length || scan.more) errors.push(text ? 'a scanned PDF was not fully read' : 'a PDF would not open');
      photos.push(...scan.pages);
   }
   const deadline = opts.deadline ?? Date.now() + ARM_BUDGET_MS;
   let pages = 0;
   const outcomes = await Promise.all(
      photos.map((f) =>
         readPhotoText(f, {
            key: opts.key,
            purpose: opts.purpose,
            fetchImpl: opts.fetchImpl,
            calls: { callTimeoutMs: OCR_TIMEOUT_MS, ...opts.calls },
            deadline
         })
      )
   );
   let again = 0;
   for (const o of outcomes) {
      pages += o.pages;
      lines.push(...o.lines);
      if (o.again) again += 1;
      if (o.error) errors.push(o.error);
      else read += 1;
   }
   const hits = gamblingInLines(lines, opts.merchants, own);
   const count = new Map<string, number>();
   for (const h of hits) count.set(h.name, (count.get(h.name) ?? 0) + 1);
   const total = read + errors.length;
   return {
      id: c.id,
      expected: c.gambling,
      files: total,
      read,
      again,
      lines: lines.length,
      found: hits.length,
      names: [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n, k]) => `${n} ×${k}`),
      hits: hits.slice(0, 12).map((h) => h.line),
      ...(c.gambling && !hits.length ? { seen: lines.map(cleanLine).filter(Boolean).slice(0, 250) } : {}),
      ok: hits.length ? c.gambling : errors.length || !total ? null : !c.gambling,
      usd: Math.round(pages * OCR_USD_PER_PAGE * 1e6) / 1e6,
      error: errors.length ? [...new Set(errors)].join('; ').slice(0, 400) : total ? null : 'no files'
   };
}

/** The benchmark's people (or the given ones of them), one after the other. */
export async function gamblingBenchText(svc: SupabaseClient, key: string | undefined, reader: string, onlyIds?: string[] | null) {
   const purpose = Object.hasOwn(TEXT_READERS, reader) ? TEXT_READERS[reader] : null;
   if (!purpose) return { error: `reader must be one of: ${Object.keys(TEXT_READERS).join(', ')}` };
   if (!key) return { error: 'DeepSeek key not set on the server' };
   const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'gambling_benchmark').maybeSingle();
   let cases: BenchCase[] = [];
   try {
      const raw = JSON.parse((setting as { value?: string | null } | null)?.value ?? '[]');
      cases = (Array.isArray(raw) ? raw : []).filter((c): c is BenchCase => typeof c?.id === 'string' && typeof c?.gambling === 'boolean');
   } catch {
      return { error: 'gambling_benchmark is not JSON' };
   }
   if (onlyIds) cases = cases.filter((c) => onlyIds.includes(c.id));
   const merchants = await loadGamblingMerchants(svc);
   const deadline = Date.now() + ARM_BUDGET_MS;
   const rows: TextBenchResult[] = [];
   for (const c of cases) {
      const { data: row } = await svc.from('pre_screenings').select('name, income_files').eq('id', c.id).maybeSingle();
      const r = row as { name?: string | null; income_files?: Array<{ path: string; name?: string; mime?: string }> | null } | null;
      const list = (r?.income_files ?? []).filter((f) => f?.path);
      const files = await Promise.all(
         list.map(async (f): Promise<GamblingFile | null> => {
            const d = await svc.storage.from('pre-screenings').download(f.path);
            if (d.error || !d.data) return null;
            return {
               name: f.name || f.path.split('/').pop() || 'file',
               mime: f.mime || d.data.type,
               bytes: new Uint8Array(await d.data.arrayBuffer())
            };
         })
      );
      const there = files.filter((f): f is GamblingFile => !!f);
      const one = await textBenchOne(c, there, { key, purpose, merchants, ownNames: [r?.name ?? ''], deadline });
      const gone = files.length - there.length;
      if (gone) {
         one.files += gone;
         one.error = [one.error, `${gone} file(s) could not be opened from storage`].filter(Boolean).join('; ');
         if (!one.found) one.ok = null;
      }
      rows.push(one);
   }
   return { reader, score: textBenchScore(rows), usd: Math.round(rows.reduce((s, x) => s + x.usd, 0) * 1e6) / 1e6, rows };
}
