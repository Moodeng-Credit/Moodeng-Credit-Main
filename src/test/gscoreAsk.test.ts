// The loan form's GScore question (switch gscore_ask): who is asked, what the step shows after each try, and which
// server replies let the request go on. Pure helpers only; the database rules are in supabase/tests/gscore_ask.test.sql.
import { describe, expect, it } from 'vitest';

import { GSCORE_ASK_COPY, GSCORE_ASK_MAX_TRIES, GSCORE_ASK_OFF, gscoreAskLetsThrough, gscoreAskView, parseGscoreAsk } from '@/lib/evidence/gscoreAsk';

describe('parseGscoreAsk', () => {
   it('asks only on a clear yes; anything unexpected never holds a borrower', () => {
      expect(parseGscoreAsk({ ask: true, why: 'never' })).toEqual({ ask: true, why: 'never' });
      expect(parseGscoreAsk({ ask: true, why: 'old' })).toEqual({ ask: true, why: 'old' });
      expect(parseGscoreAsk({ ask: true })).toEqual({ ask: true, why: 'never' });
      for (const raw of [null, undefined, 'yes', [], {}, { ask: false, why: 'never' }, { ask: 'true' }]) {
         expect(parseGscoreAsk(raw)).toEqual(GSCORE_ASK_OFF);
      }
   });
});

describe('gscoreAskView', () => {
   it('no line first, a kind line after a try, and after three tries they may go on', () => {
      expect(gscoreAskView(0, 'en')).toEqual({ stage: 'ready', line: null });
      expect(gscoreAskView(1, 'en')).toEqual({ stage: 'retry', line: GSCORE_ASK_COPY.retry.en });
      expect(gscoreAskView(GSCORE_ASK_MAX_TRIES - 1, 'fil')).toEqual({ stage: 'retry', line: GSCORE_ASK_COPY.retry.fil });
      expect(gscoreAskView(GSCORE_ASK_MAX_TRIES, 'en')).toEqual({ stage: 'stuck', line: GSCORE_ASK_COPY.stuck.en });
   });
});

describe('gscoreAskLetsThrough', () => {
   it('a reply they can do nothing about lets the request go on; a screenshot that could not be read does not', () => {
      for (const r of ['off', 'limit', 'signed_out']) expect(gscoreAskLetsThrough(r)).toBe(true);
      for (const r of ['not_gscore', 'unreadable', 'failed', 'read']) expect(gscoreAskLetsThrough(r)).toBe(false);
   });
});

describe('the words', () => {
   it('promises faster approval, never a limit or an amount', () => {
      expect(GSCORE_ASK_COPY.body.en).toMatch(/approve you faster/);
      for (const text of Object.values(GSCORE_ASK_COPY).flatMap((v) => (Array.isArray(v) ? v : [v]))) {
         const t = text as { en: string; fil: string };
         expect(`${t.en} ${t.fil}`).not.toMatch(/limit|\$|₱/i);
      }
   });
});
