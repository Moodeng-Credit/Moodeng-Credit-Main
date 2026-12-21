import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { geminiAlertText, geminiFailureStatus } from './geminiAlert.ts';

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
