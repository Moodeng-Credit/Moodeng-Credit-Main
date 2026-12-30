// A paper that says itself that it is not real (George, 2026-12-26: "add a rule if there are ai tool disclaimers in the
// evidence, reject auto"). AI tools print it on what they make: "SAMPLE PAYSLIP • NOT AN OFFICIAL PAYROLL DOCUMENT",
// "unofficial mockup created for layout purposes only", "Do not use as proof of income".
//
// Only words PRINTED on the paper count, never what an AI thinks of it:
//   photos     Gemini copies the printed lines, word for word. A find is read a second time, and both reads must show it.
//   PDFs       the text layer, as it is.
// What a line means is decided here, in code, against a short strict list. Honest papers say things that sound alike
// ("This is not an official receipt", "system generated, no signature required", "for reference purposes only", "not valid
// without signature"): none of them is on the list. One soft sign alone ("Sample payslip" left in a template's title) goes
// to a person. So does a payroll screen that calls itself unofficial. An "AI" stamp alone is not looked at here: photo enhancers put it on honest photos (George 2026-12-22).
//
// The same end for a photo whose file names ChatGPT next to the AI stamp (George, 2026-12-26: "that's an automatic denial").
// Read from the file, no AI. The borrower is never told what we look for.
//
// The same read also copies the addresses, the company and a PAID stamp (George, 2026-12-29: "clearly fake dates, and fake
// adresses"). They have keys of their own and never count for the no above: paperFake.ts decides what they mean, and all
// they do is a red line for a person.
//
//   switch   telegram_bot_settings.sample_papers = 'reject' | 'observe' (read and said, nothing done). Else nothing is read.
//   acting   samplePaperReject.ts
import { geminiTokens, logAiUsage } from './aiUsage.ts';
import { toBase64 } from './base64.ts';
import { fileMarkers } from './fileForensics.ts';
import type { WordsPhoto } from './garbledWords.ts';
import { GEMINI_MODEL, geminiFetch } from './geminiModel.ts';
import { MADE_WITH_CHATGPT, madeWithTool } from './paperChecks.ts';
import { afterSecondLook, type Printed, printedInText, toPrinted, worthSecondLook } from './paperFake.ts';

export const SAMPLE_PAPERS_KEY = 'sample_papers';
export type SampleMode = 'reject' | 'observe' | 'off';
export const sampleMode = (value: unknown): SampleMode => {
   const v = String(value ?? '').trim().toLowerCase();
   return v === 'reject' || v === 'observe' ? v : 'off';
};
export const sampleModeFrom = (rows: unknown): SampleMode =>
   sampleMode((Array.isArray(rows) ? (rows as Array<{ key?: unknown; value?: unknown }>) : []).find((r) => r?.key === SAMPLE_PAPERS_KEY)?.value);

/** Red: the paper says it is not real. */
export const SAMPLE_FLAG = 'sample_paper';
/** Orange: one soft sign, a person looks. */
export const SAMPLE_LOOK_FLAG = 'sample_paper_look';
/** Photos read per send. */
export const SAMPLE_MAX_PHOTOS = 12;

const PAY_PAPER = '(?:payslip|pay slip|pay stub|paystub|payroll|salary slip|certificate of employment|employment certificate|employment record|proof of income)';
/** On their own enough. */
const CLEAR: Record<string, RegExp> = {
   mockup: /\b(?:unofficial|sample|payslip|document|this is an?) (?:\w+ ){0,2}mock ?up\b|\bmock ?up (?:payslip|pay slip|document|created|made|generated|only|for)\b/,
   layout: /\bfor (?:\w+ (?:or |and )?){0,2}(?:layout|mock ?up|demonstration|demo)(?: (?:or |and )?\w+)? purposes?\b/,
   fictional: /\bfictional (?:payslip|pay slip|document|company|employer|employee)\b/,
   ai_made: new RegExp(`\\b(?:ai|chatgpt|gemini) generated (?:sample |mock |unofficial )?(?:document|mock ?up|${PAY_PAPER})\\b`)
};
/** One alone is for a person: a payroll app may say "not an official payslip" of its own screen. "Sample" and any other one count. */
const SOFT: Record<string, RegExp> = {
   sample: new RegExp(`\\b(?:sample|specimen|dummy|contoh) (?:(?:unofficial|only) )?(?:${PAY_PAPER}|slip gaji|document|bank statement|only)\\b|\\bsample unofficial\\b`),
   not_official: new RegExp(
      `\\b(?:(?:not an?|isn t an?) (?:official|real|genuine|actual|authentic)|unofficial) (?:\\w+ ){0,2}(?:${PAY_PAPER}|(?:payroll|employment) (?:document|record))\\b(?! (?:without|unless|until|if)\\b)`
   ),
   no_proof: /\b(?:do not use|not to be used|not for use|must not be used)(?: \w+){0,3} (?:as|for) (?:an? )?(?:official )?(?:proof|evidence) of (?:income|employment|salary)\b/,
   changed: /\b(?:company|employer|name|names|date|dates|amount|amounts|details)\b.{0,60}\b(?:changed|edited|replaced|modified) as (?:you )?requested\b/
};

const plain = (s: string): string =>
   s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
const hits = (list: Record<string, RegExp>, line: string) => Object.keys(list).filter((k) => list[k].test(line));

export type SampleSigns = { clear: string[]; soft: string[]; /** The printed lines that count, as they are on the paper. */ lines: string[] };
/** What a list of printed lines says. Pure. */
export const signsIn = (printed: readonly string[]): SampleSigns => {
   const out: SampleSigns = { clear: [], soft: [], lines: [] };
   for (const raw of printed) {
      const line = plain(raw);
      const [clear, soft] = [hits(CLEAR, line), hits(SOFT, line)];
      if (!clear.length && !soft.length) continue;
      out.clear.push(...clear);
      out.soft.push(...soft);
      out.lines.push(raw.replace(/\s+/g, ' ').trim().slice(0, 200));
   }
   return { clear: [...new Set(out.clear)], soft: [...new Set(out.soft)], lines: [...new Set(out.lines)] };
};
/** Only what both reads saw. Pure. */
export const inBoth = (a: SampleSigns, b: SampleSigns): SampleSigns => {
   const clear = a.clear.filter((k) => b.clear.includes(k));
   const soft = a.soft.filter((k) => b.soft.includes(k));
   return { clear, soft, lines: clear.length || soft.length ? a.lines : [] };
};
export type SampleFound = { level: 'fake' | 'look'; words: string[] };
/**
 * A photo whose file carries both the AI stamp and ChatGPT's name. Both, because a name alone can be there by chance and a
 * stamp alone can be a photo enhancer. Other makers stay with the team: Remini's stamp names Google. Pure.
 */
export const madeWithChatGpt = (photos: ReadonlyArray<Pick<WordsPhoto, 'bytes'>>): SampleFound | null =>
   photos.some((p) => {
      const m = fileMarkers(p.bytes);
      return m.aiLabel !== null && m.generator === 'OpenAI / ChatGPT';
   })
      ? { level: 'fake', words: [MADE_WITH_CHATGPT] }
      : null;
/** Pure. */
export const sampleOf = (s: SampleSigns): SampleFound | null =>
   s.clear.length || (s.soft.includes('sample') && s.soft.length >= 2) ? { level: 'fake', words: s.lines } : s.soft.length ? { level: 'look', words: s.lines } : null;

const quoted = (f: SampleFound) =>
   f.words
      .slice(0, 3)
      .map((w) => `“${w.length > 110 ? `${w.slice(0, 109).trimEnd()}…` : w}”`)
      .join(', ');
/** For the team: what is printed on it. Never shown to the borrower. Pure. */
export const sampleWords = (f: SampleFound): string =>
   madeWithTool(f.words) ? `The photo file itself says it was made with ${madeWithTool(f.words)}.` : f.level === 'fake' ? `The paper itself says it is not real. Printed on it: ${quoted(f)}.` : `The paper may be a sample. Printed on it: ${quoted(f)}. Please look at it.`;
export const sampleFlag = (f: SampleFound): { code: string; severity: 'red' | 'orange'; detail: string } =>
   f.level === 'fake' ? { code: SAMPLE_FLAG, severity: 'red', detail: sampleWords(f) } : { code: SAMPLE_LOOK_FLAG, severity: 'orange', detail: sampleWords(f) };

const SYSTEM = `You copy printed text from photos of papers (payslips, letters, statements, receipts, app screens). You do not judge the paper.

List "lines": every line PRINTED on the paper that says something about the paper itself: that it is a sample, specimen, mockup, template, demo, unofficial, not official, not real, made for layout or reference, generated or edited by a tool, changed on request, or what it may or may not be used for. Titles, watermarks, stamps, small print and footers all count.
Copy each line whole and word for word, exactly as printed. Never describe the paper, never add a word that is not printed, never say what you think of it. Leave out handwriting and words you cannot read. Most papers have none: then the list is empty.

Next to that, for every paper:
"addresses": each postal address printed on it (of the employer, the company, the shop, the bank, the customer), whole and word for word, one text each, at most 6. Not an email or a website.
"company": the name of the employer, company or shop that gave out the paper, as printed. null when no name is printed.
"paid": only on a payslip or a payment receipt, and only when a stamp or mark says that this money WAS paid ("PAID", "Payment completed"): {"words":"the mark, word for word","date":"the pay or payment date printed on the paper, YYYY-MM-DD","printed":"that date exactly as it is printed"}. A label ("Paid to", "Date paid", "Net paid") is not such a mark. Never on a bill. Else null.
"name": the person this paper was made out to (the employee, customer or account holder), all parts of the name exactly as printed. null when none is printed.
"employee_no": the employee number or ID exactly as printed, only on a paper from an employer. Else null.

Reply with JSON only: {"lines":[""],"addresses":[""],"company":null,"paid":null,"name":null,"employee_no":null}`;

const READ_MS = 45_000;
/** One photo: the lines about the paper itself, and what else is printed on it. */
export type PrintRead = { lines: string[]; printed: Printed };
type ReadPrint = (photo: WordsPhoto) => Promise<PrintRead | null>;
/** One read by Gemini; null = no answer. Never throws. */
export const readLinesWith =
   (key: string): ReadPrint =>
   async (photo) => {
      try {
         const res = await geminiFetch(key, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(READ_MS),
            body: JSON.stringify({
               systemInstruction: { parts: [{ text: SYSTEM }] },
               contents: [
                  {
                     role: 'user',
                     parts: [
                        { inlineData: { mimeType: photo.mime, data: toBase64(photo.bytes) } },
                        { text: 'Copy the lines this paper prints about itself, then its addresses, company, paid mark and name. Reply in json.' }
                     ]
                  }
               ],
               generationConfig: {
                  responseMimeType: 'application/json',
                  temperature: 0,
                  maxOutputTokens: 3000,
                  thinkingConfig: { thinkingLevel: 'low' },
                  mediaResolution: 'MEDIA_RESOLUTION_HIGH'
               }
            })
         });
         if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text().catch(() => '')).slice(0, 120)}`);
         const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
         logAiUsage('sample_papers', GEMINI_MODEL, geminiTokens(json));
         const answer = (json.candidates?.[0]?.content?.parts ?? [])
            .filter((p) => !p.thought && typeof p.text === 'string')
            .map((p) => p.text)
            .join('');
         const raw = JSON.parse(answer) as { lines?: unknown };
         return { lines: Array.isArray(raw.lines) ? raw.lines.filter((l): l is string => typeof l === 'string').slice(0, 40) : [], printed: toPrinted(raw) };
      } catch (err) {
         console.warn('sample paper: not read', err instanceof Error ? err.message.slice(0, 160) : err);
         return null;
      }
   };

/** What the words on a send say: is it a sample, and what is printed on each photo and PDF (paperFake.ts). */
export type PaperPrint = {
   sample: SampleFound | null;
   printed: Printed[];
   /** The same for each photo that was looked at, and each PDF's text, so a find can be shown on its own file (fileChecks.ts). */
   photos?: Array<{ /** Its place in the send. */ file?: number; /** false = the reader gave no answer. */ read: boolean; sample: SampleFound | null; printed: Printed | null }>;
   texts?: Array<{ words: boolean; sample: SampleFound | null; printed: Printed }>;
};
/** A photo of a send, or one inside a PDF of it. `file` = which file of the send it is. */
export type PrintPhoto = WordsPhoto & { file?: number };
/**
 * One photo. A find is read a second time: a sample must be seen by both reads, and an example address the second read
 * does not see is left out. No answer the second time: the address stays, because all it does is ask a person to look.
 */
const lookAt = async (photo: PrintPhoto, read: ReadPrint): Promise<{ file?: number; read: boolean; sample: SampleFound | null; printed: Printed | null }> => {
   const first = await read(photo).catch(() => null);
   const on = { ...(photo.file === undefined ? {} : { file: photo.file }), read: first !== null };
   if (!first) return { ...on, sample: null, printed: null };
   const signs = signsIn(first.lines);
   const address = worthSecondLook(first.printed);
   if (!sampleOf(signs) && !address) return { ...on, sample: null, printed: first.printed };
   const second = await read(photo).catch(() => null);
   return {
      ...on,
      sample: sampleOf(signs) ? sampleOf(inBoth(signs, signsIn(second?.lines ?? []))) : null,
      printed: address && second ? afterSecondLook(first.printed, second.printed) : first.printed
   };
};
/** The worst find over all photos and PDF texts of a send, and what is printed on them. Never throws. */
export const readPrint = async (photos: readonly PrintPhoto[], texts: readonly string[], read: ReadPrint): Promise<PaperPrint> => {
   const seen = await Promise.all(photos.slice(0, SAMPLE_MAX_PHOTOS).map((photo) => lookAt(photo, read)));
   const inTexts = texts.map((t) => ({ words: t.trim().length > 0, sample: sampleOf(signsIn(t.split('\n'))), printed: printedInText(t) }));
   const found = [...inTexts, ...seen].map((s) => s.sample).filter((f): f is SampleFound => f !== null);
   return {
      sample: found.find((f) => f.level === 'fake') ?? found[0] ?? null,
      printed: [...inTexts.map((t) => t.printed), ...seen.flatMap((s) => s.printed ?? [])],
      photos: seen,
      texts: inTexts
   };
};

/** No key = the PDF texts only. Null = could not look at all. Never throws. */
export const sampleIn = async (photos: readonly PrintPhoto[], texts: readonly string[], keyOf: () => Promise<string | null>): Promise<PaperPrint | null> => {
   try {
      const made = madeWithChatGpt(photos);
      if (made) return { sample: made, printed: texts.map(printedInText) };
      const key = photos.length ? await keyOf().catch(() => null) : null;
      return await readPrint(key ? photos : [], texts, key ? readLinesWith(key) : () => Promise.resolve(null));
   } catch {
      return null;
   }
};
