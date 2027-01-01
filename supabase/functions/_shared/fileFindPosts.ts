// One short post to the team for a new file with an AI find or a "can't be real" find (George, 2026-12-31: "One short post
// per new file, AI or can't-be-real findings only, never twice"). Which files, and never the same one twice: the database
// (take_file_finds, migration 20261231180000_file_find_posts.sql). The words are the admin's own (CHECK_SAYS). It decides
// nothing and no borrower sees it. Runs every 15 minutes in loan-weekly-digest.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { adminProfileUrl, OPEN_PROFILE_TEXT, openProfileButton } from './adminProfile.ts';
import { DOC_MEANING, type DocMeaning } from './docMeaning.ts';
import { CHECK_SAYS, type CheckKind, type CheckState } from './fileCheckKinds.ts';
import { short, type TeamCard, toTelegram } from './teamCard.ts';
import { sendAsking } from './postedCard.ts';
import { sendTelegramMessage } from './telegram.ts';

export type FileFind = {
   etag: string;
   user_id: string;
   bucket: string;
   path: string;
   sent_at: string;
   doc_type: string | null;
   lines: Array<{ kind: CheckKind; state: CheckState; reason: string | null }>;
};
export type FindPerson = { id: string; display_name?: string | null; username?: string | null };
export type FileFindResult = { ok: boolean; found: number; posted: number; failed: number; skipped?: string; posts?: string[] };

/** The pattern in the database's team_post_rules starts with these words: change both together. */
export const FILE_FIND_TITLE = '👀 A file to look at: ';
const AT_ONCE = 5;

const nameOf = (p: FindPerson | null): string => {
   const username = p?.username?.trim().replace(/^@/, '');
   return short(p?.display_name, 60) || (username ? short(`@${username}`, 60) : 'someone');
};
const paperWords = (type: string | null): string | null =>
   (DOC_MEANING as Record<string, DocMeaning | undefined>)[type ?? '']?.label ?? null;
const bangkokTime = (iso: string): string =>
   short(
      new Date(iso).toLocaleString('en-US', {
         timeZone: 'Asia/Bangkok',
         month: 'short',
         day: 'numeric',
         hour: 'numeric',
         minute: '2-digit'
      }),
      40
   );
const why = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The card for one file. Pure. */
export const fileFindCard = (find: FileFind, person: FindPerson | null): TeamCard => {
   const url = adminProfileUrl(find.user_id);
   const checks = find.lines.flatMap(({ kind, state, reason }) => {
      const says = CHECK_SAYS[kind]?.[state];
      return says ? [short(reason ? `${says}. ${reason}` : says, 320)] : [];
   });
   // "Other paper" says nothing: the line is left out.
   const paper = find.doc_type === 'other' ? null : paperWords(find.doc_type);
   return {
      title: `${FILE_FIND_TITLE}${nameOf(person)}`,
      url,
      tone: find.lines.some((l) => l.state === 'bad') ? 'bad' : 'check',
      checks: checks.length ? checks : ['Open the file and look.'],
      facts: [...(paper ? [{ label: 'Paper', value: paper }] : []), { label: 'Sent', value: bangkokTime(find.sent_at) }],
      buttons: [{ text: OPEN_PROFILE_TEXT, url }]
   };
};

const take = async (svc: SupabaseClient, claim: boolean): Promise<FileFind[]> => {
   const { data, error } = await svc.rpc('take_file_finds', { p_limit: AT_ONCE, p_claim: claim });
   if (error) throw new Error(error.message);
   return (data ?? []) as FileFind[];
};

/** Free again for the next run. Never throws. */
const untake = async (svc: SupabaseClient, etags: string[]): Promise<void> => {
   try {
      const { error } = await svc.rpc('untake_file_finds', { p_etags: etags });
      if (error) throw new Error(error.message);
   } catch (err) {
      console.error('file finds: not freed again', why(err));
   }
};

/** Their names. Not readable = the posts still go out, with "someone" (the Facebook line names them anyway). */
const peopleOf = async (svc: SupabaseClient, finds: FileFind[]): Promise<Map<string, FindPerson>> => {
   const { data, error } = await svc
      .from('users')
      .select('id, display_name, username')
      .in('id', [...new Set(finds.map((f) => f.user_id))]);
   if (error) console.error('file finds: names not read', error.message);
   return new Map(((data ?? []) as FindPerson[]).map((p) => [p.id, p]));
};

const chatOf = async (svc: SupabaseClient): Promise<string> => {
   const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
   if (error) throw new Error(error.message);
   return ((data as { value: string | null } | null)?.value ?? '').trim();
};

/** Tells the team about new files with a find. dry = only says what it would post: marks nothing, sends nothing. Never throws. */
export const postFileFinds = async (
   svc: SupabaseClient,
   opts: { dry?: boolean; send?: typeof sendTelegramMessage } = {}
): Promise<FileFindResult> => {
   let finds: FileFind[] = [];
   // Taken and not posted (yet): whatever goes wrong, these are free again for the next run.
   const open = new Set<string>();
   let posted = 0;
   let skipped: string | undefined;
   try {
      finds = await take(svc, !opts.dry);
      if (!finds.length) return { ok: true, found: 0, posted: 0, failed: 0, ...(opts.dry ? { posts: [] } : {}) };
      if (opts.dry) {
         const people = await peopleOf(svc, finds);
         return {
            ok: true,
            found: finds.length,
            posted: 0,
            failed: 0,
            posts: finds.map((f) => toTelegram(fileFindCard(f, people.get(f.user_id) ?? null)))
         };
      }
      for (const f of finds) open.add(f.etag);
      const chatId = await chatOf(svc);
      if (!chatId) {
         skipped = 'kyc_alert_chat_id not set';
      } else {
         const people = await peopleOf(svc, finds);
         for (const f of finds) {
            try {
               await sendAsking(
                  svc,
                  { kind: 'file_find', ref: f.etag, user: f.user_id },
                  chatId,
                  toTelegram(fileFindCard(f, people.get(f.user_id) ?? null)),
                  { inlineKeyboard: [[openProfileButton(f.user_id)]], aboutUserIds: [f.user_id] },
                  opts.send ?? sendTelegramMessage
               );
               open.delete(f.etag);
               posted += 1;
            } catch (err) {
               console.error('file find post failed', why(err));
            }
         }
      }
   } catch (err) {
      skipped = why(err);
      console.error('file finds failed', skipped);
   }
   if (open.size) await untake(svc, [...open]);
   return { ok: !skipped && !open.size, found: finds.length, posted, failed: skipped ? 0 : open.size, ...(skipped ? { skipped } : {}) };
};
