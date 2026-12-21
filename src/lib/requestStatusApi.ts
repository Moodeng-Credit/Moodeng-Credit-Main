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

/** The papers and the things we asked for, only where the state depends on them. */
export async function readRequest(userId: string, request: RequestInMotion | null): Promise<RequestStatusRead> {
   const needsPapers = request?.stage === 'draft' || (request?.stage === 'sent' && request.hold === 'info');
   if (!request || !needsPapers) return { request, papers: null, info: null, asks: false };
   const [papers, info, asks] = await Promise.all([
      fetchMyPapers(papersReason(request.reason, keptSickAnswers(userId, request.reason))),
      request.stage === 'sent' ? fetchInfoNeeded().then((r) => r?.info ?? null) : Promise.resolve(null),
      // An unsent request has its questions on the papers themselves (my_papers).
      request.stage === 'sent' ? fetchPaperQuestions().then((q) => (q === undefined ? null : q !== null)) : Promise.resolve(false)
   ]);
   return { request, papers, info, asks };
}
