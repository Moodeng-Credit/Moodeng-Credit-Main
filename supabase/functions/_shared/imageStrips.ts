// TEST ONLY (Admin → Test lab → "Statement photo reader", statementPhotoRead.ts): one way to ask for a picture's
// strips, two places that cut it.
//   vercel  POST https://moodeng.app/api/image-strips (api/image-strips.ts, sharp, Lanczos 2×), key = vault secret
//           IMAGE_STRIPS_SECRET via public.image_strips_secret() (service role only), sent as x-strips-key
//   local   right here in the Supabase function (imageBands.ts, ImageScript + our bicubic 2×), capped by the 2 s CPU limit
// stripsFor tries Vercel when asked and falls back to local with the reason (no secret, refused, timed out, …).
// Both cut the same strips (bandBoxes.ts / api/_bandBoxes.ts are byte-identical).
import { BAND_COUNT, BAND_OVERLAP } from './bandBoxes.ts';
import { cutBands } from './imageBands.ts';

export const IMAGE_STRIPS_URL = 'https://moodeng.app/api/image-strips';
const VERCEL_TIMEOUT_MS = 25_000;

export type Strip = { mime: string; bytes: Uint8Array; top: number; height: number; width: number; index: number };
export type StripsOut = { strips: Strip[]; ms: number };
/** Cuts one picture into strips, `scale` 1 or 2 times their size. Throws a plain message when it can't. */
export type StripCutter = { name: 'vercel' | 'local'; cut: (bytes: Uint8Array, mime: string, scale: 1 | 2) => Promise<StripsOut> };

export const localCutter: StripCutter = {
   name: 'local',
   cut: async (bytes, _mime, scale) => {
      const out = await cutBands(bytes, { scale });
      return {
         strips: out.bands.map((b) => ({ mime: b.mime, bytes: b.bytes, top: b.top, height: b.height, width: b.width, index: b.index })),
         ms: out.ms
      };
   }
};

const toBase64 = (bytes: Uint8Array) => {
   let s = '';
   for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
   return btoa(s);
};
const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** The Vercel cutter with this key. `ms` is Vercel's own image time; the round trip is measured by the caller. */
export const vercelCutter = (key: string, opts: { fetchImpl?: typeof fetch; timeoutMs?: number; url?: string } = {}): StripCutter => ({
   name: 'vercel',
   cut: async (bytes, mime, scale) => {
      const res = await (opts.fetchImpl ?? fetch)(opts.url ?? IMAGE_STRIPS_URL, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'x-strips-key': key },
         signal: AbortSignal.timeout(opts.timeoutMs ?? VERCEL_TIMEOUT_MS),
         body: JSON.stringify({ mime, image: toBase64(bytes), bands: BAND_COUNT, overlap: BAND_OVERLAP, scale })
      });
      if (!res.ok) throw new Error(`Vercel ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}`);
      if (!(res.headers.get('Content-Type') ?? '').includes('application/json'))
         throw new Error('Vercel sent a page, not strips (is /api/image-strips deployed?)');
      const body = (await res.json()) as {
         strips?: Array<{ mime?: string; data?: string; top?: number; height?: number; width?: number }>;
         ms?: number;
      };
      const strips = (body.strips ?? []).map((s, index) => ({
         mime: String(s.mime ?? 'image/jpeg'),
         bytes: fromBase64(String(s.data ?? '')),
         top: Number(s.top) || 0,
         height: Number(s.height) || 0,
         width: Number(s.width) || 0,
         index
      }));
      if (!strips.length || strips.some((s) => !s.bytes.length)) throw new Error('Vercel sent no strips');
      return { strips, ms: Number(body.ms) || 0 };
   }
});

export type StripsRun = {
   strips: Strip[];
   /** Where this picture was cut. */
   on: 'vercel' | 'supabase';
   /** Why it wasn't cut on Vercel when Vercel was asked for (null when it was, or Supabase was chosen). */
   fallback: string | null;
   /** Vercel's own image ms and the whole round trip (0 when not used); Supabase's image ms (0 when not used). */
   vercel_ms: number;
   vercel_round_trip_ms: number;
   supabase_ms: number;
};

/**
 * One picture's strips: on Vercel when asked and possible, else here. `localGuard` says why this function can't cut it
 * (CPU limit) — then a Vercel failure is an error with both reasons rather than a cut that would be stopped half way.
 */
export const stripsFor = async (
   bytes: Uint8Array,
   mime: string,
   scale: 1 | 2,
   opts: { prefer: 'vercel' | 'supabase'; key: string | null; fetchImpl?: typeof fetch; timeoutMs?: number; localGuard?: string | null }
): Promise<StripsRun> => {
   let fallback: string | null = null;
   let roundTrip = 0;
   if (opts.prefer === 'vercel') {
      if (!opts.key) fallback = 'no key (image_strips_secret not set up)';
      else {
         const t0 = Date.now();
         try {
            const out = await vercelCutter(opts.key, { fetchImpl: opts.fetchImpl, timeoutMs: opts.timeoutMs }).cut(bytes, mime, scale);
            return {
               strips: out.strips,
               on: 'vercel',
               fallback: null,
               vercel_ms: out.ms,
               vercel_round_trip_ms: Date.now() - t0,
               supabase_ms: 0
            };
         } catch (err) {
            roundTrip = Date.now() - t0;
            const msg = err instanceof Error ? err.message : String(err);
            fallback =
               /timeout|abort/i.test(msg) || (err instanceof DOMException && err.name === 'TimeoutError')
                  ? 'Vercel timed out'
                  : msg.slice(0, 200);
         }
      }
   }
   if (opts.localGuard) throw new Error(fallback ? `${fallback}; and here: ${opts.localGuard}` : opts.localGuard);
   const out = await localCutter.cut(bytes, mime, scale);
   return { strips: out.strips, on: 'supabase', fallback, vercel_ms: 0, vercel_round_trip_ms: roundTrip, supabase_ms: out.ms };
};
