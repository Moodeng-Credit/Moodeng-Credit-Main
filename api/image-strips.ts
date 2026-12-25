// TEST ONLY: the picture cutter for Admin → Test lab → "Statement photo reader" (Supabase admin-messenger →
// _shared/imageStrips.ts). A Vercel Node function, because Supabase functions get 2 s of CPU and cutting + enlarging a
// statement screenshot can take more. Cuts one picture into fixed overlapping horizontal strips (api/_bandBoxes.ts, the
// same strips as the Supabase cutter) and, with scale 2, enlarges each with sharp's Lanczos filter.
//
//   POST /api/image-strips   header x-strips-key: <IMAGE_STRIPS_SECRET>
//   body  { mime, image (base64), bands, overlap, scale }
//   →     { strips: [{ mime, data (base64), top, height, width }], ms, quality, note }
//
// Closed by default: env IMAGE_STRIPS_SECRET unset → 503; wrong or missing key → 401. Server to server only (no CORS).
// Stores nothing and logs nothing about the picture. Not imported by the app (src/): sharp never reaches the browser.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import sharp from 'sharp';

import { BAND_COUNT, BAND_JPEG_QUALITY, BAND_OVERLAP, bandBoxes } from './_bandBoxes.js';

export const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
// Vercel refuses a response body over 4.5 MB; keep the JSON under this.
export const MAX_RESPONSE_BYTES = 4_300_000;
const QUALITY_STEPS = [BAND_JPEG_QUALITY, 85, 78, 70, 60];
const MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
// What the bytes really are (sharp's answer), whatever type the caller claimed.
const FORMATS = new Set(['jpeg', 'png', 'webp']);
const MAX_INPUT_PIXELS = 40_000_000;

export type Strip = { mime: 'image/jpeg' | 'image/png'; data: string; top: number; height: number; width: number };
export type CutResult = { strips: Strip[]; ms: number; quality: number; note: string | null };

/** The key check: constant time, and closed when the secret isn't set. Pure. */
export const checkStripsKey = (
   presented: string | string[] | undefined,
   secret: string | undefined
): { status: 401 | 503; error: string } | null => {
   const expected = (secret ?? '').trim();
   if (!expected) return { status: 503, error: 'not set up' };
   const given = (Array.isArray(presented) ? presented[0] : presented) ?? '';
   const a = createHash('sha256').update(given.trim()).digest();
   const b = createHash('sha256').update(expected).digest();
   return given && timingSafeEqual(a, b) ? null : { status: 401, error: 'unauthorized' };
};

/**
 * One picture → strips. JPEG at `quality` (PNG when that is smaller), each strip `scale` times its size (Lanczos).
 * Throws a plain message for a picture sharp can't open.
 */
export const cutStrips = async (
   image: Buffer,
   opts: { bands?: number; overlap?: number; scale?: 1 | 2; quality?: number } = {}
): Promise<{ strips: Strip[]; ms: number }> => {
   const t0 = performance.now();
   const meta = await sharp(image, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
   if (!FORMATS.has(meta.format ?? '')) throw new Error('only JPEG, PNG or WebP pictures');
   if (!meta.width || !meta.height) throw new Error('can’t read the picture size');
   const scale = opts.scale ?? 1;
   const quality = opts.quality ?? BAND_JPEG_QUALITY;
   const strips: Strip[] = [];
   for (const box of bandBoxes(meta.height, opts.bands ?? BAND_COUNT, opts.overlap ?? BAND_OVERLAP)) {
      let part = sharp(image, { limitInputPixels: MAX_INPUT_PIXELS }).extract({
         left: 0,
         top: box.top,
         width: meta.width,
         height: box.height
      });
      if (scale === 2) part = part.resize(meta.width * 2, box.height * 2, { kernel: sharp.kernel.lanczos3 });
      const raw = await part.toBuffer({ resolveWithObject: false });
      const jpeg = await sharp(raw).jpeg({ quality }).toBuffer();
      const png = await sharp(raw).png({ compressionLevel: 6 }).toBuffer();
      const usePng = png.length < jpeg.length;
      strips.push({
         mime: usePng ? 'image/png' : 'image/jpeg',
         data: (usePng ? png : jpeg).toString('base64'),
         top: box.top,
         height: box.height * scale,
         width: meta.width * scale
      });
   }
   return { strips, ms: Math.round(performance.now() - t0) };
};

/** Cut, stepping JPEG quality down only if the answer would pass Vercel's response limit (and saying so). */
export const cutWithinLimit = async (image: Buffer, opts: { bands?: number; overlap?: number; scale?: 1 | 2 }): Promise<CutResult> => {
   let ms = 0;
   for (const quality of QUALITY_STEPS) {
      const out = await cutStrips(image, { ...opts, quality });
      ms += out.ms;
      const size = out.strips.reduce((n, s) => n + s.data.length + 120, 0);
      if (size <= MAX_RESPONSE_BYTES) {
         return {
            strips: out.strips,
            ms,
            quality,
            note:
               quality === BAND_JPEG_QUALITY ? null : `JPEG quality stepped down to ${quality} to stay under Vercel's 4.5 MB answer limit`
         };
      }
   }
   throw new Error('the strips are too big to send back even at low quality; send a smaller picture');
};

type Body = { mime?: unknown; image?: unknown; bands?: unknown; overlap?: unknown; scale?: unknown };

/** The whole request, without the HTTP plumbing. Returns the status and the JSON to send. */
export const handleStrips = async (
   req: { method?: string; key?: string | string[]; size: number; body: unknown },
   secret: string | undefined
): Promise<{ status: number; body: Record<string, unknown> }> => {
   if (req.method !== 'POST') return { status: 405, body: { error: 'POST only' } };
   const denied = checkStripsKey(req.key, secret);
   if (denied) return { status: denied.status, body: { error: denied.error } };
   if (req.size > MAX_REQUEST_BYTES) return { status: 413, body: { error: 'request over 4 MB' } };
   const b = (req.body && typeof req.body === 'object' ? req.body : {}) as Body;
   if (typeof b.mime !== 'string' || !MIMES.has(b.mime))
      return { status: 400, body: { error: 'mime must be image/jpeg, image/png or image/webp' } };
   if (typeof b.image !== 'string' || !b.image) return { status: 400, body: { error: 'image (base64) missing' } };
   const bands = b.bands === undefined ? BAND_COUNT : Number(b.bands);
   const overlap = b.overlap === undefined ? BAND_OVERLAP : Number(b.overlap);
   const scale = b.scale === undefined ? 1 : Number(b.scale);
   if (!Number.isInteger(bands) || bands < 1 || bands > 8) return { status: 400, body: { error: 'bands must be 1 to 8' } };
   if (!Number.isFinite(overlap) || overlap < 0 || overlap > 0.5) return { status: 400, body: { error: 'overlap must be 0 to 0.5' } };
   if (scale !== 1 && scale !== 2) return { status: 400, body: { error: 'scale must be 1 or 2' } };
   try {
      const out = await cutWithinLimit(Buffer.from(b.image, 'base64'), { bands, overlap, scale });
      return { status: 200, body: out };
   } catch (err) {
      return { status: 422, body: { error: err instanceof Error ? err.message.slice(0, 200) : 'could not cut the picture' } };
   }
};

const readBody = async (req: IncomingMessage & { body?: unknown }): Promise<{ size: number; body: unknown }> => {
   // Vercel's helpers usually parse JSON into req.body already; otherwise read the stream (stopping past the limit).
   if (req.body !== undefined) {
      const size =
         Number(req.headers['content-length'] ?? 0) || (typeof req.body === 'string' ? req.body.length : JSON.stringify(req.body).length);
      return { size, body: typeof req.body === 'string' ? JSON.parse(req.body) : req.body };
   }
   const chunks: Buffer[] = [];
   let size = 0;
   for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > MAX_REQUEST_BYTES) return { size, body: null };
      chunks.push(chunk as Buffer);
   }
   return { size, body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') };
};

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
   let status: number;
   let body: Record<string, unknown>;
   try {
      const read =
         req.method === 'POST' && !checkStripsKey(req.headers['x-strips-key'], process.env.IMAGE_STRIPS_SECRET)
            ? await readBody(req)
            : { size: 0, body: null };
      ({ status, body } = await handleStrips(
         { method: req.method, key: req.headers['x-strips-key'], size: read.size, body: read.body },
         process.env.IMAGE_STRIPS_SECRET
      ));
   } catch {
      status = 400;
      body = { error: 'body must be JSON' };
   }
   res.statusCode = status;
   res.setHeader('Content-Type', 'application/json');
   res.setHeader('Cache-Control', 'no-store');
   res.end(JSON.stringify(body));
}
