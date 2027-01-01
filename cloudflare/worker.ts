// moodeng.app on Cloudflare. A file that exists (code, pictures, fonts) is served by Cloudflare itself, free and without
// this code. Every other address comes here, and is answered by the rules in vercel.json (rules.ts).
import config from '../vercel.json';
import always from './always-headers.json';
import { imageStrips, type StripsEnv } from './imageStrips';
import { answerFor, partOf, type Rule } from './rules';

type Env = StripsEnv & { ASSETS: { fetch: (request: Request) => Promise<Response> } };

const RULES = config.routes as Rule[];

const withHeaders = (res: Response, headers: Record<string, string>, url: URL): Response => {
   const out = new Response(res.body, res);
   // What Vercel added to every answer by itself (always-headers.json), then what the rules say.
   for (const [name, value] of Object.entries({ ...always, ...headers })) out.headers.set(name, value);
   // The test address must never turn up in Google next to the real one.
   if (url.hostname.endsWith('.workers.dev') && !out.headers.has('X-Robots-Tag')) out.headers.set('X-Robots-Tag', 'noindex, nofollow');
   return out;
};

/** A video, whole or in the part that was asked for (see partOf). wrangler.jsonc sends every .mp4 here. */
const video = async (request: Request, env: Env, url: URL, headers: Record<string, string>): Promise<Response> => {
   const file = await env.ASSETS.fetch(new Request(url, { method: 'GET' }));
   if (!file.ok) return withHeaders(file, headers, url);
   const body = await file.arrayBuffer();
   const part = partOf(request.headers.get('Range'), body.byteLength);
   const out = new Headers(file.headers);
   out.set('Accept-Ranges', 'bytes');
   out.delete('Content-Encoding');
   if (part === 'none') {
      out.set('Content-Range', `bytes */${body.byteLength}`);
      return withHeaders(new Response(null, { status: 416, headers: out }), headers, url);
   }
   const bytes = part === 'whole' ? body : body.slice(part.start, part.end + 1);
   if (part !== 'whole') out.set('Content-Range', `bytes ${part.start}-${part.end}/${body.byteLength}`);
   out.set('Content-Length', String(bytes.byteLength));
   const status = part === 'whole' ? 200 : 206;
   return withHeaders(new Response(request.method === 'HEAD' ? null : bytes, { status, headers: out }), headers, url);
};

export default {
   async fetch(request: Request, env: Env): Promise<Response> {
      const url = new URL(request.url);
      // The picture cutter, for our own Supabase functions.
      if (url.pathname === '/api/image-strips') return withHeaders(await imageStrips(request, env), {}, url);
      // Nothing else lives under /api/: say so plainly, never answer with the app's page.
      if (url.pathname.startsWith('/api/')) return withHeaders(new Response('Not found', { status: 404 }), {}, url);

      const answer = answerFor(RULES, url.pathname, request.method);
      if (url.pathname.endsWith('.mp4') && (request.method === 'GET' || request.method === 'HEAD')) {
         return video(request, env, url, { ...answer.headers, 'Cache-Control': 'public, max-age=86400' });
      }
      if (answer.proxy) {
         const to = new URL(answer.proxy);
         for (const [name, value] of url.searchParams) if (!to.searchParams.has(name)) to.searchParams.append(name, value);
         const headers = new Headers(request.headers);
         headers.delete('host');
         headers.delete('cookie');
         // `manual`: the browser must follow the link itself, not we.
         const res = await fetch(new Request(to, { method: request.method, headers, redirect: 'manual' }));
         return withHeaders(res, answer.headers, url);
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
         return withHeaders(new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } }), answer.headers, url);
      }
      for (const file of answer.files) {
         // Only what a file read needs: the method and the headers (for "not changed since"), never a body.
         const res = await env.ASSETS.fetch(new Request(new URL(file, url.origin), { method: request.method, headers: request.headers }));
         if (res.status !== 404) return withHeaders(res, answer.headers, url);
      }
      return withHeaders(new Response(answer.status === 404 ? 'Not found' : null, { status: answer.status }), answer.headers, url);
   }
};
