// The words on a fix card's button are one rule for every door (faultSend in paperFaults.ts).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { rowCard } from '@/lib/doorFault';
import { FAULT_COPY, faultSend } from '@/lib/paperFaults';
import { TWO_MONTHS_COPY } from '@/lib/twoMonths';
import { FAULT_STATES } from '@/views/dashboard-v2/papersFaultStates';

const files = (dir: string): string[] =>
   readdirSync(dir).flatMap((name) => {
      const path = `${dir}/${name}`;
      return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
   });

describe('the button of a fix card', () => {
   it('again · the missing days · the history of another account', () => {
      for (const lang of ['en', 'fil'] as const) {
         expect(faultSend({ action: 'again', variant: 'plain' }, lang)).toBe(FAULT_COPY[lang].again);
         expect(faultSend({ action: 'again', variant: 'quiet' }, lang)).toBe(FAULT_COPY[lang].now);
         expect(faultSend({ action: 'add', variant: 'dates' }, lang)).toBe(TWO_MONTHS_COPY[lang].addRest);
         expect(faultSend({ action: 'again', variant: 'blur' }, lang, true)).toBe(TWO_MONTHS_COPY[lang].addRest);
      }
   });
   it('a history that stops on the same old day twice never says "Send it again"', () => {
      const card = rowCard(FAULT_STATES['old_history-quiet'].paper as never, 'en', new Date('2026-12-30T04:00:00Z'));
      expect(card?.fault?.variant).toBe('quiet');
      expect(faultSend(card!.fault!, 'en')).toBe('Send that history');
   });
   it('no page keeps a rule of its own', () => {
      const own = [...files('src/app'), ...files('src/components'), ...files('src/views')].filter((f) =>
         /'quiet'\s*\?\s*'now'|\?\s*TWO_MONTHS_COPY\[\w+\]\.addRest\s*:\s*FAULT_COPY/.test(readFileSync(f, 'utf8'))
      );
      expect(own).toEqual([]);
   });
});
