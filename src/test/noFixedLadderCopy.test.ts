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
   {
      name: 'en start at $15',
      re: /\bstart(?:s|ing)?\s+(?:at|with|from)\s+(?:only\s+)?(?:a\s+|Level 1 with a\s+|level 1 with a\s+)?\$15\b/i,
      bad: 'You start at $15.'
   },
   { name: 'en first loan $15', re: /first (?:loan|limit)\s+(?:of|is|=)\s+\$15\b/i, bad: 'Your first loan is $15.' },
   {
      name: 'en everyone/new borrowers $15',
      re: /(?:everyone|new borrowers?|all borrowers)[^.]{0,40}\$15\b/i,
      bad: 'New borrowers start at a $15 limit.'
   },
   { name: 'en from $15 up', re: /\b(?:from|grows from)\s+\$15\b(?:\s+up(?:ward)?)?/i, bad: 'From $15 upward' },
   // "your $15 limit" inside a worked scenario is fine; "a $15 limit" as everyone's start is not.
   {
      name: 'en $15 limit to start',
      re: /(?:at|with) (?:a |only )?\$15 limit\b|limit (?:start|begin)s? (?:at|with) (?:only )?\$15/i,
      bad: 'Why does the limit start at only $15?'
   },
   { name: 'en $15 loans as the product', re: /\$15 (?:micro)?loans\b/i, bad: 'Direct Moo-lender-to-Borrower $15 microloans.' },
   { name: 'en fixed ladder', re: /\$15\s*(?:,|→|->)\s*(?:then\s+)?\$25\b/i, bad: '$15, then $25, then $35' },
   {
      name: 'en adds $10',
      re: /\b(?:adds?|plus|raises? (?:it|your limit) by)\s+\$10\b|\+\$10\s+(?:each|every|a level|per level)/i,
      bad: 'each full-limit loan adds $10'
   },
   {
      name: 'fil start at $15',
      re: /(?:nagsisimula|magsisimula|simula|mula)\s+(?:ka\s+)?(?:sa\s+)?(?:Level 1 na may\s+)?\$15\b/i,
      bad: 'Magsisimula ka sa $15.'
   },
   {
      name: 'fil everyone starts $15',
      re: /(?:nagsisimula|lahat ay)[^.\n]{0,60}\$15\b/i,
      bad: 'Nagsisimula ang mga bagong borrower sa $15 limit'
   },
   { name: 'fil ladder', re: /\$15\s*,\s*(?:tapos|saka|pagkatapos)?\s*\$25\b/i, bad: '$15, tapos $25' },
   { name: 'th start $15', re: /เริ่ม[^\n]{0,40}\$15\b/, bad: 'คุณเริ่มที่ระดับ 1 ด้วยวงเงิน $15' },
   { name: 'th ladder', re: /\$15\s*(?:แล้ว|,)\s*(?:แล้ว\s*)?\$25\b/, bad: '$15 แล้ว $25' },
   { name: 'vi start $15', re: /bắt đầu[^\n]{0,60}\$15\b/i, bad: 'Bạn bắt đầu ở Hạng 1 với hạn mức $15' },
   { name: 'vi ladder', re: /\$15\s*,?\s*(?:rồi|→)\s*\$25\b/i, bad: '$15, rồi $25' },
   { name: 'id start $15', re: /mulai[^\n]{0,40}\$15\b/i, bad: 'Kamu mulai dari limit $15' },
   { name: 'id ladder', re: /\$15\s*,?\s*(?:lalu|kemudian|→)\s*\$25\b/i, bad: '$15, lalu $25' },
   {
      name: 'any $10 step everyone',
      re: /(?:ทุกครั้ง|mỗi|setiap|bawat)[^\n]{0,80}(?:\+\s?\$10|\$10\s*(?:เข้า|vào|ke|sa))/i,
      bad: 'Mỗi lần trả đủ sẽ cộng thêm $10 vào hạn mức'
   }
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

/**
 * LADDER GATE CLOSED (release fix 2026-11-30): staging's own wording, word for word, shown ONLY while the ladder
 * gate is closed (src/lib/ladderGate.ts) — the server then runs staging's rules, so "$15 start" is true then.
 * The policy above is for the gate-open copy, so these frozen staging copies are left out; delete them (and this
 * list) once the gate is open. Static pages restored to staging for tonight are scanned in their gate-open
 * version instead (docs/ladder-gate-open/, published when the gate opens).
 */
const GATE_CLOSED_COPY = [
   'views/support/HowCreditLevelsWorkStaging.tsx',
   'views/creditLevelingGuide/CreditLevelingGuideStaging.tsx',
   'views/support/data/stagingCopy.ts',
   'i18n/coverage/ladderGateClosed.ts',
   'views/user-profile/progressHistoryStaging.ts'
].map((path) => join(ROOT, path));
const GATE_CLOSED_PAGES: string[] = [];

const sourceFiles = SCANNED.flatMap(filesUnder).filter(
   (file) => /\.(ts|tsx)$/.test(file) && !/\.test\.tsx?$/.test(file) && !GATE_CLOSED_COPY.includes(file)
);

/** Strip line and block comments (code comments are not borrower copy). */
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/^\s*\/\/.*$/gm, '');

const findings = (): string[] =>
   sourceFiles.flatMap((file) =>
      withoutComments(readFileSync(file, 'utf8'))
         .split('\n')
         .flatMap((line, i) =>
            ALLOWED.some((ok) => ok.test(line))
               ? []
               : CLAIMS.filter((claim) => claim.re.test(line)).map(
                    (claim) => `${relative(ROOT, file)}:${i + 1} [${claim.name}] ${line.trim().slice(0, 140)}`
                 )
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
               : TIER_NAMES.filter((tier) => tier.re.test(line)).map(
                    (tier) => `${relative(ROOT, file)}:${i + 1} [${tier.name}] ${line.trim().slice(0, 140)}`
                 )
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
         expect(
            TIER_NAMES.some((tier) => tier.re.test(fine)),
            fine
         ).toBe(false);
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
      for (const must of [
         'limitSpinDisplay.ts',
         'NextLoanCard.tsx',
         'LimitSpinWheel.tsx',
         'LimitClaimCard.tsx',
         'Repay.tsx',
         'whichLoan.ts'
      ]) {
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

// ── Everywhere else a borrower can read (review 2026-11-30, S5 and S9) ─────────────────────────────────
// The scans above only read the app's help pages and the growth-rule screens. The same promises were still
// made in other places: the static pages in public/ (they ship as they are), the messages the edge functions
// send (Messenger, WhatsApp, push, the support bot's knowledge) and the public profile. So the same checks
// now also read:
//   - every .html under public/ (visible text only: scripts, styles and comments are taken out);
//   - every non-test .ts under supabase/functions/ (comments taken out; a generated one-line file such as
//     support-chat/knowledge.ts is read sentence by sentence, split on its "\n" escapes);
//   - the profile views (views/user-profile, views/profile).
// And three more promises are refused everywhere (GROWTH_CLAIMS): a numbered level being unlocked, an
// amount per step, growth "each time" (it is "can grow", never a sure thing), and growth "even if late".
// What is true for everyone: pay on time, at least 7 days after you get the loan, and your limit can grow
// little by little.

const REPO = join(ROOT, '..');
const walk = (dir: string): string[] =>
   readdirSync(dir).flatMap((name) => {
      if (name === 'node_modules') return [];
      const full = join(dir, name);
      return statSync(full).isDirectory() ? walk(full) : [full];
   });

const publicHtml = walk(join(REPO, 'public')).filter((file) => file.endsWith('.html'));
/** What the scans read: a page restored to staging while the gate is closed is read in its gate-open version. */
const scannedHtml = publicHtml.map((file) =>
   GATE_CLOSED_PAGES.includes(relative(REPO, file)) ? join(REPO, 'docs', 'ladder-gate-open', relative(REPO, file)) : file
);
const edgeFiles = walk(join(REPO, 'supabase', 'functions')).filter((file) => /\.ts$/.test(file) && !/\.test\.ts$/.test(file));
const profileFiles = ['views/user-profile', 'views/profile']
   .flatMap(filesUnder)
   .filter((file) => /\.(ts|tsx)$/.test(file) && !/\.test\.tsx?$/.test(file) && !GATE_CLOSED_COPY.includes(file));

/** What a visitor can read in a static page: no script, no style, no comment (line numbers are kept). */
const htmlText = (text: string) =>
   text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, (m) => m.replace(/[^\n]/g, ' '));

/** The readable lines of a file, each with its line number. A "\n" escape inside a string starts a new sentence. */
const readableLines = (file: string): Array<{ at: number; text: string }> =>
   (file.endsWith('.html') ? htmlText(readFileSync(file, 'utf8')) : withoutAnyComments(readFileSync(file, 'utf8')))
      .split('\n')
      .flatMap((line, i) => line.split('\\n').map((text) => ({ at: i + 1, text })));

const GROWTH_CLAIMS: Array<{ name: string; re: RegExp; bad: string[] }> = [
   {
      name: 'a numbered level is unlocked',
      re: /\bunlock(?:s|ed)?\s+Level\s+(?:\d+|\$\{)|\bLevel\s+(?:\d+|\$\{[^}]*\})\s+unlocked\b/i,
      bad: ['Unlocked Level 2: a $20 limit.', 'Level 3 unlocked', 'description: `Unlocked Level ${n}: a $${next} limit.`']
   },
   {
      name: 'an amount per step',
      re: /\$(?:\d+|\{[^}]*\}) more (?:for )?each (?:level|step|loan)|\+\$\d+ (?:each|every|per) (?:level|step|loan|time)|unlock(?:s|ed)? \$\d+\b|\$\d+ unlocked\b/i,
      bad: [
         '…and $10 more for each level after that.',
         '{`…and $${CREDIT_STEP} more for each level after that.`}',
         'Build history, unlock $25',
         '$25 unlocked',
         '+$10 each loan'
      ]
   },
   {
      name: 'growth every time',
      re: /limit (?:grows|goes up|increases|rises)(?: a little)? (?:each|every) time|grows a little each time|each (?:loan|repayment)[^.\n]{0,60}(?:unlocks|raises|adds)|bawat loan[^.\n]{0,60}(?:susunod na level|tataas)/i,
      bad: [
         'Ask for your next one anytime, your limit grows each time.',
         'each loan repaid on time unlocks the next level',
         'it grows a little each time you repay a full-limit loan on time',
         'bawat loan na nabayaran sa oras, may susunod na level'
      ]
   },
   {
      name: 'growth even if late',
      re: /(?:level(?:s|ed)? up|limit|grows?|raise)[^.\n]{0,60}(?:even (?:if|when)[^.\n]{0,30}\blate\b|late or not)|(?:even (?:if|when)[^.\n]{0,30}\blate\b|late or not)[^.\n]{0,60}(?:level(?:s|ed)? up|limit (?:still )?(?:grows|goes up))|kahit (?:na )?(?:late|huli)[^.\n]{0,60}(?:limit|level)/i,
      bad: [
         'You level up even if you pay late.',
         'A repaid full-limit loan levels up, late or not.',
         'Even if you pay late, your limit still grows.'
      ]
   }
];
/** True statements that must keep passing. */
const GROWTH_FINE = [
   'Pay on time, at least 7 days after you get the loan, and your limit can grow little by little.',
   'Repay on time, your limit can grow',
   'Paid late, so your limit did not grow this time.',
   'A loan paid late does not grow the limit.',
   'Even if you are late, tell us: we can help.',
   'Verify to unlock LV.1',
   'Your limit grows one level at a time'
];

/** A fixed first loan / fixed ladder (CLAIMS, as above) or a growth promise, in any readable line of these files. */
const claimFindings = (files: string[], claims: Array<{ name: string; re: RegExp }>): string[] =>
   files.flatMap((file) =>
      readableLines(file).flatMap(({ at, text }) =>
         ALLOWED.some((ok) => ok.test(text))
            ? []
            : claims
                 .filter((claim) => claim.re.test(text))
                 .map((claim) => `${relative(REPO, file)}:${at} [${claim.name}] ${text.trim().slice(0, 140)}`)
      )
   );

describe('no fixed ladder and no sure growth, in static pages, messages and the profile', () => {
   it('each growth pattern catches its own bad samples and lets the true sentences through', () => {
      for (const claim of GROWTH_CLAIMS) for (const bad of claim.bad) expect(claim.re.test(bad), `${claim.name}: ${bad}`).toBe(true);
      for (const fine of GROWTH_FINE)
         expect(
            GROWTH_CLAIMS.filter((claim) => claim.re.test(fine)).map((claim) => claim.name),
            fine
         ).toEqual([]);
   });
   it('reads a real set of files, and a one-line generated file sentence by sentence', () => {
      expect(publicHtml.length).toBeGreaterThan(15);
      expect(edgeFiles.length).toBeGreaterThan(200);
      expect(profileFiles.length).toBeGreaterThan(3);
      for (const must of ['public/landing/index.html', 'public/landing/credit-levels.html', 'public/landing/old-mobile.html']) {
         expect(
            publicHtml.map((file) => relative(REPO, file)),
            must
         ).toContain(must);
      }
      for (const must of [
         '_shared/botNextStep.ts',
         '_shared/bookingBot.ts',
         '_shared/borrowerNotificationDelivery.ts',
         '_shared/pushMessages.ts',
         'discord-interactions/index.ts',
         'support-chat/knowledge.ts'
      ]) {
         expect(
            edgeFiles.some((file) => file.endsWith(must)),
            must
         ).toBe(true);
      }
      for (const must of ['ProgressHistory.tsx', 'UserProfile.tsx'])
         expect(
            profileFiles.some((file) => file.endsWith(must)),
            must
         ).toBe(true);
      const knowledge = edgeFiles.find((file) => file.endsWith('support-chat/knowledge.ts')) as string;
      expect(readableLines(knowledge).length).toBeGreaterThan(200);
      // Script, style and comments of a page are not what a visitor reads; its text is.
      const page = htmlText('<p>one</p>\n<script>var a = "You start at $15.";</script>\n<!-- $15, then $25 -->\n<p>You start at $15.</p>');
      expect(page.split('\n').map((line) => CLAIMS.some((claim) => claim.re.test(line)))).toEqual([false, false, false, true]);
   });
   it('static pages, edge function messages and the profile state no fixed first loan and no fixed ladder', () => {
      // OWNER'S CALL (2026-11-30): the home page's "$15 first loan" lines stay exactly as on staging. They are the
      // only findings allowed, by file and text; anything else (or any other line) still fails.
      // 2026-12-06: the phone page's "Start tiny, stress-free — your first loan is $15." went with the deal card
      // (George: too much text on the landing page), so it is off this list.
      const ownerKept = [
         'public/landing/index.html:10 [en start at $15] content="Start with a $15 person-to-person loan.',
         'public/landing/index.html:961 [en first loan $15] <h2 id="final-heading">Your first loan is $15.</h2>',
         'public/landing/old-mobile.html:2595 [en start at $15] <summary>Why does it start at only $15?</summary>',
         // staging's own How it works page (#1905/#1906, merged 2026-11-30): its text is staging's, kept as it is
         'public/landing/how-it-works.html:201 [en first loan $15] <details><summary>How much does it cost?</summary><p>Your first loan is $15'
      ];
      const found = claimFindings([...scannedHtml, ...edgeFiles, ...profileFiles], CLAIMS);
      const kept = (f: string) => ownerKept.some((k) => f.replace(/:\d+ /, ' ').startsWith(k.replace(/:\d+ /, ' ')));
      expect(found.filter((f) => !kept(f))).toEqual([]);
      expect(found.filter(kept)).toHaveLength(ownerKept.length);
   });
   it('nothing a borrower reads promises a numbered level, an amount per step, growth every time, or growth when late', () => {
      // Translations (i18n/coverage) are keyed on their English sentence and follow it: the English is what is checked.
      const appCopy = [...new Set([...sourceFiles, ...ruleFiles])].filter((file) => !file.includes(join('i18n', 'coverage')));
      expect(claimFindings([...scannedHtml, ...edgeFiles, ...profileFiles, ...appCopy], GROWTH_CLAIMS)).toEqual([]);
   });
});

// Tier names, in ANY letter case, in all of the above. Scoping, so ordinary words keep passing:
//   1. In capitals (STARTER, CORE, GROWTH, PRIME, NO LOAN) a name is always a name: that is how the team
//      writes it (TIER_NAMES above; "CREDIT GROWTH SYSTEM" is the one known ordinary use).
//   2. In any other case the word only counts when it is WRITTEN AS A TIER: right after "Tier 1..5"
//      ("Tier 3 · Core", "tier 5: prime"), or right before "tier" / "group" ("the Growth tier", "prime group").
//      So "a starter loan", "the core idea", "Growth takes time", "No loan yet" and Moodeng's "Prime" look
//      (a Pandesal look that is deliberately still called Prime) are not findings. The Pandesal reward of
//      that look, "Prime tier voucher", is the one known sentence where the two words meet (PANDESAL_PRIME).
// Team-only files may name tiers; each is listed with the reason, and must still contain a name (so a file
// that stops naming tiers is taken off the list).
const TIER_AS_NAME =
   /\btier\s*[1-5]\b[^\n]{0,12}?\b(?:no[- ]loan|starter|core|growth|prime)\b|\b(?:no[- ]loan|starter|core|growth|prime)\s+(?:tier|group)s?\b/i;
/** Moodeng's Pandesal look called Prime (not an income tier; it keeps its name). */
const PANDESAL_PRIME = [/Prime tier voucher/];
const TEAM_ONLY_NAMES: Record<string, string> = {
   'supabase/functions/_shared/creditAndPoints.ts': 'the tier table of the edge functions (never sent to a borrower)',
   'supabase/functions/_shared/intakePlacement.ts': 'TIER_NAME: the label on the team card of the income questions',
   'supabase/functions/_shared/incomeLadder.ts': 'the tier line on the team card for a proof-of-income document (marks the income tier PRIME)',
   'supabase/functions/_shared/creditProgression.ts': 'the summary an admin reads after "Re-run growth"'
};
const tierNameFindings = (files: string[]): string[] =>
   files.flatMap((file) =>
      readableLines(file).flatMap(({ at, text }) =>
         [...NAME_ALLOWED, ...PANDESAL_PRIME].some((ok) => ok.test(text))
            ? []
            : [
                 ...TIER_NAMES.filter((tier) => tier.re.test(text)).map((tier) => tier.name),
                 ...(TIER_AS_NAME.test(text) ? ['written as a tier'] : [])
              ]
                 .slice(0, 1)
                 .map((name) => `${relative(REPO, file)}:${at} [${name}] ${text.trim().slice(0, 140)}`)
      )
   );

describe('no tier name, in any letter case, anywhere a borrower can read', () => {
   it('a name written as a tier is caught in any case; ordinary words and the Prime look are not', () => {
      for (const bad of [
         'Tier 3 · Core',
         'tier 5: prime',
         'Tier 2 (Starter)',
         'You moved to the Growth tier',
         'the prime group',
         'Tier 1 - No loan',
         'starter tier'
      ]) {
         expect(TIER_AS_NAME.test(bad), bad).toBe(true);
      }
      for (const fine of [
         'a starter loan',
         'Small starter loans match what borrowers need.',
         'the core idea',
         'Growth takes time.',
         'No loan yet',
         'Prime',
         'Unlock the Prime look for Moodeng',
         'Reach level 3',
         'Previous Moodeng tier',
         'Credit Level is your borrowing tier.',
         'prime time',
         'Group chat',
         'tier 2 of the plan'
      ]) {
         expect(TIER_AS_NAME.test(fine), fine).toBe(false);
         expect(
            TIER_NAMES.some((tier) => tier.re.test(fine)),
            fine
         ).toBe(false);
      }
   });
   it('static pages, edge functions, the profile and every screen above name no tier', () => {
      const all = [...new Set([...scannedHtml, ...edgeFiles, ...profileFiles, ...sourceFiles, ...ruleFiles])];
      const teamOnly = new Set(Object.keys(TEAM_ONLY_NAMES).map((path) => join(REPO, path)));
      expect(tierNameFindings(all.filter((file) => !teamOnly.has(file)))).toEqual([]);
   });
   it('every team-only file on the list still names a tier (else take it off the list)', () => {
      for (const path of Object.keys(TEAM_ONLY_NAMES)) expect(tierNameFindings([join(REPO, path)]).length, path).toBeGreaterThan(0);
   });
});
