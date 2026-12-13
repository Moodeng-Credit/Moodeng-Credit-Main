import { jobTimeBand } from '@/app/admin/scorecard/scorecardModel';
import type { JobStartBand } from '@/lib/evidence/claims';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// What an AI reader found in the free text we already hold on a borrower (public.borrower_ai_reads): a one-line
// "who they are", their job, how ambitious they sound (1-5) and how long they have held the job, each with the words
// it was read from. Team only, never shown to a borrower, and nothing decides from it. The scorecard uses it only
// where nobody has tapped anything (scorecardModel.ts), always labelled "AI read", and it never makes a weak must.
// Every read here fails quietly: no AI read is the same as none at all.

export interface AiRead {
   user_id: string;
   /** One line: "Call-centre agent, 2 years, sells silog from home". */
   who: string | null;
   job: string | null;
   /** 1-5, the same scale as the host's tap on the call sheet. */
   ambition: number | null;
   ambition_quote: string | null;
   /** Where the quote came from, e.g. "call notes", "pre-screening answers". */
   ambition_from: string | null;
   job_time: JobStartBand | null;
   job_time_quote: string | null;
   job_time_from: string | null;
   model: string;
   read_at: string;
}

const COLUMNS = 'user_id, who, job, ambition, ambition_quote, ambition_from, job_time, job_time_quote, job_time_from, model, read_at';
const PAGE = 1000;
const db = () => getSupabaseBrowserClient();

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** One row as read, with anything odd dropped (an out-of-range ambition, an unknown time band). Pure. */
export function toAiRead(raw: unknown): AiRead | null {
   const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
   if (!r || typeof r.user_id !== 'string') return null;
   const ambition =
      typeof r.ambition === 'number' && Number.isInteger(r.ambition) && r.ambition >= 1 && r.ambition <= 5 ? r.ambition : null;
   return {
      user_id: r.user_id,
      who: text(r.who),
      job: text(r.job),
      ambition,
      ambition_quote: text(r.ambition_quote),
      ambition_from: text(r.ambition_from),
      job_time: jobTimeBand(r.job_time),
      job_time_quote: text(r.job_time_quote),
      job_time_from: text(r.job_time_from),
      model: text(r.model) ?? '',
      read_at: typeof r.read_at === 'string' ? r.read_at : ''
   };
}

/** Every AI read by person, 1000 at a time. An empty map when any page failed (the list must still work). */
export async function listAiReads(): Promise<Map<string, AiRead>> {
   const out = new Map<string, AiRead>();
   try {
      for (let from = 0; from < 1_000_000; from += PAGE) {
         const { data, error } = await db()
            .from('borrower_ai_reads' as never)
            .select(COLUMNS)
            .order('user_id' as never, { ascending: true })
            .range(from, from + PAGE - 1);
         if (error) return new Map();
         const rows = (data ?? []) as unknown[];
         for (const raw of rows) {
            const r = toAiRead(raw);
            if (r) out.set(r.user_id, r);
         }
         if (rows.length < PAGE) break;
      }
      return out;
   } catch {
      return new Map();
   }
}

/** One person's AI read, or null (none, or the read failed). Never throws. */
export async function readAiRead(userId: string): Promise<AiRead | null> {
   try {
      const { data, error } = await db()
         .from('borrower_ai_reads' as never)
         .select(COLUMNS)
         .eq('user_id' as never, userId as never)
         .limit(1);
      if (error) return null;
      const r = toAiRead(Array.isArray(data) ? data[0] : null);
      return r && r.user_id === userId ? r : null;
   } catch {
      return null;
   }
}
