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

// The five tiers (2026-11-30, spec 1d): tier numbers and names (NO LOAN, STARTER, CORE, GROWTH, PRIME) are for
// the team only. A borrower only ever sees their own rule: no name, no "tier", nothing that says rules
// differ. Two scans:
//   1. the tier NAMES, in all public copy above AND on every screen that states a borrower's growth rule;
//   2. the word "tier" on those growth-rule screens (their strings and screen text; code names such as
//      `tierOffer` or CREDIT_TIERS are not copy). The older public pages still call a Credit Level "your
//      borrowing tier" in places; that is the level, not one of the five tiers, and is left as it was.

/** Every screen (and its helpers) that tells a borrower how THEIR limit grows, spins or is claimed. */
const RULE_SCREENS = [
   'views/dashboard-v2',
   'views/repay',
   'views/support/creditLevelsTiming.ts',
   'lib/whichLoan.ts',
   'lib/incomeAsk.ts',
   'lib/ladderWording.ts',
   'lib/chompRewards.ts',
   'app/chomp',
   'hooks/useLimitCeiling.ts',
   'hooks/useLimitClaims.ts'
];
const ruleFiles = RULE_SCREENS.flatMap(filesUnder).filter((file) => /\.(ts|tsx)$/.test(file) && !/\.test\.tsx?$/.test(file));

/** A tier's admin name, written the way the team writes it (capitals). */
const TIER_NAMES: Array<{ name: string; re: RegExp; bad: string }> = [
   { name: 'STARTER', re: /\bSTARTER\b/, bad: 'You are in STARTER.' },
   { name: 'CORE', re: /\bCORE\b/, bad: 'Tier 3 · CORE' },
   { name: 'GROWTH', re: /\bGROWTH\b/, bad: 'Move up to GROWTH to borrow more.' },
   { name: 'PRIME', re: /\bPRIME\b/, bad: 'PRIME borrowers get +$10.' },
   { name: 'NO LOAN', re: /\bNO LOAN\b/, bad: 'NO LOAN' }
];
/** Capitals that are ordinary words, not a tier's name. */
const NAME_ALLOWED = [/CREDIT GROWTH SYSTEM/];

/** Anything that says tiers exist. */
const TIER_WORD = /\btiers?\b/i;

/** Line comments at the end of a line too (after code), so a comment is never read as copy. */
const withoutAnyComments = (text: string) => withoutComments(text).replace(/(^|[\s;,{(])\/\/[^\n]*$/gm, '$1');

/**
 * The strings and the screen text of a source line: what could end up in front of a borrower. A string with
 * no space in it (once its ${…} parts are taken out) is code, not copy: an import path, a test id, a key, a
 * file name. Screen text between tags is always copy.
 */
const copyOf = (line: string): string[] => [
   ...[...line.matchAll(/'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|`((?:\\.|[^`\\])*)`/g)]
      .map((m) => (m[1] ?? m[2] ?? m[3] ?? '').replace(/\$\{[^}]*\}/g, ''))
      .filter((text) => /\s/.test(text.trim())),
   ...[...line.matchAll(/>([^<>{}]+)</g)].map((m) => m[1])
];
/**
 * Older words on the dashboard that say "tier" for something else: the Credit Level ("your borrowing tier")
 * and Moodeng's own look (the hero's previous / next buttons). They were there before the five tiers, have
 * translations keyed on these exact words, and say nothing about how a limit grows. Nothing new may be added here.
 */
const TIER_WORD_KNOWN = [
   'Credit Level is your borrowing tier. Trust is what you build; Credit Level is what that trust unlocks.',
   'Previous Moodeng tier',
   'Next Moodeng tier'
];

const nameFindings = (files: string[]): string[] =>
   files.flatMap((file) =>
      withoutAnyComments(readFileSync(file, 'utf8'))
         .split('\n')
         .flatMap((line, i) =>
            NAME_ALLOWED.some((ok) => ok.test(line))
               ? []
               : TIER_NAMES.filter((tier) => tier.re.test(line)).map((tier) => `${relative(ROOT, file)}:${i + 1} [${tier.name}] ${line.trim().slice(0, 140)}`)
         )
   );

const tierWordFindings = (files: string[]): string[] =>
   files.flatMap((file) =>
      withoutAnyComments(readFileSync(file, 'utf8'))
         .split('\n')
         .flatMap((line, i) =>
            copyOf(line)
               .filter((text) => TIER_WORD.test(text) && !TIER_WORD_KNOWN.includes(text.trim()))
               .map((text) => `${relative(ROOT, file)}:${i + 1} ${text.trim().slice(0, 140)}`)
         )
   );

describe('no tier name and no "tier" in what a borrower reads', () => {
   it('each name pattern catches its own bad sample, and ordinary capitals are let through', () => {
      for (const tier of TIER_NAMES) expect(tier.re.test(tier.bad), tier.name).toBe(true);
      expect(NAME_ALLOWED.some((ok) => ok.test("'CREDIT GROWTH SYSTEM': 'SISTEMA NG PAGLAGO NG CREDIT',"))).toBe(true);
      // Ordinary words in ordinary case are not names.
      for (const fine of ['Your limit grows.', 'Growth takes time.', 'the core idea', 'a starter loan', 'No loan yet']) {
         expect(TIER_NAMES.some((tier) => tier.re.test(fine)), fine).toBe(false);
      }
   });
   it('the "tier" scan reads strings and screen text, and skips code names and comments', () => {
      const hits = (source: string) =>
         withoutAnyComments(source)
            .split('\n')
            .flatMap((line) => copyOf(line).filter((text) => TIER_WORD.test(text) && !TIER_WORD_KNOWN.includes(text.trim())));
      expect(hits("const line = 'You are in tier 2';")).toHaveLength(1);
      expect(hits('const line = `Higher tiers borrow more`;')).toHaveLength(1);
      expect(hits('<p>Your tier decides your limit</p>')).toHaveLength(1);
      expect(hits('<p>Your Tier</p>')).toHaveLength(1);
      expect(hits('<span>Tier</span>')).toHaveLength(1);
      expect(hits('const line = `Tier ${n}: you grow faster`;')).toHaveLength(1);
      // Code, not copy.
      expect(hits("import { CREDIT_TIERS } from '@/config/creditTiers';")).toEqual([]);
      expect(hits('const tierOffer = getTierOffer({ limit, phase: tierPhase });')).toEqual([]);
      expect(hits("const key = 'tier';")).toEqual([]);
      expect(hits('<div data-testid="repay-tier-note">')).toEqual([]);
      expect(hits('const art = `${BASE}/tier-track-${tier}.png`;')).toEqual([]);
      expect(hits('key={`${state}-${model.tier}-${model.creditLevel}`}')).toEqual([]);
      // The three older lines are known; a new line next to them is not.
      expect(hits("aria-label='Next Moodeng tier'")).toEqual([]);
      expect(hits("aria-label='Next Moodeng tier unlocks +$10'")).toHaveLength(1);
      expect(hits('const next = limit + 1; // their tier decides this')).toEqual([]);
      expect(hits('   // a tier is never shown')).toEqual([]);
      expect(hits('/* tier names are for the team */ const a = 1;')).toEqual([]);
   });
   it('scans a real set of files', () => {
      expect(ruleFiles.length).toBeGreaterThan(20);
      for (const must of ['limitSpinDisplay.ts', 'NextLoanCard.tsx', 'LimitSpinWheel.tsx', 'LimitClaimCard.tsx', 'Repay.tsx', 'whichLoan.ts']) {
         expect(
            ruleFiles.some((file) => file.endsWith(must)),
            must
         ).toBe(true);
      }
   });
   it('no tier name in public copy or on any screen that states a growth rule', () => {
      expect(nameFindings([...new Set([...sourceFiles, ...ruleFiles])])).toEqual([]);
   });
   it('no "tier" on any screen that states a growth rule', () => {
      expect(tierWordFindings(ruleFiles)).toEqual([]);
   });
});
