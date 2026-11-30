import { describe, expect, it } from 'vitest';

import {
   isDontKnow,
   isEmojiOnly,
   isRefuse,
   isSame,
   looksPasted,
   monthsOf,
   parseAmount,
   parseFollow,
   parseGap,
   parseHousehold,
   parseOptionPick,
   parsePayday,
   parseProofOwn,
   parseSource,
   parseWorkKind,
   parseYesNo
} from '@/lib/intake/interviewParse';

// Real-world answer spellings. Each row: what they typed → pesos a month (null = the unit is asked back,
// 'none' = no amount in it).
const AMOUNTS: Array<[string, number | null | 'none']> = [
   ['12k', 12_000],
   ['12K', 12_000],
   ['12 k', 12_000],
   ['12,000', 12_000],
   ['12000', 12_000],
   ['₱12 000', 12_000],
   ['₱12,000.00', 12_000],
   ['P12,000', 12_000],
   ['php 12000', 12_000],
   ['12.000', 12_000],
   ['12.5k', 12_500],
   ['12-15k', 12_000],
   ['12 - 15k', 12_000],
   ['12k-15k', 12_000],
   ['10,000 - 15,000', 10_000],
   ['10 to 12 thousand pesos po monthly sir', 10_000],
   ['10k hanggang 12k', 10_000],
   ['minsan 8k minsan 12k', 8_000],
   ['8k or 9k', 8_000],
   ['dose mil', 12_000],
   ['kinse mil', 15_000],
   ['bente mil', 20_000],
   ['bente singko mil', 25_000],
   ['trenta mil', 30_000],
   ['disiotso mil po', 18_000],
   ['sampung libo', 10_000],
   ['labindalawang libo', 12_000],
   ['dalawampung libo', 20_000],
   ['limang libo', 5_000],
   ['napulo ka libo', 10_000],
   ['dose mil akong sweldo matag bulan', 12_000],
   ['twelve thousand', 12_000],
   ['fifteen thou', 15_000],
   ['15 thou', 15_000],
   ['15 thousand', 15_000],
   ['mga 12', 12_000],
   ['mga 12 po', 12_000],
   ['around 15', 15_000],
   ['more or less 10', 10_000],
   ['kinse', 15_000],
   ['12k+ incentives', 12_000],
   ['mga 12k po sir kada buwan, depende sa OT', 12_000],
   ['Ang naiiwan po sa akin ay nasa 12,000 pesos monthly', 12_000],
   ['1.2k per week', 4_800],
   ['3k weekly', 12_000],
   ['3,000 kada linggo', 12_000],
   ['500 a day', 11_000],
   ['500/day', 11_000],
   ['arawan 550', 12_100],
   ['550 kada araw', 12_100],
   ['isang libo kada araw', 22_000],
   ['5 hundred daily', 11_000],
   ['limang daan araw-araw', 11_000],
   ['6k kada kinsenas', 12_000],
   ['₱6,500 kada kinsenas plus OT', 13_000],
   ['6500 every 15 and 30', 13_000],
   ['7k per cutoff', 14_000],
   ['240k a year', 20_000],
   ['12k monthly for 3 months', 12_000],
   ['545', null],
   ['800', null],
   ['2,500', null],
   ['3000', 3_000],
   ['hello po', 'none'],
   ['kinsenas katapusan', 'none'],
   ['every 15th and 30th', 'none'],
   ['asawa at 2 anak', 'none'],
   ['3 months', 'none'],
   ['09171234567', 'none']
];

describe('income interview parser: amounts', () => {
   it.each(AMOUNTS)('%s', (text, want) => {
      const got = parseAmount(text);
      if (want === 'none') expect(got).toBeNull();
      else {
         expect(got, text).not.toBeNull();
         expect(got!.monthly).toBe(want);
      }
   });
   it('marks ranges, guesses and thousands', () => {
      expect(parseAmount('12-15k')).toMatchObject({ range: true, php: 12_000 });
      expect(parseAmount('mga 12')).toMatchObject({ approx: true, assumedK: true });
      expect(parseAmount('500 a day')).toMatchObject({ per: 'day', php: 500, assumedK: false });
      expect(parseAmount('18k a month for 3 months')?.months).toBe(3);
      expect(monthsOf('tatlong buwan')).toBe(3);
      expect(monthsOf('1 year')).toBe(12);
   });
});

const YES = [
   'oo',
   'Oo po',
   'opo',
   'yes',
   'Yes po',
   'yup',
   'sige',
   'tama',
   'meron',
   'meron po',
   'mayroon',
   'naa',
   'o',
   'ok',
   '👍',
   '✅',
   'oo naman'
];
const NO = ['hindi', 'Hindi po', 'di', 'dili', 'wala', 'wala po', 'wla', 'none', 'no', 'nope', 'wala pa', '👎', '❌'];
const DONT = [
   'di ko alam',
   'hindi ko alam',
   'Hindi ko po alam',
   'ewan',
   'ewan ko',
   'ewan ko po',
   'idk',
   'i dont know',
   "I don't know",
   'not sure',
   'di sure',
   'hindi ako sigurado',
   'ambot',
   'ambot lang',
   'wa ko kabalo',
   'di ko matandaan',
   '🤷'
];
const SAME = [
   'same',
   'same pa rin',
   'ganun pa rin',
   'ganon pa rin',
   'ganun parin po',
   'pareho',
   'parehas lang',
   'mao gihapon',
   'as before',
   'yung dati',
   'walang pagbabago'
];

describe('income interview parser: yes / no / don’t know / same', () => {
   it.each(YES)('yes: %s', (t) => expect(parseYesNo(t)).toBe('yes'));
   it.each(NO)('no: %s', (t) => expect(parseYesNo(t)).toBe('no'));
   it.each(DONT)('don’t know: %s', (t) => {
      expect(isDontKnow(t)).toBe(true);
      expect(parseYesNo(t)).toBeNull();
   });
   it.each(SAME)('same: %s', (t) => expect(isSame(t)).toBe(true));
   it('does not see yes / no inside other words', () => {
      for (const t of ['school', 'noon pa', 'dito ako', 'okra', 'notebook', 'oops']) expect(parseYesNo(t), t).toBeNull();
      expect(isSame('samgyup')).toBe(false);
      expect(isDontKnow('alam ko')).toBe(false);
   });
   it('refusals and emoji', () => {
      for (const t of ['secret', 'ayoko', 'ayaw ko sabihin', 'private yan', 'no comment', 'skip']) expect(isRefuse(t), t).toBe(true);
      expect(isRefuse('12k')).toBe(false);
      for (const t of ['🙏🙏', '...', '😂', '', '  ']) expect(isEmojiOnly(t), t).toBe(true);
      expect(isEmojiOnly('ok 👍')).toBe(false);
   });
});

describe('income interview parser: payday, source, household, proof, gap', () => {
   it.each([
      ['kinsenas', 'd1530'],
      ['kinsenas katapusan', 'd1530'],
      ['every 15 and 30', 'd1530'],
      ['15/30', 'd1530'],
      ['15th and 30th', 'd1530'],
      ['twice a month', 'd1530'],
      ['katapusan', 'end'],
      ['tuwing katapusan', 'end'],
      ['monthly', 'end'],
      ['end of the month', 'end'],
      ['weekly', 'week'],
      ['kada sabado', 'week'],
      ['lingguhan', 'week'],
      ['every Friday', 'week'],
      ['arawan', 'day'],
      ['araw-araw', 'day'],
      ['daily po', 'day'],
      ['adlaw-adlaw', 'day'],
      ['pabago-bago po', 'changes'],
      ['depende', 'changes'],
      ['walang fixed', 'changes'],
      ['pagtapos ng project', 'project'],
      ['pakyawan', 'project'],
      ['12k', null]
   ] as Array<[string, string | null]>)('payday: %s', (t, want) => expect(parsePayday(t)).toBe(want));

   it.each([
      ['empleyado po ako sa factory', 'job'],
      ['call center agent', 'job'],
      ['construction worker', 'job'],
      ['may trabaho ako', 'job'],
      ['nagtitinda ako ng ulam sa palengke', 'sell'],
      ['sari-sari store', 'sell'],
      ['online selling', 'sell'],
      ['may maliit na negosyo', 'sell'],
      ['grab rider', 'sell'],
      ['padala ng asawa ko na OFW', 'family'],
      ['galing sa anak ko', 'family'],
      ['my husband sends money', 'family'],
      ['pension sa SSS', 'pension'],
      ['4ps', 'pension'],
      ['wala akong trabaho ngayon', 'none'],
      ['estudyante pa', 'none'],
      ['tambay', 'none'],
      ['ok', null]
   ] as Array<[string, string | null]>)('source: %s', (t, want) => expect(parseSource(t)).toBe(want));

   it.each([
      ['ako lang', 'me'],
      ['just me', 'me'],
      ['mag-isa', 'me'],
      ['asawa ko at 1 anak', 'few'],
      ['asawa at 3 anak', 'many'],
      ['akong asawa ug 1 anak', 'few'],
      ['2 anak', 'few'],
      ['nanay at tatay ko', 'few'],
      ['5 kami', 'many'],
      ['tatlong anak', 'many'],
      ['3', 'many'],
      ['wala', 'me']
   ] as Array<[string, string]>)('household: %s', (t, want) => expect(parseHousehold(t)?.id).toBe(want));

   it('work kinds', () => {
      expect(parseWorkKind('mason sa construction')).toBe('construction');
      expect(parseWorkKind('ako ang foreman')).toBe('foreman');
      expect(parseWorkKind('tricycle driver')).toBe('driver');
      expect(parseWorkKind('nagtitinda ng gulay')).toBe('vendor');
      expect(parseWorkKind('teacher')).toBe('office');
      expect(parseWorkKind('hello')).toBeNull();
   });
   it('proof: theirs and recent', () => {
      expect(parseProofOwn('oo akin yan, last month lang')?.id).toBe('mine_recent');
      expect(parseProofOwn('akin pero luma na')?.id).toBe('mine_old');
      expect(parseProofOwn('sa asawa ko yan')?.id).toBe('not_mine');
      expect(parseProofOwn('hindi')).toMatchObject({ id: 'not_mine', partial: true });
      expect(parseProofOwn('ha?')).toBeNull();
   });
   it('said ≠ shown', () => {
      expect(parseGap('benta po yun, hindi pa bawas ang puhunan')).toBe('sales');
      expect(parseGap('cash lang binibigay ng amo')).toBe('cash');
      expect(parseGap('nasa ibang account, sa maya')).toBe('other_account');
      expect(parseGap('tama yung nasa papel')).toBe('proof_right');
      expect(parseGap('ewan')).toBeNull();
   });
   it('follow-up answers', () => {
      expect(parseFollow('ako po ang foreman, binabayaran ko ang 4 na tauhan ko diyan')).toEqual({ id: 'team' });
      expect(parseFollow('6 months po pala yan')).toEqual({ id: 'months', months: 6 });
      expect(parseFollow('bayad po yan sa 3 buwan na trabaho')).toEqual({ id: 'months', months: 3 });
      expect(parseFollow('utang yan ng kapatid ko')).toEqual({ id: 'not_pay' });
      expect(parseFollow('arawan po ang bayad')).toEqual({ id: 'daily' });
      expect(parseFollow('hmm')).toBeNull();
   });
   it('numbered replies and pasted answers', () => {
      const labels = ['Walang utang', 'Meron, wala pang ₱1,000 kada buwan', 'Meron, ₱1,000 hanggang ₱3,000'];
      expect(parseOptionPick('2', labels)).toBe(1);
      expect(parseOptionPick('2.', labels)).toBe(1);
      expect(parseOptionPick('4', labels)).toBeNull();
      expect(parseOptionPick('walang utang', labels)).toBe(0);
      expect(parseOptionPick('12k', labels)).toBeNull();
      const ai =
         'As a dedicated office staff member, I consistently fulfil my professional responsibilities; furthermore, I am committed to meeting all of my financial obligations responsibly. My employer compensates me on a semi-monthly basis.';
      expect(looksPasted(ai, 4000)).toBe(true);
      expect(looksPasted('mga 12k po kada buwan', 3000)).toBe(false);
      expect(
         looksPasted(
            'nagtitinda po ako ng ulam sa palengke araw araw tapos yung kita ko mga 500 kada araw depende sa dami ng bumibili minsan mas mababa pag maulan kasi konti tao',
            60_000
         )
      ).toBe(false);
   });
});
