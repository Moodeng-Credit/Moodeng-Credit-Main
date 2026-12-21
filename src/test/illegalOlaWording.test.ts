import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { CARDS2_BANNED } from '@/components/cards2/copy';

import { inviteMessage } from '@/views/referral/sharkFighter/inviteMessage';
import { BANNED_WORDS } from '@/views/tansan/strings';

// Wording (team, 2026-12-01): Filipino borrowers know "OLA" / "illegal OLA", not "loan shark", and not all say "5-6".
// Always "illegal OLA", never a bare "OLA" (Moodeng is itself an online lender). Made-up code.
const read = (f: string) => readFileSync(f, 'utf8');
const bareOla = (s: string) => s.split(/illegal OLAs?/i).some((part) => /\bOLAs?\b/.test(part));

describe('illegal OLA, never a bare OLA, no "loan shark" in these borrower texts', () => {
   it('the Ride-the-Hippo share card and its drawn picture text', () => {
      const src = read('src/views/referral/sharkFighter/ShareFightSheet.tsx');
      expect(src).toContain("tagline: 'Fighting illegal OLAs with Moodeng Credit 💪'");
      expect(src).not.toMatch(/loan sharks?/i);
      expect(read('src/views/referral/sharkFighter/shareFightImage.ts')).toContain('ctx.fillText(copy.tagline');
   });
   it('Shark Chomp intro and game-over line', () => {
      const src = read('src/app/chomp/page.tsx');
      expect(src).toContain('Chomp the illegal OLA sharks!');
      expect(src).toContain('Illegal OLAs and 5-6 lenders trap people with huge interest.');
      expect(src).toContain('In real life, say no to illegal OLAs and 5-6.');
      expect(src).not.toContain('Chomp the 5-6 sharks!');
   });
   it('the Tagalog invite message', () => {
      expect(inviteMessage('ABC', 'https://moodeng.app/invite/ABC')).toContain('hindi illegal OLA, walang 5-6');
   });
   it('landing pages and the FAQ: "illegal OLA", never bare', () => {
      for (const f of ['public/landing/index.html', 'public/landing/old-mobile.html']) {
         const visible = read(f).replace(/<!--[\s\S]*?-->/g, '');
         expect(bareOla(visible), f).toBe(false);
         expect(visible).toContain('Not an illegal OLA. Not 5-6.');
      }
      expect(read('src/views/support/data/faqs.ts')).toContain('How does Moodeng help fight illegal OLAs and 5-6?');
      expect(read('supabase/functions/_shared/messengerLoanTiming.ts')).toContain("We're not an illegal OLA 🙂");
   });
   it('"loan shark" stays on the banned lists', () => {
      expect(CARDS2_BANNED.some((re) => re.test('loan shark'))).toBe(true);
      expect(BANNED_WORDS.test('loan shark')).toBe(true);
   });
});
