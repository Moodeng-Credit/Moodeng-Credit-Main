import type { AdsGroupMeta, AdsMeta, AdsReport, AdsSlice, AdsSource, ClockRow, StepCounts } from '@/app/admin/ads/spendModel';

// Made-up numbers for tests and for looking at the page without the database. Not our real ones: this repo is public.

const meta = (spend: number, shown: number, clicks: number, opened: number, signups: number, chats: number): AdsMeta => ({
   spend,
   shown,
   clicks,
   opened,
   signups,
   chats
});
const steps = (...n: [number, number, number, number, number, number, number]): StepCounts => ({
   account: n[0],
   messenger: n[1],
   finished: n[2],
   // Made up from the others: some get a yes without an interview.
   booked: Math.round(n[2] * 0.5),
   interview: Math.round(n[2] * 0.25),
   approved: n[3],
   request: n[4],
   funded: n[5],
   repaid: n[6]
});
/** Places: Meta tells only what was spent, shown and clicked. */
const place = (spend: number, shown: number, clicks: number): AdsGroupMeta => ({
   spend,
   shown,
   clicks,
   opened: null,
   signups: null,
   chats: null
});
// Most of those without the tag came from Facebook too.
const most = (all: number, tagged: number) => Math.round(tagged + (all - tagged) * 0.85);
const between = (all: StepCounts, tagged: StepCounts) =>
   Object.fromEntries(Object.entries(all).map(([key, n]) => [key, most(n, tagged[key as keyof StepCounts])])) as unknown as StepCounts;
const slice = (
   key: string,
   label: string,
   m: AdsGroupMeta | null,
   all: StepCounts | null,
   tagged: StepCounts | null,
   late = 0
): AdsSlice => ({
   key,
   label,
   meta: m,
   people: all && tagged ? { all, tagged, facebook: between(all, tagged) } : null,
   late
});

const sample = {
   poster: '1/sample.jpg',
   headline: 'A short headline',
   words: 'A sample text of an ad.\nIt has a second line.',
   button: 'Apply now'
};

/** Time of day: one text per hour from midnight on, one digit per person = how far that person got. More in the evening. */
const CLOCK_STEPS = [
   ...['33211', '421', '21', '1', '2', '31'],
   ...['321', '3211', '43221', '3211'],
   ...['3221', '43211', '533211', '2211'],
   ...['4321', '3221', '53321', '643211'],
   ...['654332211', '76544332211', '7543322111'],
   ...['643322111', '54332211', '43211']
];
const CLOCK_SOURCES: AdsSource[] = [
   ...(['ad', 'facebook', 'facebook', 'ad', 'facebook'] as const),
   ...(['facebook', 'other', 'facebook', 'unknown', 'facebook'] as const)
];
const clock = CLOCK_STEPS.flatMap((reached, hour) => [...reached].map((step) => ({ hour, step: Number(step) }))).map(
   ({ hour, step }, i): ClockRow => [
      hour,
      `2026-03-${String(((i * 5) % 14) + 1).padStart(2, '0')}`,
      CLOCK_SOURCES[i % CLOCK_SOURCES.length],
      step,
      step === 3 && i % 2 === 0,
      step === 6 && hour === 21
   ]
);

export const adsFixture: AdsReport = {
   from: '2026-03-01',
   to: '2026-03-14',
   adsStarted: '2026-03-01',
   readAt: '2026-03-14T06:40:00Z',
   readError: null,
   thbPerUsd: 32,
   dailyBudget: 200,
   targetUsd: 5,
   meta: meta(2614, 18420, 1312, 1144, 402, 188),
   people: {
      all: steps(436, 301, 124, 31, 22, 16, 5),
      tagged: steps(142, 88, 37, 9, 7, 4, 1),
      facebook: between(steps(436, 301, 124, 31, 22, 16, 5), steps(142, 88, 37, 9, 7, 4, 1))
   },
   notDueYet: 9,
   firstDueOn: '2026-03-19',
   late: 2,
   interviewsAhead: 6,
   interviewsMissed: 11,
   lentUsd: 230,
   hoursTo: { finished: 3.4, interview: 30, funded: 52 },
   reach: { people: 9800, times: 1.88 },
   days: Array.from({ length: 14 }, (_, i) => {
      const wave = [0.7, 0.9, 1.1, 1, 0.8, 1.3, 1.2, 0.9, 1, 1.1, 0.6, 1.2, 1.4, 0.8][i];
      return {
         day: `2026-03-${String(i + 1).padStart(2, '0')}`,
         ...meta(
            Math.round(186.7 * wave),
            Math.round(1315 * wave),
            Math.round(94 * wave),
            Math.round(82 * wave),
            Math.round(29 * wave),
            Math.round(13 * wave)
         ),
         accounts: Math.round(31 * wave),
         tagged: Math.round(10 * wave),
         facebook: Math.round(28 * wave)
      };
   }),
   slices: {
      age: [
         slice('18-24', '18 to 24', meta(900, 7200, 560, 480, 150, 70), steps(150, 98, 30, 5, 3, 2, 0), steps(52, 30, 9, 1, 1, 0, 0), 1),
         slice(
            '25-34',
            '25 to 34',
            meta(1100, 7400, 520, 460, 172, 84),
            steps(196, 141, 66, 18, 14, 10, 4),
            steps(64, 42, 20, 6, 5, 3, 1),
            1
         ),
         slice('35-44', '35 to 44', meta(444, 2900, 180, 158, 62, 27), steps(70, 50, 24, 7, 5, 4, 1), steps(22, 14, 7, 2, 1, 1, 0)),
         slice('45-54', '45 to 54', meta(170, 920, 52, 46, 18, 7), steps(20, 12, 4, 1, 0, 0, 0), steps(4, 2, 1, 0, 0, 0, 0))
      ],
      gender: [
         slice(
            'female',
            'Women',
            meta(1580, 10900, 800, 700, 251, 118),
            steps(268, 190, 82, 21, 15, 11, 4),
            steps(88, 56, 25, 6, 5, 3, 1),
            1
         ),
         slice('male', 'Men', meta(1034, 7520, 512, 444, 151, 70), steps(168, 111, 42, 10, 7, 5, 1), steps(54, 32, 12, 3, 2, 1, 0), 1)
      ],
      place: [
         slice('metro manila', 'Metro Manila', place(980, 6400, 470), steps(170, 122, 58, 16, 12, 9, 3), steps(58, 38, 18, 5, 4, 3, 1), 1),
         slice('calabarzon', 'Calabarzon', place(610, 4500, 330), steps(101, 70, 27, 7, 5, 4, 1), steps(33, 20, 8, 2, 2, 1, 0), 1),
         slice('central luzon', 'Central Luzon', place(420, 3100, 220), steps(68, 45, 17, 4, 3, 2, 1), steps(21, 12, 5, 1, 1, 0, 0)),
         slice('central visayas', 'Central Visayas', place(394, 2800, 190), steps(60, 41, 15, 3, 2, 1, 0), steps(19, 12, 4, 1, 0, 0, 0)),
         slice('unknown', 'Not known', null, steps(37, 23, 7, 1, 0, 0, 0), steps(11, 6, 2, 0, 0, 0, 0))
      ],
      phone: [
         slice(
            'android',
            'Android',
            meta(1980, 14300, 1010, 880, 310, 149),
            steps(338, 238, 96, 23, 16, 12, 4),
            steps(108, 69, 29, 7, 5, 3, 1),
            2
         ),
         slice('ios', 'iPhone', meta(610, 3900, 290, 254, 90, 38), steps(90, 58, 26, 8, 6, 4, 1), steps(33, 18, 8, 2, 2, 1, 0)),
         slice('desktop', 'Computer', meta(24, 220, 12, 10, 2, 1), steps(8, 5, 2, 0, 0, 0, 0), steps(1, 1, 0, 0, 0, 0, 0))
      ],
      where_shown: [
         slice('facebook feed', 'Facebook, feed', meta(1490, 9800, 760, 670, 244, 112), null, null),
         slice('facebook reels', 'Facebook, reels', meta(610, 5200, 330, 280, 88, 40), null, null),
         slice('instagram stories', 'Instagram, stories', meta(300, 2100, 128, 112, 41, 20), null, null),
         slice('messenger inbox', 'Messenger, inbox', meta(214, 1320, 94, 82, 29, 16), null, null)
      ]
   },
   ads: [
      {
         id: '1',
         name: 'Video, office worker',
         campaign: 'Sample campaign A',
         status: 'ACTIVE',
         ...sample,
         ...meta(1420, 9900, 760, 668, 246, 110)
      },
      {
         id: '2',
         name: 'Picture, blue card',
         campaign: 'Sample campaign A',
         status: 'ACTIVE',
         ...sample,
         poster: null,
         ...meta(790, 5600, 372, 322, 104, 52)
      },
      {
         id: '3',
         name: 'Picture, long text in the name so it has to wrap somewhere',
         campaign: 'Sample campaign B',
         status: 'PAUSED',
         ...sample,
         headline: null,
         words: null,
         button: null,
         poster: null,
         ...meta(404, 2920, 180, 154, 52, 26)
      }
   ],
   stopped: [
      { step: 'account', people: { all: 135, tagged: 54, facebook: most(135, 54) }, reachable: 0 },
      { step: 'messenger', people: { all: 177, tagged: 51, facebook: most(177, 51) }, reachable: 122 },
      { step: 'finished', people: { all: 45, tagged: 13, facebook: most(45, 13) }, reachable: 34 },
      { step: 'approved', people: { all: 9, tagged: 2, facebook: most(9, 2) }, reachable: 7 },
      { step: 'request', people: { all: 6, tagged: 3, facebook: most(6, 3) }, reachable: 6 },
      { step: 'funded', people: { all: 11, tagged: 3, facebook: most(11, 3) }, reachable: 10 }
   ],
   saidNo: { all: 48, tagged: 15, facebook: most(48, 15) },
   borrowers: (['ad', 'facebook', 'facebook', 'other', 'facebook'] as const).map((source, i) => ({
      id: `00000000-0000-4000-8000-00000000000${i}`,
      name: `Sample Person ${i + 1}`,
      source,
      joined: `2026-03-0${i + 1}`,
      loanOn: `2026-03-0${i + 4}`,
      lent: 15 + i * 5,
      paidBack: i === 2,
      late: i === 3
   })),
   clock,
   clockMarks: [{ day: '2026-03-10', words: 'Ads start at 6 pm, not at midnight' }]
};

/** The first days: money spent, nobody has a loan yet, and Meta could not be read this time. An older report: no `clock`. */
export const adsEarlyFixture: AdsReport = {
   ...adsFixture,
   readError: 'Facebook did not answer',
   meta: meta(410, 2700, 190, 168, 61, 30),
   people: {
      all: steps(74, 49, 13, 1, 0, 0, 0),
      tagged: steps(20, 11, 3, 0, 0, 0, 0),
      facebook: between(steps(74, 49, 13, 1, 0, 0, 0), steps(20, 11, 3, 0, 0, 0, 0))
   },
   notDueYet: 0,
   firstDueOn: null,
   late: 0,
   interviewsAhead: 0,
   interviewsMissed: 0,
   lentUsd: 0,
   hoursTo: { finished: 5, interview: null, funded: null },
   reach: null,
   borrowers: [],
   clock: undefined,
   clockMarks: undefined,
   days: adsFixture.days.slice(0, 3),
   ads: adsFixture.ads.slice(0, 1),
   saidNo: { all: 6, tagged: 2, facebook: most(6, 2) },
   stopped: adsFixture.stopped.map((row) => ({
      ...row,
      people: {
         all: Math.round(row.people.all / 6),
         tagged: Math.round(row.people.tagged / 6),
         facebook: Math.round(row.people.facebook / 6)
      },
      reachable: Math.round(row.reachable / 6)
   }))
};
