import type { PapersLanguage } from '@/lib/papersStep';

type Words = {
   start: string;
   startLine: string;
   choose: string;
   sorting: (done: number, all: number) => string;
   sortingLine: string;
   missing: (days: number) => string;
   sorted: (n: number) => string;
   full: string;
   fullLine: string;
   pictures: (n: number) => string;
   from: (app: string, n: number) => string;
   need: string;
   leftOut: (n: number) => string;
   why: (doubles: number, other: number) => string;
   see: string;
   add: (what: string) => string;
   more: string;
   send: string;
   sendNow: string;
   and: string;
};

/** One drop for every paper: they add all their pictures in any order and we sort them (George, 2026-12-31). */
export const SORTER_COPY: Record<PapersLanguage, Words> = {
   en: {
      start: 'Add everything at once',
      startLine: 'All your screenshots, any order. We sort them.',
      choose: 'Choose pictures',
      sorting: (done, all) => `Sorting ${done} of ${all}`,
      sortingLine: 'You can add more while we sort.',
      missing: (days) => (days === 1 ? 'Only 1 day is missing' : `Only ${days} days are missing`),
      sorted: (n) => `${n} pictures are in. Don’t add them again.`,
      full: 'Everything is here',
      fullLine: 'You don’t need more pictures.',
      pictures: (n) => (n === 1 ? '1 picture' : `${n} pictures`),
      from: (app, n) => `${app}, ${n === 1 ? '1 picture' : `${n} pictures`}`,
      need: 'Not yet',
      leftOut: (n) => `${n} left out`,
      why: (doubles, other) => [doubles ? `${doubles} sent twice` : '', other ? `${other} not a paper` : ''].filter(Boolean).join(', '),
      see: 'See them',
      add: (what) => `Add ${what}`,
      more: 'Add more pictures',
      send: 'Send everything',
      sendNow: 'Send what I have',
      and: ' and '
   },
   // FIL: native check (all of it)
   fil: {
      start: 'I-add lahat nang sabay-sabay',
      startLine: 'Lahat ng screenshot mo, kahit anong ayos. Kami ang mag-aayos.',
      choose: 'Pumili ng mga picture',
      sorting: (done, all) => `Inaayos: ${done} sa ${all}`,
      sortingLine: 'Pwede ka pang mag-add habang inaayos namin.',
      missing: (days) => `${days} araw na lang ang kulang`,
      sorted: (n) => `${n} picture na ang nandito. Huwag nang ulitin.`,
      full: 'Kumpleto na lahat',
      fullLine: 'Hindi na kailangan ng dagdag na picture.',
      pictures: (n) => `${n} picture`,
      from: (app, n) => `${app}, ${n} picture`,
      need: 'Wala pa',
      leftOut: (n) => `${n} ang hindi isinama`,
      why: (doubles, other) => [doubles ? `${doubles} na-send nang dalawang beses` : '', other ? `${other} hindi papel` : ''].filter(Boolean).join(', '),
      see: 'Tingnan',
      add: (what) => `I-add ang ${what}`,
      more: 'Mag-add pa ng picture',
      send: 'I-send lahat',
      sendNow: 'I-send na ang meron ako',
      and: ' at '
   }
};
