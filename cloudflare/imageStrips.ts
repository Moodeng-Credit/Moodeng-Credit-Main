// The picture cutter: one statement screenshot → overlapping horizontal strips, each enlarged when asked, so the AI can
// read tiny print. The callers are Supabase functions (_shared/imageStrips.ts, _shared/agentSecondLook.ts): they get 2 s
// of processor time, too little to cut pictures themselves. Here Cloudflare Images does the picture work, outside our own
// processor time. It was a Vercel function until 2027-01-01; the address and the answers stayed the same.
//
//   POST /api/image-strips   header x-strips-key: <IMAGE_STRIPS_SECRET>
//   body  { mime, image (base64), bands, overlap, scale }
//   →     { strips: [{ mime, data (base64), top, height, width }], ms, quality, note }
//
// Closed by default: no Worker secret IMAGE_STRIPS_SECRET → 503; wrong or missing key → 401. Server to server only.
// Stores nothing and logs nothing about the picture.
import { Buffer } from 'node:buffer';
import { createHash, timingSafeEqual } from 'node:crypto';

import { BAND_COUNT, BAND_JPEG_QUALITY, BAND_OVERLAP, bandBoxes } from '../supabase/functions/_shared/bandBoxes.ts';

type Transform =
   | { trim: { mode: 'area'; left: number; top: number; width: number; height: number } }
   | { width: number; height: number; fit: 'squeeze' };
type Picture = {
   transform: (how: Transform) => Picture;
   output: (as: { format: 'image/jpeg'; quality: number }) => Promise<{ response: () => Response }>;
};
/** The part of Cloudflare's Images binding that is used here. */
export type ImagesBinding = {
   info: (stream: ReadableStream<Uint8Array>) => Promise<{ format: string; width?: number; height?: number }>;
   input: (stream: ReadableStream<Uint8Array>) => Picture;
};
export type StripsEnv = { IMAGES: ImagesBinding; IMAGE_STRIPS_SECRET?: string };

export const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
// The limit was Vercel's. It stays because this is the size of answer the callers are known to handle.
export const MAX_RESPONSE_BYTES = 4_300_000;
const QUALITY_STEPS = [BAND_JPEG_QUALITY, 85, 78, 70, 60];
const MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
// What the bytes really are (Cloudflare's answer), whatever type the caller claimed.
const FORMATS = new Set(['jpeg', 'png', 'webp']);
const MAX_INPUT_PIXELS = 40_000_000;

type Strip = { mime: 'image/jpeg'; data: string; top: number; height: number; width: number };
type CutResult = { strips: Strip[]; ms: number; quality: number; note: string | null };
type CutOptions = { bands?: number; overlap?: number; scale?: 1 | 2 };

/** The key check: constant time, and closed when the secret isn't set. Pure. */
export const checkStripsKey = (
   presented: string | null | undefined,
   secret: string | undefined
): { status: 401 | 503; error: string } | null => {
   const expected = (secret ?? '').trim();
   if (!expected) return { status: 503, error: 'not set up' };
   const given = (presented ?? '').trim();
   const a = createHash('sha256').update(given).digest();
   const b = createHash('sha256').update(expected).digest();
   return given && timingSafeEqual(a, b) ? null : { status: 401, error: 'unauthorized' };
};

/** The request's fields, checked: what to cut and how, or what is wrong with it. Pure. */
export const checkStripsInput = (body: unknown): { image: string; bands: number; overlap: number; scale: 1 | 2 } | { error: string } => {
   const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
   if (typeof b.mime !== 'string' || !MIMES.has(b.mime)) return { error: 'mime must be image/jpeg, image/png or image/webp' };
   if (typeof b.image !== 'string' || !b.image) return { error: 'image (base64) missing' };
   const bands = b.bands === undefined ? BAND_COUNT : Number(b.bands);
   const overlap = b.overlap === undefined ? BAND_OVERLAP : Number(b.overlap);
   const scale = b.scale === undefined ? 1 : Number(b.scale);
   if (!Number.isInteger(bands) || bands < 1 || bands > 8) return { error: 'bands must be 1 to 8' };
   if (!Number.isFinite(overlap) || overlap < 0 || overlap > 0.5) return { error: 'overlap must be 0 to 0.5' };
   if (scale !== 1 && scale !== 2) return { error: 'scale must be 1 or 2' };
   return { image: b.image, bands, overlap, scale };
};

/**
 * One picture → strips, as JPEG. The quality steps down only when the answer would pass MAX_RESPONSE_BYTES (and `note`
 * says so). Throws a plain message for a picture that can't be cut.
 */
export const cutStrips = async (images: ImagesBinding, bytes: Uint8Array<ArrayBuffer>, opts: CutOptions = {}): Promise<CutResult> => {
   const t0 = performance.now();
   // Every look at the picture uses up its stream, so each gets its own.
   const picture = () => new Blob([bytes]).stream();
   const info = await images.info(picture());
   if (!FORMATS.has(info.format.replace(/^image\//, ''))) throw new Error('only JPEG, PNG or WebP pictures');
   const { width, height } = info;
   if (!width || !height) throw new Error('can’t read the picture size');
   if (width * height > MAX_INPUT_PIXELS) throw new Error('the picture is over 40 million pixels');

   const scale = opts.scale ?? 1;
   const boxes = bandBoxes(height, opts.bands, opts.overlap);
   for (const quality of QUALITY_STEPS) {
      const strips: Strip[] = [];
      for (const box of boxes) {
         let part = images.input(picture()).transform({ trim: { mode: 'area', left: 0, top: box.top, width, height: box.height } });
         // Plain resampling to exactly twice the size. NEVER add Cloudflare's `upscale` option or any other AI enhancement:
         // an AI that sharpens can invent digits, and this cutter exists so that a reader does not invent payments.
         if (scale === 2) part = part.transform({ width: width * 2, height: box.height * 2, fit: 'squeeze' });
         const cut = (await part.output({ format: 'image/jpeg', quality })).response();
         strips.push({
            mime: 'image/jpeg',
            data: Buffer.from(await cut.arrayBuffer()).toString('base64'),
            top: box.top,
            height: box.height * scale,
            width: width * scale
         });
      }
      if (strips.reduce((n, s) => n + s.data.length + 120, 0) <= MAX_RESPONSE_BYTES) {
         const note = quality === BAND_JPEG_QUALITY ? null : `JPEG quality stepped down to ${quality} to keep the answer under 4.3 MB`;
         return { strips, ms: Math.round(performance.now() - t0), quality, note };
      }
   }
   throw new Error('the strips are too big to send back even at low quality; send a smaller picture');
};

/** The body, or null when it is over the limit: then it stops reading. */
const readBody = async (request: Request): Promise<Buffer | null> => {
   if (Number(request.headers.get('Content-Length') ?? 0) > MAX_REQUEST_BYTES) return null;
   const chunks: Uint8Array[] = [];
   let size = 0;
   const reader = request.body?.getReader();
   while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REQUEST_BYTES) {
         await reader.cancel();
         return null;
      }
      chunks.push(value);
   }
   return Buffer.concat(chunks);
};

const answer = (status: number, body: Record<string, unknown>): Response =>
   new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** The whole request → the answer. The key is checked before the body is read. */
export const imageStrips = async (request: Request, env: StripsEnv): Promise<Response> => {
   if (request.method !== 'POST') return answer(405, { error: 'POST only' });
   const denied = checkStripsKey(request.headers.get('x-strips-key'), env.IMAGE_STRIPS_SECRET);
   if (denied) return answer(denied.status, { error: denied.error });

   let body: unknown;
   try {
      const raw = await readBody(request);
      if (!raw) return answer(413, { error: 'request over 4 MB' });
      body = JSON.parse(raw.toString('utf8') || '{}');
   } catch {
      return answer(400, { error: 'body must be JSON' });
   }
   const input = checkStripsInput(body);
   if ('error' in input) return answer(400, input);

   try {
      return answer(200, await cutStrips(env.IMAGES, Buffer.from(input.image, 'base64'), input));
   } catch (err) {
      return answer(422, { error: err instanceof Error ? err.message.slice(0, 200) : 'could not cut the picture' });
   }
};
