// Statement step: the calls the cards make (migration 20261130160500_statement_step.sql; the read is
// check-loan-input kind statement_read, supabase/functions/_shared/statementRead.ts). Everything FAILS OPEN:
// a missing function, an error or a timeout on my_statement_state means "not required", so an old database
// or a broken call never stops anyone (the team card says when a request came without a statement).
import { uploadIntakeFiles } from '@/lib/intake/api';
import { parseStatementState, type ProofStatus, type ReadReply, type StatementState } from '@/lib/statement/machine';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { uploadTwice } from '@/lib/upload/keptUpload';

export const STATE_TIMEOUT_MS = 6000;
// Was 90 s until 2026-12-24: a read that was stopped by the server is started again by itself within this time.
export const READ_TIMEOUT_MS = 120_000;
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

/** One thing they did (problem / route / app / second_account / how-to / that_is_all / holder_mine / alternative / no_statement / followup / used_by). Fire and forget. */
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
 * same files count as that answer); before a loan into their own income-docs folder. A file that fails is tried once more.
 * Paths, or null.
 */
export const uploadStatementFiles = async (
   where: { context: 'registration'; token: string } | { context: 'loan_request'; statementId: string },
   files: File[],
   onFileDone?: () => void
): Promise<string[] | null> => {
   if (where.context === 'registration') {
      const sent = await uploadIntakeFiles(where.token, 'gcash', files, onFileDone);
      return sent ? sent.map((f) => f.path) : null;
   }
   try {
      const { data: auth } = await sb().auth.getUser();
      const uid = auth.user?.id;
      if (!uid) return null;
      const out: string[] = [];
      for (const f of files) {
         const ext = f.type === 'application/pdf' ? 'pdf' : f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : 'jpg';
         const path = await uploadTwice({
            bucket: 'income-docs',
            file: f,
            makePath: () => `${uid}/statement-${where.statementId.slice(0, 8)}-${crypto.randomUUID().slice(0, 8)}.${ext}`,
            contentType: f.type
         });
         if (!path) return null;
         out.push(path);
         onFileDone?.();
      }
      return out;
   } catch {
      return null;
   }
};

// The read of six screenshots takes over a minute. The app sends the files once and, next to that call, asks the database
// "is it ready?" (statement_read_state, migration 20261224130000): a connection that drops, or an app they leave for a
// moment, never loses the answer, and the same photos are never read twice at once.
type Sent = { reply: ReadReply } | 'reading' | 'refused' | 'lost';
type ReadState = { status: 'running' | 'lost' | 'none' } | { status: 'done'; reply: unknown };
/** How often the database is asked, and how many times the files may be sent for one try (a stopped read starts again). */
export const ASK_EVERY_MS = 4000;
const MAX_SENDS = 3;
const MAX_NO_ANSWER = 3;
// Reads this page already asked for: the same files again are looked up first, not sent.
const askedBefore = new Set<string>();

const sendForRead = async (body: Record<string, unknown>): Promise<Sent> => {
   try {
      const { data, error } = (await sb().functions.invoke('check-loan-input', { body })) as { data: unknown; error: unknown };
      if (error || !data) {
         // The server's own "no" (4xx) is an answer; no connection or a stopped worker is not.
         const status = (error as { context?: { status?: unknown } } | null)?.context?.status;
         return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429 ? 'refused' : 'lost';
      }
      if ((data as { ok?: unknown }).ok !== true) return 'refused';
      return (data as { pending?: unknown }).pending === true ? 'reading' : { reply: data as ReadReply };
   } catch {
      return 'lost';
   }
};

/**
 * The read of the files just added. The password (when they typed one) goes only in this request's body. Null = it could
 * not be checked: the server said so, no connection, or no answer after READ_TIMEOUT_MS.
 * `tryId`: the caller's own name for this try (it keeps it for a reload); `resume`: that try is already running, so its
 * answer is looked up first and the files go again only when the database says the read was lost or never began.
 */
export const readStatement = async (
   id: string,
   paths: string[],
   opts: { password?: string | null; attach?: boolean; tryId?: string; resume?: boolean } = {}
): Promise<ReadReply | null> => {
   const tryId = opts.tryId ?? crypto.randomUUID();
   const typed = Boolean(opts.password);
   const body = {
      kind: 'statement_read',
      statement_id: id,
      paths,
      try_id: tryId,
      ...(opts.password ? { password: opts.password } : {}),
      ...(opts.attach ? { mode: 'attach' } : {})
   };
   // Other proof is only kept, never read: one short call.
   if (opts.attach) {
      const sent = await within(sendForRead(body), READ_TIMEOUT_MS, 'lost' as Sent);
      return typeof sent === 'object' ? sent.reply : null;
   }
   const state = async (): Promise<ReadState | null> => {
      try {
         const { data, error } = await within(
            rpc('statement_read_state', { p_id: id, p_paths: paths, p_try: tryId, p_typed: typed }),
            STATE_TIMEOUT_MS,
            { data: null, error: 'timeout' }
         );
         return error || typeof (data as ReadState | null)?.status !== 'string' ? null : (data as ReadState);
      } catch {
         return null;
      }
   };

   const same = `${id}|${paths.join('|')}`;
   const again = !typed && (opts.resume === true || askedBefore.has(same));
   askedBefore.add(same);

   return new Promise<ReadReply | null>((resolve) => {
      let over = false;
      let waiting = false; // a call that does the read is open
      let sends = 0;
      let noAnswer = 0;
      const finish = (r: ReadReply | null) => {
         over = true;
         resolve(r);
      };
      const send = () => {
         sends += 1;
         waiting = true;
         void sendForRead(body).then((sent) => {
            waiting = false;
            if (over) return;
            if (sent === 'refused') finish(null);
            else if (typeof sent === 'object') finish(sent.reply);
         });
      };
      const watch = async () => {
         const until = Date.now() + READ_TIMEOUT_MS;
         let pause = !again;
         if (!again) send();
         while (!over) {
            if (pause) await new Promise((r) => setTimeout(r, ASK_EVERY_MS));
            pause = true;
            if (over) return;
            // Asked once more after the time is up: a phone that slept through it finds the answer waiting.
            const last = Date.now() >= until;
            const now = await state();
            if (over) return;
            if (now?.status === 'done') {
               const reply = now.reply as ReadReply | null;
               return finish(reply?.ok === true ? reply : null);
            }
            if (last) return finish(null);
            if (now) noAnswer = 0;
            if (now?.status === 'running' || (waiting && now?.status !== 'lost')) continue;
            if (!now && sends > 0) {
               noAnswer += 1;
               if (noAnswer >= MAX_NO_ANSWER) return finish(null);
               continue;
            }
            if (sends >= MAX_SENDS) return finish(null);
            send();
         }
      };
      void watch();
   });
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
