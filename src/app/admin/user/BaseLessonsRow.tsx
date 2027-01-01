import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { cardsFor, QUESTIONS } from '@/views/baseLessons/lessonSpot';

// "Base lessons" on /admin/user/:id (2026-11-30): did they pass the lesson + check (and when), how many tries,
// which wrong networks they picked, which games they skipped. public.admin_base_lessons(p_user).

export type BaseLessonsSummary = {
   switch_on?: boolean;
   lesson_passed_at?: string | null;
   pinball_done_at?: string | null;
   basket_done_at?: string | null;
   attempts?: number;
   check_tries?: number;
   lesson_wrong_answers?: number;
   wrong_networks?: Record<string, number>;
   abandoned?: Record<string, number>;
   walked_away?: number;
   tap_version?: number;
   replays?: number;
   /** The lesson they left last and did not finish: cards read, the question they were on (0-2). */
   last_left?: { card: number; question: number | null; app: string | null } | null;
};

const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Kinds saved in the same table that are not the lesson or its practice games. */
const NOT_LESSONS = ['repay_reminder', 'cashout_tick'];

export function lastLeftText(l: BaseLessonsSummary['last_left']): string | null {
   if (!l) return null;
   if (l.question !== null) return `Last left at question ${l.question + 1} of ${QUESTIONS}`;
   const cards = cardsFor(l.app === 'PDAX' ? 'PDAX' : 'GCrypto');
   return `Last left at card ${Math.min(l.card + 1, cards)} of ${cards}`;
}

export function baseLessonsText(s: BaseLessonsSummary): string {
   if (!s.attempts && !s.lesson_passed_at && !s.pinball_done_at && !s.basket_done_at) return s.switch_on ? 'not seen yet' : 'switch off for them';
   const parts: string[] = [];
   parts.push(s.lesson_passed_at ? `passed ${bkk(s.lesson_passed_at)}` : 'lesson not passed');
   if (s.check_tries) parts.push(`${s.check_tries} ${s.check_tries === 1 ? 'try' : 'tries'}`);
   parts.push(`pinball ${s.pinball_done_at ? 'done' : 'not yet'}`);
   parts.push(`basket ${s.basket_done_at ? 'done' : 'not yet'}`);
   // lesson_wrong_answers is the lesson alone; wrong_networks also counts the practice games.
   if (s.lesson_wrong_answers) parts.push(`${s.lesson_wrong_answers} wrong in the lesson`);
   const wrong = Object.entries(s.wrong_networks ?? {});
   parts.push(wrong.length ? `wrong, lesson and games: ${wrong.map(([n, c]) => `${n} ×${c}`).join(', ')}` : 'no wrong picks');
   // The lesson cannot be skipped: an abandoned one was left half-way (they went to another app and did not come back to it).
   const skipped = Object.entries(s.abandoned ?? {}).filter(([kind]) => kind !== 'lesson' && !NOT_LESSONS.includes(kind));
   const walked = (s.walked_away ?? 0) + (s.abandoned?.lesson ?? 0);
   if (skipped.length) parts.push(`skipped: ${skipped.map(([k, c]) => `${k} ×${c}`).join(', ')}`);
   // Not split by kind in the data: reminders and cash-out ticks are in this number too.
   if (walked) parts.push(`left a lesson, game or reminder mid-way ×${walked}`);
   const left = lastLeftText(s.last_left);
   if (left) parts.push(left);
   if (s.tap_version) parts.push(`tap version ×${s.tap_version}`);
   if (s.replays) parts.push(`played for fun ×${s.replays}`);
   return parts.join(' · ');
}

export default function BaseLessonsRow({ userId }: { userId: string }) {
   const [summary, setSummary] = useState<BaseLessonsSummary | null>(null);
   const [error, setError] = useState<string | null>(null);
   useEffect(() => {
      let live = true;
      const load = async () => {
         const { data, error: rpcError } = await getSupabaseBrowserClient().rpc('admin_base_lessons' as never, { p_user: userId } as never);
         if (!live) return;
         if (rpcError) setError(rpcError.message);
         else setSummary((data ?? {}) as BaseLessonsSummary);
      };
      void load();
      return () => {
         live = false;
      };
   }, [userId]);
   return (
      <div className="flex gap-3 border-b border-[#2a1453] py-2 text-sm last:border-b-0">
         <span className="w-36 shrink-0 text-[#a89bb8]">Base lessons</span>
         <span className="min-w-0 flex-1 break-words font-bold text-white">{summary ? baseLessonsText(summary) : error ? `${error}` : '…'}</span>
      </div>
   );
}
