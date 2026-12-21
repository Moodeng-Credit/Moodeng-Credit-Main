// Anthropic's own library, in a file of its own: it is loaded only when the backup AI is asked, and the site's tests,
// which also read callFollowups.ts, can't open npm: addresses.
// @ts-ignore The site's type check doesn't know npm: addresses. Deno does.
import Anthropic from 'npm:@anthropic-ai/sdk@1.19.0';

// Two more tries when it is busy, but no long sleeps: told to wait (429, or more than 10 s), the caller asks Gemini instead.
const noLongWaits: typeof fetch = async (input, init) => {
   const res = await fetch(input, init);
   if (res.ok || (res.status !== 429 && !(Number(res.headers.get('retry-after')) > 10))) return res;
   const headers = new Headers(res.headers);
   headers.set('x-should-retry', 'false');
   return new Response(res.body, { status: res.status, headers });
};
export const claudeClient = (key: string) => new Anthropic({ apiKey: key, maxRetries: 2, fetch: noLongWaits });
