import { describe, expect, it } from 'vitest';

import { applicantStrings } from '@/lib/intake/interview';
import {
   BANNED_WORDS,
   betSaidLess,
   bettingRead,
   CONTRADICTION_RULES,
   type DesperationInput,
   desperationScore,
   EMPTY_STORY,
   type FalsehoodInput,
   falsehoodSignals,
   findContradictions,
   GAMBLING_SEED,
   hasBannedWord,
   historyGaps,
   matchGambling,
   matchLender,
   needTodayWording,
   showFits,
   type TxLine
} from '@/lib/intake/interviewSignals';
import { BETTING_LINES, CLEAN_VENDOR_LINES } from '@/test/interviewSim';

describe('betting names in a history line', () => {
   it.each([
      ['Payment to BINGO PLUS', 'BingoPlus'],
      ['BingoPlus top up', 'BingoPlus'],
      ['bingoplus', 'BingoPlus'],
      ['B I N G O P L U S cash in', 'BingoPlus'],
      ['Casino Plus PH', 'Casino Plus'],
      ['CASINOPLUS', 'Casino Plus'],
      ['ArenaPlus Sports', 'ArenaPlus'],
      ['arena plus deposit', 'ArenaPlus'],
      ['OKBet deposit', 'OKBet'],
      ['OK Bet', 'OKBet'],
      ['Scatter top-up', 'Scatter'],
      ['Color Game', 'Color Game'],
      ['e-Sabong load', 'e-Sabong'],
      ['GGames purchase', 'GGames'],
      ['GLife Games', 'GLife Games'],
      ['JILI slots', 'JILI'],
      ['Bet88 top up', 'Bet88'],
      ['Pay bills - PCSO Lotto', 'Lotto'],
      ['online casino deposit', 'casino'],
      ['sports bet payment', 'bet'],
      ['taya sa lotto', 'Lotto'],
      ['Payment to S5com', 'S5.com'],
      ['Payment to S5.com 0000123456789', 'S5.com'],
      ['Received GCash from S5 CASINO', 'S5 Casino'],
      // 2026-12-28: the way these printed on real histories, and the names from PAGCOR's lists.
      ['Payment to Gavin Ventures Inc_OKplay', 'OKPlay'],
      ['Payment to OKPLAY olwp', 'OKPlay'],
      ['Received GCash from Ekxinum Inc', 'Ekxinum'],
      ['Payment to HAWKGAMING', 'HawkGaming'],
      ['Payment to Gemini Gaming Management Corporation', 'Gemini Gaming'],
      ['Payment to Juan365', 'Juan365'],
      ['Payment to Skyline Nexus Corporation', 'Skyline Nexus'],
      ['Payment to FBM E-Motion', 'FBM E-Motion'],
      ['Payment to FBM EMOTION', 'FBM E-Motion'],
      ['Payment to Hann Online', 'Hann Online'],
      ['Payment to Stotsenberg Leisure Park and Hotel Corp', 'Stotsenberg Leisure'],
      ['Payment to Trojans Well Entertainment Corp', 'Trojans Well'],
      ['Payment to Glowlight Corporation', 'Glowlight Corp'],
      ['Cash In via Winzir', 'Winzir'],
      ['Payment to KARERA LIVE', 'Karera Live']
   ])('%s', (text, name) => expect(matchGambling(text)).toBe(name));
   // The other half of 2026-12-28: an ordinary payment that only looks like one of the new names.
   it.each([
      'Payment to Hotel Stotsenberg',
      'Payment to Hann Resorts',
      'Send Money to Juan Ace Santos',
      'Payment to Gemini Trading',
      'Payment to FBM Hardware',
      'Payment to Table Games Cafe',
      'Payment to Sports Plus Store',
      'Payment to Lucky 88 Mart',
      'Payment to Big Bunny Laundry',
      'Payment to OK Plaza',
      'Payment to Google Play',
      'Payment to Skyline Hardware',
      'Payment to Glowlight Candles',
      'Payment to Hawk Bags',
      'Payment to PlayStation Store'
   ])('not betting either: %s', (text) => expect(matchGambling(text)).toBeNull());
   it.each([
      'Send Money to Elizabeth Cruz',
      'Transfer to Betty Santos',
      'Received from Albet Reyes',
      'Send Money to Bet Santos',
      'Express Send to Maria Casino',
      'Meralco bill',
      'Load Globe 50',
      'Alphabet Trading',
      'Jollibee Slotenville branch',
      'Payment to Lazada',
      'Betadine Pharmacy',
      'Transfer to Scat Terrado',
      'Payment to Samsung Galaxy S5 case',
      'Unit S5 Commonwealth Ave rent',
      'Payment to MS5 Computer Shop'
   ])('not betting: %s', (text) => expect(matchGambling(text)).toBeNull());
   it('uses the list it is given (the settings row)', () => {
      expect(matchGambling('LuckyDuck88 deposit', [...GAMBLING_SEED, 'LuckyDuck88'])).toBe('LuckyDuck88');
      expect(matchGambling('LuckyDuck88 deposit')).toBeNull();
      expect(matchLender('GLoan disbursement')).toBe('GLoan');
      expect(matchLender('Payment to Home Credit')).toBe('Home Credit');
      expect(matchLender('Talaba seafood')).toBeNull();
      expect(matchLender('Bills Payment to Dragon Loans')).toBe('Dragon Loans');
      expect(matchLender('Payment to DRAGON LOAN')).toBe('Dragon Loan');
      expect(matchLender('Golden Dragon Restaurant')).toBeNull();
      // The number is glued to the name; Xendit alone is only a payment company.
      expect(matchLender('Xendit - ACSLIV00000000000001', ['GLoan'])).toBe('ACSLIV (likely a loan app)');
      expect(matchLender('Receive Money Xendit PH')).toBeNull();
   });
});

describe('the betting read', () => {
   it('totals, days and names are worked out in code', () => {
      const r = bettingRead(BETTING_LINES, 13_000);
      expect(r.total).toBe(3_200);
      expect(r.days).toBe(9);
      expect(r.count).toBe(9);
      expect(r.names).toEqual(['BingoPlus']);
      expect(r.shareOfIn).toBeCloseTo(0.246, 2);
      expect(r.patterns.late_night).toBe(3);
      // 3,200 > 13,000 / 5 = 2,600, and 9 days ≥ 8.
      expect(r.hold).toBe(true);
      expect(r.holdWhy).toHaveLength(2);
   });
   it('thresholds: a fifth of proven income, or 8 days', () => {
      const day = (d: number, amount: number): TxLine => ({
         date: `2026-11-${String(d).padStart(2, '0')}`,
         amount,
         dir: 'out',
         text: 'OKBet'
      });
      expect(bettingRead([day(1, 2_000)], 10_000).hold).toBe(false); // exactly a fifth: not above
      expect(bettingRead([day(1, 2_001)], 10_000).hold).toBe(true);
      expect(
         bettingRead(
            [1, 2, 3, 4, 5, 6, 7].map((d) => day(d, 20)),
            10_000
         ).hold
      ).toBe(false);
      expect(
         bettingRead(
            [1, 2, 3, 4, 5, 6, 7, 8].map((d) => day(d, 20)),
            10_000
         ).hold
      ).toBe(true);
      // No proven income: the share of money-in is used.
      expect(bettingRead([day(1, 300), { date: '2026-11-01', amount: 1_000, dir: 'in', text: 'cash in' }], null).hold).toBe(true);
      expect(bettingRead(CLEAN_VENDOR_LINES, 13_000)).toMatchObject({ total: 0, days: 0, hold: false, names: [] });
   });
   it('patterns: cash-in then a bet, and a loan then a bet', () => {
      const lines: TxLine[] = [
         { date: '2026-11-05', time: '21:00', amount: 200, dir: 'in', text: 'Cash in 7-Eleven' },
         { date: '2026-11-05', time: '21:05', amount: 200, dir: 'out', text: 'BingoPlus' },
         { date: '2026-11-06', time: '10:00', amount: 3_000, dir: 'in', text: 'GLoan disbursement' },
         { date: '2026-11-06', time: '10:20', amount: 1_500, dir: 'out', text: 'Casino Plus' },
         { date: '2026-11-07', time: '09:00', amount: 800, dir: 'out', text: 'Payment to Home Credit' }
      ];
      const r = bettingRead(lines, 12_000);
      expect(r.patterns).toEqual({ cashin_then_bet: 1, late_night: 0, after_loan: 1 });
      expect(r.lenderOut).toBe(800);
      expect(r.lenders).toEqual(['Home Credit']);
   });
   it('said much less than shown', () => {
      expect(betSaidLess('low', 3_200)).toBe(true);
      expect(betSaidLess('none', 600)).toBe(true);
      expect(betSaidLess('none', 400)).toBe(false);
      expect(betSaidLess('mid', 3_200)).toBe(false);
      expect(betSaidLess('high', 50_000)).toBe(false);
      expect(betSaidLess(null, 3_200)).toBe(false);
   });
   it('history gaps', () => {
      expect(historyGaps(CLEAN_VENDOR_LINES, '2026-11-28')).toMatchObject({ short: false, missing: false, stopsEarly: false });
      const gap = CLEAN_VENDOR_LINES.filter((l) => l.date < '2026-11-08' || l.date > '2026-11-18');
      expect(historyGaps(gap, '2026-11-28').missing).toBe(true);
      expect(historyGaps(CLEAN_VENDOR_LINES.slice(0, 10), '2026-11-28')).toMatchObject({ stopsEarly: true, short: true });
   });
});

describe('the contradiction rules table', () => {
   const ids = (s: Parameters<typeof findContradictions>[0]) => findContradictions(s).map((c) => c.id);
   it('the construction case: ₱18,000 × 3 = ₱54,000 ≠ ₱100,000', () => {
      const story = { ...EMPTY_STORY, saidMonthly: 18_000, lumpPhp: 100_000, lumpMonths: 3, workKind: 'construction' };
      const [c] = findContradictions(story);
      expect(c.id).toBe('lump_vs_rate');
      expect(c.line).toBe('₱18,000 × 3 = ₱54,000 ≠ ₱100,000');
      expect(c.ask[0].en).toBe('You said ₱18,000 a month. The transfer was ₱100,000. Is that pay for more months, or for a whole team?');
      expect(c.ask[1].en).toContain('foreman');
      expect(c.options.map((o) => o.id)).toEqual(['months_6', 'team', 'not_pay', 'unsure']);
      // Labourers are normally paid daily or weekly: the lump also raises the pay-pattern rule.
      expect(ids(story)).toEqual(['lump_vs_rate', 'pay_pattern']);
      // "It's 6 months": 18,000 × 6 = 108,000, within a quarter of 100,000.
      expect(ids({ ...story, lumpMonths: 6 })).toEqual(['pay_pattern']);
      // A foreman: both rules are settled.
      expect(ids({ ...story, role: 'foreman' })).toEqual([]);
   });
   it('each rule fires on its own case and not on a clean story', () => {
      expect(ids(EMPTY_STORY)).toEqual([]);
      expect(ids({ ...EMPTY_STORY, saidMonthly: 12_000, provenMonthly: 11_800, workKind: 'office', pattern: 'd1530' })).toEqual([]);
      expect(ids({ ...EMPTY_STORY, saidMonthly: 40_000, provenMonthly: 11_773 })).toEqual(['said_vs_shown']);
      expect(ids({ ...EMPTY_STORY, saidMonthly: 17_000, provenMonthly: 11_773 })).toEqual([]); // 1.44×
      expect(ids({ ...EMPTY_STORY, saidMonthly: 22_000, salesMonthly: 22_000 })).toEqual(['sales_vs_keep']);
      expect(ids({ ...EMPTY_STORY, saidMonthly: 9_000, salesMonthly: 22_000 })).toEqual([]);
      expect(ids({ ...EMPTY_STORY, workKind: 'driver', pattern: 'project' })).toEqual(['pay_pattern']);
      expect(ids({ ...EMPTY_STORY, workKind: 'office', pattern: 'end' })).toEqual([]);
      expect(ids({ ...EMPTY_STORY, saidMonthly: 12_000, videoMonthly: 25_000 })).toEqual(['video_vs_said']);
      expect(ids({ ...EMPTY_STORY, tenureMonths: 1, lumpPhp: 30_000, lumpMonths: 6, saidMonthly: 5_000 })).toEqual(['dates']);
      expect(ids({ ...EMPTY_STORY, workKind: 'construction', showVisible: 'office' })).toEqual(['show_mismatch']);
      expect(ids({ ...EMPTY_STORY, workKind: 'vendor', showVisible: 'stall' })).toEqual([]);
      expect(ids({ ...EMPTY_STORY, bet: { total: 3_200, days: 9, top: 'BingoPlus' } })).toEqual(['betting_seen']);
   });
   it('a business / pass-through wallet with 3× what they said coming in is asked about; under 3× is not', () => {
      const wallet = { inPhp: 84_000, outPhp: 80_000, days: 28, saidTop: 24_000 }; // ₱91,200 a month = 3.8×
      const [c] = findContradictions({ ...EMPTY_STORY, wallet });
      expect(c.id).toBe('wallet_turnover');
      expect(c.ask[0].en).toBe('In the history you sent, about ₱84,000 came in and about ₱80,000 went out in 28 days. What is this money?');
      expect(c.line).toBe('Wallet: ₱84,000 in and ₱80,000 out in 28 days, said at most ₱24,000 a month');
      expect(c.options.map((x) => x.id)).toEqual(['sales', 'not_pay', 'keep', 'unsure']);
      // The edge is 3× a month of it (84,000 × 30.4 / 28 = 91,200): asked at ₱30,400, not at ₱30,401.
      expect(ids({ ...EMPTY_STORY, wallet: { ...wallet, saidTop: 30_400 } })).toEqual(['wallet_turnover']);
      expect(ids({ ...EMPTY_STORY, wallet: { ...wallet, saidTop: 30_401 } })).toEqual([]);
      expect(ids({ ...EMPTY_STORY, wallet: { ...wallet, saidTop: 0 } })).toEqual([]);
      expect(ids({ ...EMPTY_STORY, wallet: null })).toEqual([]);
   });
   it('the betting follow-up quotes the amount and says neither betting nor the site', () => {
      const [c] = findContradictions({ ...EMPTY_STORY, bet: { total: 3_200, days: 9, top: 'BingoPlus' } });
      expect(c.ask[0].en).toBe('We see about ₱3,200 going out to apps and sites this month. Is that right?');
   });
   it('every rule has two wordings in both languages and 2–4 tap answers', () => {
      const story = {
         ...EMPTY_STORY,
         saidMonthly: 18_000,
         provenMonthly: 9_000,
         salesMonthly: 18_000,
         videoMonthly: 40_000,
         lumpPhp: 100_000,
         lumpMonths: 3,
         workKind: 'construction',
         pattern: 'project',
         tenureMonths: 1,
         proofAgeMonths: 6,
         showVisible: 'office',
         bet: { total: 3_200, days: 9, top: 'BingoPlus' },
         wallet: { inPhp: 160_000, outPhp: 150_000, days: 30, saidTop: 25_000 }
      };
      const found = findContradictions(story);
      expect(found.map((c) => c.id)).toEqual(CONTRADICTION_RULES.map((r) => r.id));
      for (const c of found) {
         expect(c.options.length, c.id).toBeGreaterThanOrEqual(2);
         expect(c.options.length, c.id).toBeLessThanOrEqual(4);
         for (const a of c.ask) for (const t of [a.en, a.fil]) expect(t.split(/\s+/).length, `${c.id}: ${t}`).toBeLessThanOrEqual(26);
      }
      expect(showFits('driver', 'vehicle')).toBe(true);
      expect(showFits('construction', 'unclear')).toBeNull();
   });
});

describe('falsehood signals and the desperation score', () => {
   const none: FalsehoodInput = {
      saidVsShown: null,
      saidPhp: null,
      shownPhp: null,
      unresolved: [],
      nameMismatch: false,
      history: null,
      editedProof: false,
      aiMadeProof: false,
      linkedDocument: false,
      betSaidLess: false,
      videoReading: false,
      videoPrompted: false,
      pastedAnswer: false,
      changedAnswers: 0
   };
   it('one list, heaviest first', () => {
      expect(falsehoodSignals({ ...none })).toEqual([]);
      const all = falsehoodSignals({
         ...none,
         saidVsShown: 'twice',
         saidPhp: 40_000,
         shownPhp: 11_773,
         unresolved: ['₱18,000 × 3 = ₱54,000 ≠ ₱100,000'],
         nameMismatch: true,
         history: { stopsEarly: true, missing: true, short: true },
         editedProof: true,
         aiMadeProof: true,
         linkedDocument: true,
         betSaidLess: true,
         videoReading: true,
         videoPrompted: true,
         pastedAnswer: true,
         changedAnswers: 2
      });
      expect(all.map((s) => s.code)).toEqual([
         'ai_made_proof',
         'edited_proof',
         'linked_document',
         'name_mismatch',
         'unresolved',
         'said_twice_shown',
         'bet_said_less',
         'video_prompted',
         'history_stops',
         'history_gap',
         'video_reading',
         'pasted_answer',
         'changed_answers'
      ]);
      expect(all.find((s) => s.code === 'said_twice_shown')?.line).toContain('said ₱40,000, shown ₱11,773');
   });
   const calm: DesperationInput = {
      leftOverPhp: 3_000,
      lateBills: false,
      lendingApps: 0,
      lateWithLender: false,
      lenderRepayments: false,
      urgentMax: false,
      needToday: false,
      borrowToRepay: false,
      linkedOrReRegistered: false,
      messageBurst: false
   };
   it.each([
      [{ leftOverPhp: 0 }, 3],
      [{ leftOverPhp: -200 }, 3],
      [{ lateBills: true }, 2],
      [{ lendingApps: 2 }, 3],
      [{ lendingApps: 1 }, 0],
      [{ lendingApps: 1, lateWithLender: true }, 3],
      [{ lenderRepayments: true }, 2],
      [{ urgentMax: true }, 2],
      [{ needToday: true }, 2],
      [{ borrowToRepay: true }, 3],
      [{ linkedOrReRegistered: true }, 2],
      [{ messageBurst: true }, 1]
   ] as Array<[Partial<DesperationInput>, number]>)('input %o scores %i', (x, score) =>
      expect(desperationScore({ ...calm, ...x }).score).toBe(score)
   );
   it('bands: calm 0–2, stretched 3–5, desperate 6+', () => {
      expect(desperationScore(calm)).toMatchObject({ score: 0, band: 'calm', note: null });
      expect(desperationScore({ ...calm, lateBills: true }).band).toBe('calm');
      expect(desperationScore({ ...calm, lateBills: true, messageBurst: true }).band).toBe('stretched');
      expect(desperationScore({ ...calm, leftOverPhp: 0, lateBills: true }).band).toBe('stretched');
      const d = desperationScore({ ...calm, leftOverPhp: -500, lateBills: true, lendingApps: 2, urgentMax: true });
      expect(d).toMatchObject({ score: 10, band: 'desperate', note: 'If approved: start amount only; pace rules from day one.' });
      expect(d.reasons.slice(0, 2)).toEqual(['nothing left after rent, bills and debts', '2 lending apps']);
      // Unknown inputs count as no.
      expect(
         desperationScore({
            leftOverPhp: null,
            lateBills: null,
            lendingApps: null,
            lateWithLender: null,
            lenderRepayments: null,
            urgentMax: null,
            needToday: null,
            borrowToRepay: null,
            linkedOrReRegistered: null,
            messageBurst: null
         }).score
      ).toBe(0);
   });
   it('"need it today" wording', () => {
      for (const t of [
         'KAILANGAN KO NA NGAYON please',
         'need it today',
         'i need the money now',
         'asap po',
         'urgent',
         'kinahanglan nako karon'
      ])
         expect(needTodayWording(t), t).toBe(true);
      for (const t of ['mga 12k', 'ngayong buwan', 'last month lang']) expect(needTodayWording(t), t).toBe(false);
   });
});

describe('words that never reach an applicant', () => {
   it('the list has the words the owner named', () => {
      for (const w of ['gambling problem', 'desperate', 'lying', 'lie', 'fake', 'fraud']) expect(BANNED_WORDS).toContain(w);
      expect(hasBannedWord('We think you are lying')).toBe('lying');
      expect(hasBannedWord('Is this a fake payslip?')).toBe('fake');
      expect(hasBannedWord('Do you have a gambling problem?')).toBe('gambling problem');
      expect(hasBannedWord('You believe in yourself')).toBeNull(); // "lie" inside "believe"
   });
   it('no applicant-facing string of the interview uses one', () => {
      const all = applicantStrings();
      expect(all.length).toBeGreaterThan(150);
      for (const t of all) expect(hasBannedWord(t), t).toBeNull();
   });
});
