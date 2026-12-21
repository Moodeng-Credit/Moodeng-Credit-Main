// Two AIs listened to the same recording: did they hear the same thing? (secondListener.ts; George 2026-12-19:
// "triangle of truth": Gemini, a speech-only AI, and what the borrower typed.) Plain counting in code, no third AI.
//
//   pay    the money amounts each one wrote down. Different = each has an amount the other has not, or only one
//          heard an amount at all. 1% apart still counts as the same (5,123 and 5,100); 5,200 and 5,100 does not.
//   words  how many of the longer words both wrote down, a letter or two off allowed (spelling by ear). Their own
//          name is left out: both AIs spell Filipino names their own way.
// Too few words = "can't say", never "different". Pure: no I/O, no clock.

export type HeardWhy = 'pay' | 'words';
export type HeardResult = {
   result: 'same' | 'different' | 'cant_say';
   why: HeardWhy[];
   /** Amounts each one heard, and the ones they typed. */
   pay: { first: number[]; second: number[]; typed: number[] };
   /** 0–1: how many of the longer words both wrote down. Null = too few to say. */
   shared: number | null;
   /** Which of the two fits what they typed better (job words and pay). Null = both alike, or nothing typed to go by. */
   typed_fits: 'first' | 'second' | null;
};

/** Under this share of common words the two heard different things. From four real clips (2026-12-19): the two clear ones shared 0.95, the two hard ones 0.46 and 0.47. */
export const SAME_WORDS = 0.6;
/** Fewer longer words than this on either side: no say about the words. */
const MIN_WORDS = 4;
const PAY_SAME = 0.01;

const UNITS: Record<string, number> = {
   zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
   thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
   twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90
};
const SCALE: Record<string, number> = { thousand: 1000, million: 1_000_000 };
/** Words next to a number that make it money. */
const MONEY_CUE = new Set(
   'php peso pesos piso salary sahod sweldo suweldo income kita earn earning earns earned kinikita daily weekly monthly day week month araw linggo buwan gaji upah rupiah'.split(' ')
);

const DATE_CUE = new Set(
   `in since from until year noong nung taong mula sejak tahun january february march april may june july august september october november december
    enero pebrero marso abril mayo hunyo hulyo agosto setyembre oktubre nobyembre disyembre`.split(/\s+/)
);

const plain = (s: string) =>
   s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/₱/g, ' php ')
      // "5, 900": a thousands comma with a space after it.
      .replace(/(\d),\s?(?=\d{3}(?!\d))/g, '$1,')
      .replace(/[’']/g, '');

type Token = { text: string; value: number | null; comma: boolean };
/** Words and numbers in order; "twenty-eight thousand five hundred", "20k" and "28,500" all become one number. */
const tokensOf = (s: string): Token[] => {
   const raw = plain(s).match(/\d+(?:,\d+)*(?:\.\d+)?\s?k\b|\d+(?:,\d+)*(?:\.\d+)?|[a-z]+/g) ?? [];
   const out: Token[] = [];
   for (let i = 0; i < raw.length; ) {
      const t = raw[i];
      if (/^\d/.test(t)) {
         let value = Number(t.replace(/[,\sk]/g, '')) * (/k$/.test(t) ? 1000 : 1);
         i += 1;
         if (SCALE[raw[i]]) value *= SCALE[raw[i++]];
         out.push({ text: t, value, comma: /,|k$/.test(t) });
         continue;
      }
      if (t in UNITS) {
         let total = 0;
         let part = 0;
         let big = false;
         for (; i < raw.length; i++) {
            const w = raw[i];
            if (w in UNITS) {
               // "ten and twenty-five", "nine eight": two numbers, not one sum.
               const last = raw[i - 1];
               if (part % 100 && last in UNITS && !(UNITS[last] >= 20 && UNITS[w] < 10)) break;
               part += UNITS[w];
            } else if (w === 'hundred' && part) {
               part *= 100;
               big = true;
            } else if (SCALE[w] && part) {
               total += part * SCALE[w];
               part = 0;
               big = true;
            } else break;
         }
         out.push({ text: String(total + part), value: total + part, comma: big });
         continue;
      }
      out.push({ text: t, value: null, comma: false });
      i += 1;
   }
   return out;
};

/** The money amounts in what was said or typed: never an age, a date or a year. Pure. */
export const moneyIn = (s: string | null | undefined): number[] => {
   const t = tokensOf(s ?? '');
   const out = new Set<number>();
   t.forEach((x, i) => {
      if (x.value == null || x.value < 100) return;
      const near = [t[i - 2], t[i - 1], t[i + 1], t[i + 2], t[i + 3]].some((n) => n && n.value == null && MONEY_CUE.has(n.text));
      const year = !x.comma && x.value >= 1950 && x.value <= 2035;
      // "May 25, 2026", "since 2024": a year, also when the next words are about pay.
      const before = t[i - 1];
      if (year && before && (before.value != null || DATE_CUE.has(before.text))) return;
      if (x.value >= 1000 && !year ? true : near) out.add(x.value);
   });
   return [...out];
};

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(a, b) * PAY_SAME;
const missing = (from: number[], other: number[]) => from.filter((a) => !other.some((b) => close(a, b)));

const COMMON = new Set(
   `about after also because been being currently doing from have having here hello into just like little more much name need only other some that
    them then there they this very want well were what when where which while will with work working works would year years your good morning afternoon evening
    thank moodeng
    akin aking amin ating dahil dito doon gusto hanggang inyo itong kami kanila kasi kaya kayo lang lamang mayroon meron mula muna naman namin natin ngayon ngayong nila ninyo
    noong nung opo para pero pong rito sana saan siya sila tapos yung bale bali kumbaga nako
    adalah dengan saya yang untuk dari dan sudah sebagai nama bekerja`.split(/\s+/)
);
/** The longer words, each once, without numbers, small words and their own name. */
const wordsOf = (s: string, name: string | null | undefined): string[] => {
   const own = new Set((plain(name ?? '').match(/[a-z]+/g) ?? []).filter((w) => w.length >= 3));
   return [...new Set(tokensOf(s).flatMap((t) => (t.value == null && t.text.length >= 4 && !COMMON.has(t.text) && !own.has(t.text) ? [t.text] : [])))];
};

const distance = (a: string, b: string): number => {
   let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
   for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row;
   }
   return prev[b.length];
};
/** The same word, a letter or two off when it is long enough. */
const alike = (a: string, b: string) => {
   if (a === b) return true;
   const n = Math.min(a.length, b.length);
   return n >= 5 && Math.abs(a.length - b.length) <= 2 && distance(a, b) <= (n >= 8 ? 2 : 1);
};
const found = (from: string[], inside: string[]) => from.filter((a) => inside.some((b) => alike(a, b))).length;

/** How well one version fits what they typed: job words found, and a typed amount that fits a heard one. */
const fit = (heard: string, pay: number[], typedWords: string[], typedPay: number[]) => {
   // They say it per day, per week or per half month and type it per month, or the other way round.
   const month = (n: number) => [n, n * 2, (n * 52) / 12, n * 22, n * 26];
   const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(a, b) * 0.05;
   const payFits = pay.some((a) => typedPay.some((b) => month(a).some((m) => near(m, b)) || month(b).some((m) => near(m, a))));
   return found(typedWords, wordsOf(heard, null)) + (payFits ? 1 : 0);
};

export const compareHeard = (input: {
   /** What Gemini wrote down, what the speech AI wrote down. Null or empty = heard nothing. */
   first: string | null;
   second: string | null;
   /** What they typed about their job and pay. */
   typed?: string[];
   name?: string | null;
}): HeardResult => {
   const first = input.first?.trim() ?? '';
   const second = input.second?.trim() ?? '';
   const typed = (input.typed ?? []).join(' . ');
   const pay = { first: moneyIn(first), second: moneyIn(second), typed: moneyIn(typed) };
   const a = wordsOf(first, input.name);
   const b = wordsOf(second, input.name);
   const why: HeardWhy[] = [];

   const onlyOne = pay.first.length > 0 !== pay.second.length > 0;
   const apart = missing(pay.first, pay.second).length > 0 && missing(pay.second, pay.first).length > 0;
   // One heard nothing at all: the words below say so, the pay is not a second finding.
   if (first && second && (onlyOne || apart)) why.push('pay');

   let shared: number | null = null;
   if (Math.max(a.length, b.length) >= MIN_WORDS && (Math.min(a.length, b.length) >= MIN_WORDS || !first || !second)) {
      shared = Math.round(((found(a, b) + found(b, a)) / (a.length + b.length)) * 100) / 100;
      if (shared < SAME_WORDS) why.push('words');
   }

   const typedWords = wordsOf(typed, null);
   const fits = { first: fit(first, pay.first, typedWords, pay.typed), second: fit(second, pay.second, typedWords, pay.typed) };
   const agreedPay = pay.first.length > 0 && pay.second.length > 0 && !apart;
   return {
      result: why.length ? 'different' : shared != null || agreedPay ? 'same' : 'cant_say',
      why,
      pay,
      shared,
      typed_fits: !why.length || fits.first === fits.second ? null : fits.first > fits.second ? 'first' : 'second'
   };
};
