import { useEffect, useMemo, useState } from 'react';

import { type ProofItem, proofItems, type ProofReads, type SignUpCertificate } from '@/app/admin/proof/proofModel';
import { withMetrics } from '@/app/admin/scorecard/scorecardModel';
import { sharedIncomeDocs, shareInFlight } from '@/app/admin/sharedLoads';
import { type EvidenceLoad, sharedEvidence } from '@/app/admin/user/evidenceApi';
import type { Dossier } from '@/app/admin/user/userDossierModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

type Answer = { q?: string; doc?: string | null };
type PrescreenRow = { created_at: string; files_removed_at: string | null; answers: Answer[] | null; coe_read: { doc?: string } | null };

/** The work certificates they sent at pre-screening, newest first. Most people skip that question. */
const loadCertificates = (userId: string): Promise<SignUpCertificate[]> =>
   shareInFlight(`certificates:${userId}`, async () => {
      const { data, error } = await getSupabaseBrowserClient()
         .from('pre_screenings')
         .select('created_at, files_removed_at, answers, coe_read' as '*')
         .eq('user_id', userId)
         .order('created_at', { ascending: false })
         .limit(10);
      if (error) throw new Error(error.message);
      return ((data ?? []) as unknown as PrescreenRow[]).flatMap((p) => {
         const doc = Array.isArray(p.answers) ? p.answers.find((a) => a?.q === 'coe')?.doc : null;
         return doc && !p.files_removed_at ? [{ sentAt: p.created_at, read: p.coe_read?.doc === doc ? p.coe_read : null }] : [];
      });
   });

const orNull = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
type Rows = Omit<ProofReads, 'docs'> & { userId: string; rows: Awaited<ReturnType<typeof sharedIncomeDocs>> | null };

/** Job, income and identity for one person. Its reads are the ones the page around it already makes, plus one small one. */
export function useProof(userId: string, d: Dossier | null | undefined, evidenceLoad?: Promise<EvidenceLoad>): ProofItem[] {
   const [reads, setReads] = useState<Rows | undefined>(undefined);
   useEffect(() => {
      let live = true;
      void Promise.all([
         orNull(evidenceLoad ?? sharedEvidence(userId)),
         orNull(sharedIncomeDocs(userId)),
         orNull(loadCertificates(userId))
      ]).then(([evidence, rows, certificates]) => live && setReads({ userId, evidence, rows, certificates }));
      return () => {
         live = false;
      };
   }, [userId, evidenceLoad]);
   return useMemo(() => {
      const mine = reads?.userId === userId ? reads : undefined;
      return proofItems(d, mine && { ...mine, docs: mine.rows && withMetrics(mine.rows, d?.income_docs) }, Date.now());
   }, [d, reads, userId]);
}
