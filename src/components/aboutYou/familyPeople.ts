import type { AboutGender } from '@/lib/aboutYou';

// The people on the "About you" stage (FamilyStage.tsx): their pictures, how tall each one stands, and who stands
// where. New drawings: put them in public/hippos/about-you/people/ and run `node scripts/about-you-people.mjs`; it
// checks them and writes the ratios and the PLACEHOLDER list below.

/** `height`: on the stage, in CSS px. `ratio`: the picture's width divided by its height. */
type Person = { src: string; height: number; ratio: number };

export const PEOPLE = {
   'you-woman': { src: '/hippos/about-you/people/you-woman.webp', height: 92, ratio: 0.726 },
   'you-man': { src: '/hippos/about-you/people/you-man.webp', height: 98, ratio: 0.678 },
   lola: { src: '/hippos/about-you/people/lola.webp', height: 80, ratio: 0.675 },
   lolo: { src: '/hippos/about-you/people/lolo.webp', height: 86, ratio: 0.651 },
   ate: { src: '/hippos/about-you/people/ate.webp', height: 84, ratio: 0.538 },
   kuya: { src: '/hippos/about-you/people/kuya.webp', height: 90, ratio: 0.489 },
   tita: { src: '/hippos/about-you/people/tita.webp', height: 88, ratio: 0.668 },
   kid1: { src: '/hippos/about-you/people/kid1.webp', height: 58, ratio: 0.662 },
   kid2: { src: '/hippos/about-you/people/kid2.webp', height: 64, ratio: 0.631 },
   kid3: { src: '/hippos/about-you/people/kid3.webp', height: 46, ratio: 0.835 },
   kid4: { src: '/hippos/about-you/people/kid4.webp', height: 68, ratio: 0.541 },
   kid5: { src: '/hippos/about-you/people/kid5.webp', height: 38, ratio: 0.747 }
} satisfies Record<string, Person>;

export type PersonKey = keyof typeof PEOPLE;

/** Pictures that are still grey stand-ins, not the real drawings. Must be empty before this goes live. */
export const PLACEHOLDER: readonly string[] = [];

/** `x`: from the group's centre to the middle of the person, in px. `order`: who comes in first, from 0. */
export type OnStage = { key: PersonKey; x: number; row: 'back' | 'you' | 'front'; order: number };

const KIDS: readonly (readonly [PersonKey, number])[] = [
   ['kid1', -28],
   ['kid2', 28],
   ['kid3', -64],
   ['kid4', 64],
   ['kid5', 0]
];
// We do not know who their people are: always the same five, in this order. Far enough apart that every face shows
// beside your hat and shoulders (the real figures are wider than a plain body).
const OTHERS: readonly (readonly [PersonKey, number])[] = [
   ['lola', 56],
   ['lolo', -56],
   ['ate', 100],
   ['kuya', -100],
   ['tita', 142]
];

// The same people when we do know who is at home. Each one keeps their side, as above; a side has no gaps, so someone
// new close to you pushes the ones behind them outwards.
const RIGHT_OF_YOU: readonly PersonKey[] = ['lola', 'ate', 'tita'];
const FROM_YOU = [56, 100, 142] as const;

/** The narrowest stage (a 320 px phone, less a little air at both ends): a group that fits here fits everywhere. */
export const STAGE_ROOM = 236;

/** The group: `x` shifted so that everybody together is centred, `scale` under 1 only when they are too wide. */
export type Group = { people: OnStage[]; scale: number };

const centred = (people: readonly Omit<OnStage, 'order'>[]): Group => {
   const half = (key: PersonKey) => (PEOPLE[key].height * PEOPLE[key].ratio) / 2;
   const left = Math.min(...people.map(({ key, x }) => x - half(key)));
   const right = Math.max(...people.map(({ key, x }) => x + half(key)));
   const middle = (left + right) / 2;
   return {
      people: people.map((person, order) => ({ ...person, x: Math.round(person.x - middle), order })),
      scale: Math.min(1, STAGE_ROOM / (right - left))
   };
};
const youAre = (gender: AboutGender | null): PersonKey => (gender === 'male' ? 'you-man' : 'you-woman');
const kidsInFront = (kids: number | null) => KIDS.slice(0, kids ?? 0).map(([key, x]) => ({ key, x, row: 'front' as const }));

/**
 * Who stands where. Without a gender the woman's figure still holds the middle (the stage draws it as a silhouette).
 */
export function familyOnStage({ gender, kids, others }: { gender: AboutGender | null; kids: number | null; others: number | null }): Group {
   return centred([
      { key: youAre(gender), x: 0, row: 'you' },
      ...kidsInFront(kids),
      ...OTHERS.slice(0, others ?? 0).map(([key, x]) => ({ key, x, row: 'back' as const }))
   ]);
}

/** Who lives at home, counted apart. */
export type Home = { kids: number | null; partner: number | null; parents: number | null; otherFamily: number | null };

/**
 * The same stage for a card that asks who is who: partner, parents (at most 2), other family (at most 3), then the kids.
 * The partner is the other one of the two "you" figures, so without a gender there is none.
 */
export function familyFromHome({ gender, kids, partner, parents, otherFamily }: Home & { gender: AboutGender | null }): Group {
   const back: PersonKey[] = [
      ...(gender && partner ? [youAre(gender === 'male' ? 'female' : 'male')] : []),
      ...(['lola', 'lolo'] as const).slice(0, parents ?? 0),
      ...(['ate', 'kuya', 'tita'] as const).slice(0, otherFamily ?? 0)
   ];
   const right = back.filter((key) => RIGHT_OF_YOU.includes(key));
   const left = back.filter((key) => !RIGHT_OF_YOU.includes(key));
   return centred([
      { key: youAre(gender), x: 0, row: 'you' },
      ...back.map((key) => ({
         key,
         x: right.includes(key) ? FROM_YOU[right.indexOf(key)] : -FROM_YOU[left.indexOf(key)],
         row: 'back' as const
      })),
      ...kidsInFront(kids)
   ]);
}

/** Someone the stage draws: standing there, or on the way out. `wait`: how many newcomers hop in before this one. */
export type CastMember = OnStage & { wait: number; leaving: boolean };

/** The stage after a tap: who stays slides, who is new hops in one after another, who is gone shrinks where they stood. */
export function nextCast(before: readonly CastMember[], people: readonly OnStage[]): CastMember[] {
   let newcomers = 0;
   const here = people.map((person) => {
      const was = before.find(({ key, leaving }) => key === person.key && !leaving);
      return { ...person, leaving: false, wait: was ? was.wait : newcomers++ };
   });
   const gone = before.filter(({ key }) => !people.some((person) => person.key === key)).map((member) => ({ ...member, leaving: true }));
   return [...here, ...gone];
}
