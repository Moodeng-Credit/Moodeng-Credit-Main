import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { alertGeminiFailure, geminiAlertText, geminiFailureStatus } from './geminiAlert.ts';

Deno.test('gemini alert: only failures a person has to fix raise it', () => {
   assertEquals(geminiFailureStatus('gemini 402: { "error": { "code": 402, "message": "Your prepayment credits are depleted." } }'), 402);
   assertEquals(geminiFailureStatus('gemini 403: forbidden'), 403);
   assertEquals(geminiFailureStatus('gemini 429: quota'), 429);
   assertEquals(geminiFailureStatus('gemini upload start 401'), 401);
   // A slow or broken answer is retried by the existing catch-up, not a team alert.
   assertEquals(geminiFailureStatus('gemini 503: overloaded'), null);
   assertEquals(geminiFailureStatus('gemini: files too big to send (30 MB)'), null);
   assertEquals(geminiFailureStatus('The operation was aborted'), null);
});

Deno.test('gemini alert: the text says what is not being read', () => {
   const text = geminiAlertText('pre-screening', 402);
   assert(text.includes('OUT OF CREDITS'));
   assert(text.includes('papers and photos are not being read'));
});

Deno.test('gemini alert: no tags in the text, silent while Gemini is switched off, and heard again once it is on', async () => {
   assertEquals(/<\/?\w+>/.test(geminiAlertText('pre-screening', 401)), false);
   for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't' })) Deno.env.set(k, v);
   const real = globalThis.fetch;
   let via = 'off';
   let posts = 0;
   globalThis.fetch = ((url: unknown) => {
      if (String(url).includes('api.telegram.org')) posts++;
      const rows = String(url).includes('gemini_via') ? [{ key: 'kyc_alert_chat_id', value: '-1' }, { key: 'gemini_via', value: via }] : { ok: true, result: { message_id: 1 } };
      return Promise.resolve(Response.json(rows));
   }) as typeof fetch;
   try {
      await alertGeminiFailure('pre-screening', 401);
      assertEquals(posts, 0);
      via = 'vertex';
      await alertGeminiFailure('pre-screening', 401);
      await alertGeminiFailure('pre-screening', 401);
      assertEquals(posts, 1);
   } finally {
      globalThis.fetch = real;
   }
});
