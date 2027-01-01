import { type SawWhy, sawWhy } from '@/lib/papersStep';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { forgetKept, keptUpload, stillUsable } from '@/lib/upload/keptUpload';

// moodeng.app/send/<token>: papers added with no sign-in, in any browser (George, 2026-12-16: papers go through the
// website, never the Messenger chat). Migration 20261216190000_send_links.sql. A send becomes an income document like
// /documents, so every page that waits for a paper sees it by itself.

const rpc = (fn: string, args?: Record<string, unknown>) =>
   Promise.resolve(getSupabaseBrowserClient().rpc(fn as never, args as never)) as Promise<{
      data: unknown;
      error: { message?: string; code?: string } | null;
   }>;

export type SendStage = 'checking' | 'got' | 'unclear' | 'locked';
export type SendLink = {
   stage: 'open' | 'expired';
   folder: string | null;
   paper: string | null;
   /**
    * questions = how many our AI has about it; a number only, they are asked inside Moodeng.
    * reason = why it was refused, the check's own code (paperRefusal.ts has the words); none on an older server.
    * why = one word about the paper itself, beside the reason (sawWhy); none on an older server.
    */
   last: { stage: SendStage; files: number; sent_at: string; questions?: number; reason?: string; why?: SawWhy } | null;
};

const TOKEN = /^[0-9a-f]{24}$/;
export const sendLinkUrl = (token: string, origin = typeof window !== 'undefined' ? window.location.origin : 'https://moodeng.app') =>
   `${origin}/send/${token}`;

/** The signed-in borrower's own link, or null (signed out, switch website_uploads off, any error). Never throws. */
export const fetchMySendLink = async (paper: string | null = null): Promise<string | null> => {
   try {
      const { data, error } = await rpc('my_send_link', { p_paper: paper });
      return !error && typeof data === 'string' && TOKEN.test(data) ? sendLinkUrl(data) : null;
   } catch {
      return null;
   }
};

/** The page's answer, or null when the link is unknown / unreadable. Pure. */
export const parseSendLink = (raw: unknown): SendLink | null => {
   if (!raw || typeof raw !== 'object') return null;
   const r = raw as Record<string, unknown>;
   if (r.stage !== 'open' && r.stage !== 'expired') return null;
   const l = r.last && typeof r.last === 'object' ? (r.last as Record<string, unknown>) : null;
   const stage = l?.stage;
   return {
      stage: r.stage,
      folder: typeof r.folder === 'string' ? r.folder : null,
      paper: typeof r.paper === 'string' ? r.paper : null,
      last:
         l && (stage === 'checking' || stage === 'got' || stage === 'unclear' || stage === 'locked')
            ? {
                 stage,
                 files: typeof l.files === 'number' ? l.files : 1,
                 sent_at: typeof l.sent_at === 'string' ? l.sent_at : '',
                 ...(typeof l.questions === 'number' && l.questions > 0 ? { questions: l.questions } : {}),
                 ...(typeof l.reason === 'string' && /^[a-z_]{1,40}$/.test(l.reason) ? { reason: l.reason } : {}),
                 ...(sawWhy(l.why) ? { why: sawWhy(l.why)! } : {})
              }
            : null
   };
};

/** 'error' = could not ask (the network): not the same as a link that does not exist (null). */
export const fetchSendLink = async (token: string): Promise<SendLink | null | 'error'> => {
   try {
      const { data, error } = await rpc('get_send_link', { p_token: token });
      return error ? 'error' : parseSendLink(data);
   } catch {
      return 'error';
   }
};

export type SendLinkResult = 'ok' | 'too_many' | 'closed' | 'failed';

/** Upload into the link's own folder, then send them as one paper; again after a failure = only what is missing goes up. `onFileDone` ticks once per file. */
export const sendThroughLink = async (token: string, folder: string, files: File[], onFileDone?: () => void): Promise<SendLinkResult> => {
   try {
      const sent: Array<{ path: string; name: string; mime: string; size: number }> = [];
      for (const file of files) {
         const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80) || 'file';
         const path = await keptUpload(folder, {
            bucket: 'income-docs',
            file,
            makePath: () => `${folder}/${crypto.randomUUID()}-${safeName}`,
            contentType: file.type
         });
         // All or nothing: half a history read as the whole one would be wrong.
         if (!path) return 'failed';
         sent.push({ path, name: file.name.slice(0, 200), mime: file.type, size: file.size });
         onFileDone?.();
      }
      const { error } = await rpc('submit_send_link', { p_token: token, p_files: sent });
      if (!error || !stillUsable(error)) forgetKept(files);
      if (!error) return 'ok';
      return /too many/i.test(error.message ?? '') ? 'too_many' : /closed/i.test(error.message ?? '') ? 'closed' : 'failed';
   } catch {
      forgetKept(files);
      return 'failed';
   }
};
