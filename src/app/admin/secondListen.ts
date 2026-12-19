// Two AIs listened to the same video answer: what the team reads under it (src/app/admin/PreScreeningSection.tsx).
// Worked out on the server (supabase/functions/_shared/secondListener.ts + heardCompare.ts); this only says it. Pure.

export type SecondListenAnswer = {
   q: string;
   audio: string;
   heard: string | null;
   result: 'same' | 'different' | 'cant_say';
   why: Array<'pay' | 'words'>;
   pay: { first: number[]; second: number[]; typed: number[] };
   typed_fits: 'first' | 'second' | null;
};
export type SecondListen = { answers?: SecondListenAnswer[] | null };
export type SecondListenView = { differs: boolean; line: string; heard: string | null };

const pesos = (n: number[]) => n.map((x) => x.toLocaleString('en-US')).join(' and ') || 'no amount';

/** The line under one answer, or null when there is nothing to say (not checked, or the recording changed since). */
export const secondListenView = (s: SecondListen | null | undefined, q: string, audio: string | null | undefined): SecondListenView | null => {
   const a = s?.answers?.find((x) => x.q === q && x.audio === audio);
   if (!a) return null;
   if (a.result === 'same') return { differs: false, line: 'A second AI heard the same.', heard: a.heard };
   if (a.result === 'cant_say') return { differs: false, line: 'A second AI listened too, but there were too few words to compare.', heard: a.heard };
   const what = !a.heard
      ? 'A second AI heard no words here.'
      : a.why.includes('pay')
        ? `Two AIs heard different pay: ${pesos(a.pay.first)}, or ${pesos(a.pay.second)}.`
        : 'Two AIs heard different words.';
   const fits = !a.heard || !a.typed_fits ? '' : ` What they typed fits the ${a.typed_fits === 'first' ? 'first' : 'second'} AI better.`;
   return { differs: true, line: `${what}${fits} Listen before you trust it.`, heard: a.heard };
};
