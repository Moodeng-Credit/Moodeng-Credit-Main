// What the late betting look (latePaperPhotos.ts) saw, written on the proof of income itself (2026-12-31). Before this the result stood only in a
// table of its own: the paper said "not checked" for ever, and waited for a person though every photo had been read.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { GAMBLING_UNCHECKED_FLAG } from './incomeDocPhotos.ts';
import { type CheckSection, type Extracted, type Flag, GAMBLING_FLAG, gamblingCheck, riskOf, verdictOf } from './incomeDocs.ts';
import { yesAgain } from './yesAgain.ts';

type BetRow = { decision: string | null; verdict: string | null; doc_type: string; flags: Flag[] | null; checks: CheckSection[] | null; memo: string | null };
/** The paper after all its photos were read late. `finds` = what they showed, in the team's words; none = the mark goes. Null = nothing to change. Pure. */
export const afterLateBets = (r: BetRow, finds: string[]) => {
   const mark = (r.flags ?? []).find((f) => f.code === GAMBLING_UNCHECKED_FLAG);
   if (!mark || r.decision) return null;
   if (finds.length) {
      const detail = `A later look at the photos for gambling found: ${finds.slice(0, 5).join(', ')}. Please look at them.`;
      const put = (text: string) => text.replace(mark.detail, detail);
      return {
         flags: (r.flags ?? []).map((f) => (f === mark ? { ...f, detail } : f)),
         checks: (r.checks ?? []).map((c) => (c.key === GAMBLING_FLAG ? { ...c, notes: c.notes.map(put) } : c)),
         memo: put(r.memo ?? '')
      };
   }
   const flags = (r.flags ?? []).filter((f) => f !== mark);
   const verdict = r.verdict === 'needs_review' ? verdictOf(flags, r.doc_type as Extracted['doc_type']).verdict : r.verdict;
   return {
      flags,
      risk: riskOf(flags),
      verdict: verdict === 'resend' ? r.verdict : verdict,
      checks: (r.checks ?? []).map((c) => {
         if (c.key !== GAMBLING_FLAG) return c;
         const notes = c.notes.filter((n) => n !== mark.detail);
         return { ...c, status: notes.length ? c.status : gamblingCheck(null).status, notes, photos: 'checked' as const };
      }),
      memo: (r.memo ?? '').split('\n').filter((line) => !line.includes(mark.detail)).join('\n')
   };
};
/** Writes it, and gives back the yes that waited for it. */
export const settleBets = async (svc: SupabaseClient, id: string, finds: string[]): Promise<void> => {
   // A later look at something else may write on the same paper at the same moment: read again and written on top of that.
   for (let i = 0; i < 3; i++) {
      const { data } = await svc.from('income_documents').select('decision, verdict, doc_type, flags, checks, memo, analyzed_at').eq('id', id).maybeSingle();
      const r = data as (BetRow & { analyzed_at: string | null }) | null;
      const next = r && afterLateBets(r, finds);
      if (!next) return;
      const write = svc.from('income_documents').update({ ...next, analyzed_at: new Date().toISOString() }).eq('id', id).is('decision', null);
      const { data: saved } = await (r.analyzed_at ? write.eq('analyzed_at', r.analyzed_at) : write.is('analyzed_at', null)).select('id');
      if (!saved?.length) continue;
      if (!finds.length) await yesAgain(svc, id);
      return;
   }
};
