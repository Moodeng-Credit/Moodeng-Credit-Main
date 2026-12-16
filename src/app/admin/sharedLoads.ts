import {
   type AdminIncomeDocument,
   type AdminProofRequest,
   type AdminRiskChecks,
   getRiskChecks,
   listIncomeDocumentsForUser,
   listProofRequests
} from '@/app/admin/adminSupabase';
import { type AiRead, readAiRead } from '@/app/admin/scorecard/aiReads';
import { type Dossier, loadDossier } from '@/app/admin/user/userDossierModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// One read per screen open, shared. The call sheet and the user page show the Truth funnel and the borrower
// scorecard side by side; both need the same dossier, risk checks and proof requests, and the scorecard reads the
// same proof-of-income rows as the sent-back list (call sheet) and the proof sends card (user page). Callers that ask for the same
// thing while a read is still running get that read's promise instead of starting another. Nothing is kept once it
// settles (a failed read is never reused), so the next open, or a reload after a decision, reads fresh.

const inFlight = new Map<string, Promise<unknown>>();

/** `load()` unless the same `key` is already being read; then that read. */
export function shareInFlight<T>(key: string, load: () => Promise<T>): Promise<T> {
   const running = inFlight.get(key) as Promise<T> | undefined;
   if (running) return running;
   const p = load().finally(() => {
      if (inFlight.get(key) === p) inFlight.delete(key);
   });
   inFlight.set(key, p);
   return p;
}

export const sharedDossier = (userId: string): Promise<Dossier | null> => shareInFlight(`dossier:${userId}`, () => loadDossier(userId));

export const sharedRiskChecks = (userId: string): Promise<AdminRiskChecks> =>
   shareInFlight(`risk_checks:${userId}`, () => getRiskChecks(userId));

export const sharedProofRequests = (userId: string): Promise<AdminProofRequest[]> =>
   shareInFlight(`proof_requests:${userId}`, () => listProofRequests(userId));

export const sharedIncomeDocs = (userId: string): Promise<AdminIncomeDocument[]> =>
   shareInFlight(`income_docs:${userId}`, () => listIncomeDocumentsForUser(userId));

/** Their surprise video answers as the database sends them (admin_video_answers): the clips' block and "What doesn't add up". */
export const sharedVideoAnswers = (userId: string): Promise<unknown> =>
   shareInFlight(`video_answers:${userId}`, async () => {
      const { data, error }: { data: unknown; error: { message: string } | null } = await getSupabaseBrowserClient().rpc(
         'admin_video_answers' as never,
         { p_user_id: userId } as never
      );
      if (error) throw new Error(error.message);
      return data;
   });

/** The person's AI read (public.borrower_ai_reads) for the scorecard: null when there is none or it failed. */
export const sharedAiRead = (userId: string): Promise<AiRead | null> => shareInFlight(`ai_read:${userId}`, () => readAiRead(userId));
