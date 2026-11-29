import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

// Spec 2026-11-29 (sections 1, 1b): the first loan is $10 or $15 depending on the borrower's own group and
// growth differs by group, but borrowers are never told that groups differ. So public and generic copy
// (help, FAQ, guides, academy, landing, and their translations) must not state one first loan for
// everyone ("you start at $15") or a fixed ladder ("$15, then $25, then $35", "each loan adds $10").
// Worked examples may stay when they are clearly labelled as an example ("Example: …").
// Signed-in screens show the borrower's own numbers from the hooks instead.

const ROOT = join(__dirname, '..');

/** Public / generic borrower copy, every language. */
const SCANNED = [
   'views/help',
   'views/support',
   'views/account/data',
   'views/academy',
   'views/creditLevelingGuide',
   'views/landing',
   'i18n/coverage',
   'i18n/screenTranslations.ts'
];

/**
 * A claim that everyone starts at one amount, or that the limit climbs a fixed ladder. One entry per
 * language so a typo can't make the scan pass by matching nothing (see the "catches" test below).
 */
const CLAIMS: Array<{ name: string; re: RegExp; bad: string }> = [
   { name: 'en start at $15', re: /\bstart(?:s|ing)?\s+(?:at|with|from)\s+(?:only\s+)?(?:a\s+|Level 1 with a\s+|level 1 with a\s+)?\$15\b/i, bad: 'You start at $15.' },
   { name: 'en first loan $15', re: /first (?:loan|limit)\s+(?:of|is|=)\s+\$15\b/i, bad: 'Your first loan is $15.' },
   { name: 'en everyone/new borrowers $15', re: /(?:everyone|new borrowers?|all borrowers)[^.]{0,40}\$15\b/i, bad: 'New borrowers start at a $15 limit.' },
   { name: 'en from $15 up', re: /\b(?:from|grows from)\s+\$15\b(?:\s+up(?:ward)?)?/i, bad: 'From $15 upward' },
   // "your $15 limit" inside a worked scenario is fine; "a $15 limit" as everyone's start is not.
   { name: 'en $15 limit to start', re: /(?:at|with) (?:a |only )?\$15 limit\b|limit (?:start|begin)s? (?:at|with) (?:only )?\$15/i, bad: 'Why does the limit start at only $15?' },
   { name: 'en $15 loans as the product', re: /\$15 (?:micro)?loans\b/i, bad: 'Direct Moo-lender-to-Borrower $15 microloans.' },
   { name: 'en fixed ladder', re: /\$15\s*(?:,|→|->)\s*(?:then\s+)?\$25\b/i, bad: '$15, then $25, then $35' },
   { name: 'en adds $10', re: /\b(?:adds?|plus|raises? (?:it|your limit) by)\s+\$10\b|\+\$10\s+(?:each|every|a level|per level)/i, bad: 'each full-limit loan adds $10' },
   { name: 'fil start at $15', re: /(?:nagsisimula|magsisimula|simula|mula)\s+(?:ka\s+)?(?:sa\s+)?(?:Level 1 na may\s+)?\$15\b/i, bad: 'Magsisimula ka sa $15.' },
   { name: 'fil everyone starts $15', re: /(?:nagsisimula|lahat ay)[^.\n]{0,60}\$15\b/i, bad: 'Nagsisimula ang mga bagong borrower sa $15 limit' },
   { name: 'fil ladder', re: /\$15\s*,\s*(?:tapos|saka|pagkatapos)?\s*\$25\b/i, bad: '$15, tapos $25' },
   { name: 'th start $15', re: /เริ่ม[^\n]{0,40}\$15\b/, bad: 'คุณเริ่มที่ระดับ 1 ด้วยวงเงิน $15' },
   { name: 'th ladder', re: /\$15\s*(?:แล้ว|,)\s*(?:แล้ว\s*)?\$25\b/, bad: '$15 แล้ว $25' },
   { name: 'vi start $15', re: /bắt đầu[^\n]{0,60}\$15\b/i, bad: 'Bạn bắt đầu ở Hạng 1 với hạn mức $15' },
   { name: 'vi ladder', re: /\$15\s*,?\s*(?:rồi|→)\s*\$25\b/i, bad: '$15, rồi $25' },
   { name: 'id start $15', re: /mulai[^\n]{0,40}\$15\b/i, bad: 'Kamu mulai dari limit $15' },
   { name: 'id ladder', re: /\$15\s*,?\s*(?:lalu|kemudian|→)\s*\$25\b/i, bad: '$15, lalu $25' },
   { name: 'any $10 step everyone', re: /(?:ทุกครั้ง|mỗi|setiap|bawat)[^\n]{0,80}(?:\+\s?\$10|\$10\s*(?:เข้า|vào|ke|sa))/i, bad: 'Mỗi lần trả đủ sẽ cộng thêm $10 vào hạn mức' }
];

/** Lines that are fine: a labelled worked example. */
const ALLOWED = [
   /\bExample\b|\bHalimbawa\b|ตัวอย่าง|Ví dụ|Contoh/i,
   // A blog post's title (blog posts are opinion pieces, not a statement of anyone's limit).
   /\$15 loans are infrastructure, not a gimmick/
];

const filesUnder = (path: string): string[] => {
   const full = join(ROOT, path);
   if (statSync(full).isFile()) return [full];
   return readdirSync(full).flatMap((name) => filesUnder(join(path, name)));
};

const sourceFiles = SCANNED.flatMap(filesUnder).filter((file) => /\.(ts|tsx)$/.test(file) && !/\.test\.tsx?$/.test(file));

/** Strip line and block comments (code comments are not borrower copy). */
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/^\s*\/\/.*$/gm, '');

const findings = (): string[] =>
   sourceFiles.flatMap((file) =>
      withoutComments(readFileSync(file, 'utf8'))
         .split('\n')
         .flatMap((line, i) =>
            ALLOWED.some((ok) => ok.test(line))
               ? []
               : CLAIMS.filter((claim) => claim.re.test(line)).map((claim) => `${relative(ROOT, file)}:${i + 1} [${claim.name}] ${line.trim().slice(0, 140)}`)
         )
   );

describe('no fixed first loan or fixed ladder in public copy', () => {
   it('each pattern catches its own bad sample (the scan is not vacuous)', () => {
      for (const claim of CLAIMS) expect(claim.re.test(claim.bad), claim.name).toBe(true);
   });
   it('scans a real set of files', () => {
      expect(sourceFiles.length).toBeGreaterThan(20);
   });
   it('a labelled example is allowed, an unlabelled claim is not', () => {
      expect(ALLOWED.some((ok) => ok.test('Example: borrow $15, pay back $16.50.'))).toBe(true);
      expect(ALLOWED.some((ok) => ok.test('You start at $15.'))).toBe(false);
   });
   it('help, FAQ, guides, academy, landing and their translations make no such claim', () => {
      expect(findings()).toEqual([]);
   });
});
