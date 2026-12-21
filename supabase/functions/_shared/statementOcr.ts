// DeepSeek's text reader (https://api-docs.deepseek.com/guides/ocr), a separate service from the DeepSeek chat model.
// It copies the words off one picture and gives no rows. Live in one place: the backup reader for gambling photos
// (gamblingBackupRead.ts). The other use is a test (Admin → Test lab → "Statement photo reader", statementPhotoRead.ts),
// which returns the text exactly as read: nothing here guesses rows from it.
//
//   POST /v1/tools/ocr, multipart, exactly two fields (any other is refused): file, purpose.
//   The answer is one json object, after blank lines sent to keep the call open. A read that fails part way is still
//   HTTP 200 with an "error" inside. finish_reason "length" = cut off, not misread.
//   $0.225 per 1,000 pages read, whatever the tokens. Not written to ai_usage, whose prices are per token.
import type { TryResult } from './statementCalls.ts';

export const OCR_URL = 'https://api.deepseek.com/v1/tools/ocr';
export const OCR_MODEL = 'deepseek-ocr';
export const OCR_USD_PER_PAGE = 0.225 / 1000;
/** DeepSeek keeps reading (and bills) after we hang up, so one try gets nearly the whole run. */
export const OCR_TIMEOUT_MS = 125_000;
export type OcrPurpose = 'text_recognition' | 'rich_layout_recognition';

type OcrAnswer = {
   error?: { message?: string } | string;
   page_count?: number;
   pages?: Array<{ text?: string; finish_reason?: string }>;
   usage?: { input_tokens?: number; output_tokens?: number };
};

/** The text and the number of pages billed, from a usable answer's `raw`. Pure. */
export const ocrText = (raw: Record<string, unknown> | null): { text: string; pages: number } => {
   const a = (raw ?? {}) as OcrAnswer;
   const pages = a.pages ?? [];
   return { text: pages.map((p) => p.text ?? '').join('\n'), pages: a.page_count ?? pages.length };
};

/** One try. Throws only when fetch itself does (timeout, network). */
export const ocrTry = async (
   key: string,
   file: { name: string; mime: string; bytes: Uint8Array<ArrayBuffer> },
   purpose: OcrPurpose,
   signal: AbortSignal,
   fetchImpl: typeof fetch = fetch
): Promise<TryResult> => {
   const form = new FormData();
   form.set('purpose', purpose);
   form.set('file', new Blob([file.bytes], { type: file.mime }), file.name);
   const res = await fetchImpl(OCR_URL, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal });
   const fail = { status: res.status, raw: null, input: 0, output: 0, finish: null, cutOff: false };
   const body = await res.text();
   if (!res.ok) return { ...fail, error: `deepseek text reader ${res.status}: ${body.trim().slice(0, 400)}` };
   let json: OcrAnswer;
   try {
      json = JSON.parse(body) as OcrAnswer;
   } catch {
      return { ...fail, error: 'deepseek text reader: the answer is not json' };
   }
   const billed = { ...fail, input: json.usage?.input_tokens ?? 0, output: json.usage?.output_tokens ?? 0 };
   if (json.error) {
      const why = typeof json.error === 'string' ? json.error : (json.error.message ?? 'unknown error');
      return { ...billed, error: `deepseek text reader: ${why.slice(0, 400)}` };
   }
   if (!json.pages?.length) return { ...billed, error: 'deepseek text reader gave no page' };
   const cutOff = json.pages.some((p) => p.finish_reason === 'length');
   // Cut off: the text so far is still returned (it is text, not half a json), and the run says it was cut off.
   return {
      ...billed,
      raw: json as Record<string, unknown>,
      finish: cutOff ? 'length' : (json.pages[0].finish_reason ?? null),
      cutOff,
      error: null
   };
};
