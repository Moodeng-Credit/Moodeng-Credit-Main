import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { agreed, findGarbled, garbledFlag, garbledLook, garbledWordsOn, wordsOf, type WordsRead, wrongName } from './garbledWords.ts';

const read = (words: string[], names: Array<[string, string]> = []): WordsRead =>
   wordsOf({ wrong_words: words.map((w) => ({ printed: w.split('>')[0], should_be: w.split('>')[1] })), names: names.map(([printed, is]) => ({ printed, is })) });
const FAKE = ['Unfiorm>Uniform', 'Recsived>Received', 'Otners>Others', 'Rewarcs>Rewards'];
const photo = { mime: 'image/jpeg', bytes: new Uint8Array([1]) };

Deno.test('off unless the setting says on', () => {
   assert(!garbledWordsOn([]));
   assert(!garbledWordsOn(null));
   assert(!garbledWordsOn([{ key: 'garbled_words', value: 'off' }]));
   assert(garbledWordsOn([{ key: 'garbled_words', value: ' On ' }]));
});

Deno.test('a known name is right in every way it is written', () => {
   for (const [printed, is] of [
      ['Pag-IBIG', 'Pag-IBIG'], ['PAG IBIG FUND', 'Pag-IBIG'], ['Metro Bank', 'Metrobank'], ['METROBANK - 822', 'Metrobank'],
      ['Phil Health', 'PhilHealth'], ['G-Cash', 'GCash'], ['mari bank', 'MariBank'], ['Maybank', 'MariBank'], ['LandBank', 'Landbank']
   ]) assertEquals(wrongName(printed, is), null, printed);
});

Deno.test('a known name printed wrong is found, a cut-off or another one is not', () => {
   assertEquals(wrongName('Metocbark', 'Metrobank'), 'Metrobank');
   assertEquals(wrongName('Pag-ikig', 'Pag-IBIG'), 'Pag-IBIG');
   assertEquals(wrongName('Maribnak', 'MariBank'), 'MariBank');
   assertEquals(wrongName('Metroban', 'Metrobank'), null); // cut off at the edge
   assertEquals(wrongName('Cash', 'GCash'), null);
   assertEquals(wrongName('Blue Harbor Foods', 'Metrobank'), null); // not that word at all
   assertEquals(wrongName('Metocbark', 'Harbor Rural Bank'), null); // not a name we know
   assertEquals(wrongName('955', 'SSS'), null); // short names are never judged
});

Deno.test('plurals, right words and names are not garbled words', () => {
   assertEquals(read(['Leaves>Leave', 'Leave>Leaves', 'Total>Total', 'OT>Overtime', 'Metocbark>Metrobank', 'Goverment>Government', 'GOVERMENT>Government']).words, [
      { printed: 'Goverment', should_be: 'Government' }
   ]);
});

Deno.test('ordinary misspellings on an honest paper: nothing for anyone', () => {
   const two = read(['Commision>Commission', 'Goverment>Government']);
   const g = agreed(two, two, 1)!;
   assertEquals(g.level, 'note');
   assertEquals(garbledFlag([g], 1), null);
});

Deno.test('three words: a person looks. Four, the same in both reads: refused', () => {
   const three = read(FAKE.slice(0, 3));
   assertEquals(garbledFlag([agreed(three, three, 1)!], 1)?.severity, 'orange');
   const four = read(FAKE);
   const flag = garbledFlag([agreed(four, four, 2)!], 3)!;
   assertEquals([flag.code, flag.severity], ['garbled_print', 'red']);
   assert(flag.detail.includes('on photo 2'));
   // Only one read saw the fourth: not counted.
   assertEquals(agreed(four, three, 1)?.level, 'look');
   // The reads saw different words: our reading is off, not the paper.
   assertEquals(agreed(four, read(['Signsture>Signature', 'Fised>Fixed', 'fufther>further', 'Nentax>Nontax']), 1), null);
});

Deno.test('one wrong name alone is for a person; with more wrong print the paper is refused', () => {
   const one: Array<[string, string]> = [['Metocbark', 'Metrobank']];
   assertEquals(agreed(read([], one), read([], one), 1)?.level, 'look');
   const words = FAKE.slice(0, 2);
   assertEquals(agreed(read(words, one), read(words, one), 1)?.level, 'fake');
   const two: Array<[string, string]> = [...one, ['Pag-ikig', 'Pag-IBIG']];
   assertEquals(agreed(read([], two), read([], two), 1)?.level, 'fake');
   // The same name wrong in two ways is one name.
   const same: Array<[string, string]> = [['Pag-ikig', 'Pag-IBIG'], ['Pag-IOIG', 'Pag-IBIG']];
   assertEquals(agreed(read([], same), read([], same), 1)?.level, 'look');
});

Deno.test('a half-covered logo is cleared by the same name printed right elsewhere on the photo', () => {
   const covered = read([], [['MariRank', 'MariBank'], ['MariBank', 'MariBank']]);
   assertEquals(agreed(covered, covered, 1), null);
   // Only one of the reads copied the right one: still cleared.
   assertEquals(agreed(read([], [['MariRank', 'MariBank']]), covered, 1), null);
});

Deno.test('a clean photo is read once, a suspect one twice, and a failed read finds nothing', async () => {
   let calls = 0;
   const with_ = (r: WordsRead | null) => () => (calls++, Promise.resolve(r));
   assertEquals(await findGarbled([photo], with_(read(['Commision>Commission']))), []);
   assertEquals(calls, 1);
   calls = 0;
   assertEquals((await findGarbled([photo], with_(read(FAKE)))).map((g) => g.level), ['fake']);
   assertEquals(calls, 2);
   assertEquals(await findGarbled([photo], with_(null)), []);
   assertEquals(await findGarbled([photo], () => Promise.reject(new Error('down'))), []);
   assertEquals((await garbledLook([photo], () => Promise.resolve(null))).flag, null);
   assertEquals((await garbledLook([], () => Promise.reject(new Error('never asked')))).flag, null);
});

Deno.test('odd answers from the reader never break it', () => {
   for (const raw of [{}, { wrong_words: 'none', names: null }, { wrong_words: [null, 3, {}], names: [{}] }]) assertEquals(wordsOf(raw as Record<string, unknown>).words, []);
});
