import { fetchIncomeDocFacts } from '@/hooks/useIncomeDocRequirement';

import { incomeDocUnread } from '@/lib/incomeDocSteps';
import { fetchInfoNeeded, type InfoNeeded } from '@/lib/infoNeeded';
import { fetchPaperQuestions } from '@/lib/paperQuestions';
import { fetchMyPapers } from '@/lib/papersApi';
import type { MyPapers } from '@/lib/papersStep';
import { type MyRequestStatus, parseMyRequestStatus, type RequestInMotion } from '@/lib/requestStatus';
import { keptSickAnswers, papersReason } from '@/lib/sickReason';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** One look at "Your request": the request, and what the card needs to say where it stands. */
export type RequestStatusRead = {
   request: RequestInMotion | null;
   papers: MyPapers | null;
   info: InfoNeeded | null;
   /** We asked them something about a paper they sent and it is still open. null = couldn't be read. */
   asks: boolean | null;
   /** An unsent request whose paper nobody has read yet: the form would not let it go. */
   unread?: boolean;
};

/** Null = couldn't be read (keep what is on the screen). on:false = no card for them. Never throws. */
export async function fetchMyRequestStatus(): Promise<MyRequestStatus | null> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('my_request_status' as never);
      return error ? null : parseMyRequestStatus(data);
   } catch {
      return null;
   }
}

const openQuestion = (): Promise<boolean | null> => fetchPaperQuestions().then((q) => (q === undefined ? null : q !== null));

/** The papers and the things we asked for, only where the state depends on them. */
export async function readRequest(userId: string, request: RequestInMotion | null): Promise<RequestStatusRead> {
   const needsPapers = request?.stage === 'draft' || (request?.stage === 'sent' && request.hold === 'info');
   if (!request) return { request, papers: null, info: null, asks: false };
   // Any sent request can have a question open, on the board too (George, 2026-12-24: say it isn't complete).
   if (!needsPapers) return { request, papers: null, info: null, asks: await openQuestion() };
   const [papers, info, asks, unread] = await Promise.all([
      fetchMyPapers(papersReason(request.reason, keptSickAnswers(userId, request.reason))),
      request.stage === 'sent' ? fetchInfoNeeded().then((r) => r?.info ?? null) : Promise.resolve(null),
      // An unsent request has its questions on the papers themselves (my_papers).
      request.stage === 'sent' ? openQuestion() : Promise.resolve(false),
      request.stage === 'draft'
         ? fetchIncomeDocFacts()
              .then((facts) => incomeDocUnread(request.amount, facts))
              .catch(() => false)
         : Promise.resolve(false)
   ]);
   return { request, papers, info, asks, unread };
}
