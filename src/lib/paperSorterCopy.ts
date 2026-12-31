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
   need: string;
   have: string;
   reading: string;
   still: string;
   leftOut: (n: number) => string;
   twice: (n: number) => string;
   noNeed: (n: number) => string;
   see: string;
   hide: string;
   useThem: string;
   failed: (n: number) => string;
   again: string;
   refused: { full: (max: number) => string; big: string };
   startOver: string;
   sending: string;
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
      sorted: (n) => (n === 1 ? '1 picture is in. Don’t add it again.' : `${n} pictures are in. Don’t add them again.`),
      full: 'Everything is here',
      fullLine: 'You don’t need more pictures.',
      pictures: (n) => (n === 1 ? '1 picture' : `${n} pictures`),
      need: 'Not yet',
      have: 'We have this',
      reading: 'Reading…',
      still: 'Still to add:',
      leftOut: (n) => `${n} left out:`,
      twice: (n) => `${n} sent twice`,
      noNeed: (n) => `${n} we don’t need`,
      see: 'See them',
      hide: 'Close',
      useThem: 'Use these too',
      failed: (n) => (n === 1 ? '1 picture didn’t go up.' : `${n} pictures didn’t go up.`),
      again: 'Try again',
      refused: {
         full: (max) => `That’s ${max}, the most at one time. Send these, then add the rest.`,
         big: 'One file is over 10 MB. Add the screenshots themselves instead.'
      },
      startOver: 'Start over',
      sending: 'Sending…',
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
      need: 'Wala pa',
      have: 'Meron na kami',
      reading: 'Binabasa…',
      still: 'I-add pa:',
      leftOut: (n) => `${n} ang hindi isinama:`,
      twice: (n) => `${n} na-send nang dalawang beses`,
      noNeed: (n) => `${n} hindi kailangan`,
      see: 'Tingnan',
      hide: 'Isara',
      useThem: 'Isama rin ito',
      failed: (n) => `${n} picture ang hindi na-upload.`,
      again: 'Subukan ulit',
      refused: {
         full: (max) => `${max} na, ito ang pinakamarami sa isang beses. I-send muna ito, tapos i-add ang iba.`,
         big: 'May file na lampas 10 MB. Ang mismong mga screenshot na lang ang i-add.'
      },
      startOver: 'Magsimula ulit',
      sending: 'Sine-send…',
      add: (what) => `I-add ang ${what}`,
      more: 'Mag-add pa ng picture',
      send: 'I-send lahat',
      sendNow: 'I-send na ang meron ako',
      and: ' at '
   }
};
