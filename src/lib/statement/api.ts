// Statement step: the calls the cards make (migration 20261130160500_statement_step.sql; the read is
// check-loan-input kind statement_read, supabase/functions/_shared/statementRead.ts). Everything FAILS OPEN:
// a missing function, an error or a timeout on my_statement_state means "not required", so an old database
// or a broken call never stops anyone (the team card says when a request came without a statement).
import { uploadIntakeFiles } from '@/lib/intake/api';
import { parseStatementState, type ProofStatus, type ReadReply, type StatementState } from '@/lib/statement/machine';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export const STATE_TIMEOUT_MS = 6000;
export const READ_TIMEOUT_MS = 90_000;
const sb = () => getSupabaseBrowserClient();
const rpc = (fn: string, args?: Record<string, unknown>) =>
   Promise.resolve(sb().rpc(fn as never, args as never)) as Promise<{ data: unknown; error: unknown }>;
const within = <T>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

/** my_statement_state(): null whenever it is not a clear answer (the caller treats null as "not required"). */
export const fetchStatementState = async (): Promise<StatementState | null> => {
   try {
      const { data, error } = await within(rpc('my_statement_state'), STATE_TIMEOUT_MS, { data: null, error: 'timeout' });
      return error ? null : parseStatementState(data);
   } catch {
      return null;
   }
};

export const openStatement = async (context: 'registration' | 'loan_request', sourceApp: string | null): Promise<string | null> => {
   try {
      const { data, error } = await rpc('statement_open', { p_context: context, p_source_app: sourceApp });
      const id = (data as { id?: unknown } | null)?.id;
      return !error && typeof id === 'string' ? id : null;
   } catch {
      return null;
   }
};

/** One thing they did (problem / route / app / second_account / how-to / that_is_all / holder_mine / alternative / no_statement / followup). Fire and forget. */
export const markStatement = (id: string | null, what: string, value: string | null = null) => {
   if (!id) return Promise.resolve(false);
   return rpc('statement_mark', { p_id: id, p_what: what, p_value: value })
      .then(({ error }) => !error)
      .catch(() => false);
};

export type SubmitReply = {
   status: string;
   income_in_php: number | null;
   days_covered: number | null;
   bet_total_php: number | null;
   bet_name: string | null;
};
export const submitStatement = async (id: string): Promise<SubmitReply | null> => {
   try {
      const { data, error } = await rpc('statement_submit', { p_id: id });
      return error || !data || typeof (data as SubmitReply).status !== 'string' ? null : (data as SubmitReply);
   } catch {
      return null;
   }
};

/**
 * Upload: at registration into the pre-screening's own folder (the income questions' GCash card path, so the
 * same files count as that answer); before a loan into their own income-docs folder. Paths, or null.
 */
export const uploadStatementFiles = async (
   where: { context: 'registration'; token: string } | { context: 'loan_request'; statementId: string },
   files: File[]
): Promise<string[] | null> => {
   if (where.context === 'registration') {
      const sent = await uploadIntakeFiles(where.token, 'gcash', files);
      return sent ? sent.map((f) => f.path) : null;
   }
   try {
      const { data: auth } = await sb().auth.getUser();
      const uid = auth.user?.id;
      if (!uid) return null;
      const out: string[] = [];
      for (const f of files) {
         const ext = f.type === 'application/pdf' ? 'pdf' : f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : 'jpg';
         const path = `${uid}/statement-${where.statementId.slice(0, 8)}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
         const { error } = await sb().storage.from('income-docs').upload(path, f, { contentType: f.type, upsert: false });
         if (error) return null;
         out.push(path);
      }
      return out;
   } catch {
      return null;
   }
};

/** The read of the files just added. The password (when they typed one) goes only in this request's body. */
export const readStatement = async (
   id: string,
   paths: string[],
   opts: { password?: string | null; attach?: boolean; payroll?: boolean } = {}
): Promise<ReadReply | null> => {
   try {
      const call = sb()
         .functions.invoke('check-loan-input', {
            body: {
               kind: 'statement_read',
               statement_id: id,
               paths,
               ...(opts.password ? { password: opts.password } : {}),
               ...(opts.attach ? { mode: 'attach' } : {}),
               // SIGN-UP PAYROLL PATH: only a stamped sign-up sends it (the server then checks the pay; else no query).
               ...(opts.payroll ? { payroll: true } : {})
            }
         })
         .then(({ data, error }: { data: unknown; error: unknown }) =>
            error || !data || (data as { ok?: unknown }).ok !== true ? null : (data as ReadReply)
         );
      return await within(call, READ_TIMEOUT_MS, null);
   } catch {
      return null;
   }
};

/** Her own recording for this app, only when the file is really there (a video, not the app's page). */
export const hasOwnVideo = async (url: string): Promise<boolean> => {
   try {
      const res = await fetch(url, { method: 'HEAD' });
      return res.ok && (res.headers.get('content-type') ?? '').startsWith('video/');
   } catch {
      return false;
   }
};

/**
 * Proof required: has readable proof reached us for this pre-screening (the app, Messenger, a statement)?
 * pre_screening_proof_status (migration 20261202070000), the same rule as the submit gate. null = no clear answer.
 */
export const fetchProofStatus = async (token: string | null | undefined): Promise<ProofStatus | null> => {
   if (!token) return null;
   try {
      const { data, error } = await within(rpc('pre_screening_proof_status', { p_token: token }), STATE_TIMEOUT_MS, {
         data: null,
         error: 'timeout'
      });
      const st = (data as { status?: unknown } | null)?.status;
      return !error && (st === 'readable' || st === 'checking' || st === 'unreadable' || st === 'none') ? st : null;
   } catch {
      return null;
   }
};
