// A file on a proof link nobody looked at, because our copy of it was never made: the read failed, the link had more files than one read takes,
// or it is a kind of photo we can't open (2026-12-31). Our looks run on that copy, so without it nothing is known about the file.
//
// The database says which files those are (public.link_files_due, 20261231210000), and while there is one the link does not close. The
// 30-minute sweep comes here ({"late_looks": "<proof request id>"}, lateLooks.ts): the copy is made again, by the same code as when the link was
// sent, and our looks follow by themselves. Four tries. The team hears it after the first one that failed, with the names of the files, and
// after the last one that it is theirs to open. The borrower is told and asked nothing. It decides nothing (documentScans.ts `late`).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type { FollowupFile } from './callFollowups.ts';
import { openedPdf } from './lockedPdfs.ts';
import { readPdfInfo } from './incomeDocs.ts';
import { LINK_BUTTONS, teamPost } from './paperChecksRun.ts';
import { PHOTO_READER_KEY } from './photoReader.ts';
import { copyProofFiles, photosOn } from './proofRequests.ts';

type Left = { item: string; path: string; name: string; mime: string };
type Link = { id: string; user_id: string; tries: number; due: boolean; files: Left[] };
const TRIES = 4;
/** As one read of a link takes (callFollowups.ts). The rest is for the next try. */
const MOST = 20;
const MOST_BYTES = 14 * 1024 * 1024;
/** The call is stopped at 150 s, and the posts come after this. */
const WAIT_MS = 125_000;
const OPENS = /^(image\/(jpeg|png|webp)|application\/pdf)$/;

const ask = async (svc: SupabaseClient, link: string | null): Promise<Link[]> => {
   const { data, error } = await svc.rpc('link_files_due', { p_link: link });
   if (error) throw new Error(error.message);
   return (Array.isArray(data) ? data : []) as Link[];
};
/** The links whose turn it is. Our question failing stops no other look. */
export const linksDue = async (svc: SupabaseClient): Promise<Array<{ id: string; tries: number }>> =>
   await ask(svc, null).then(
      (all) => all.map((l) => ({ id: l.id, tries: l.tries })),
      (err) => (console.warn('link files: not asked', err instanceof Error ? err.message : err), [])
   );

const names = (files: readonly Left[]) => files.slice(0, 5).map((f) => f.name).join(', ') + (files.length > 5 ? ` and ${files.length - 5} more` : '');

export type LinkCopy = (link: Link, files: FollowupFile[]) => Promise<unknown>;
const copyAll = (svc: SupabaseClient): LinkCopy => async (link, files) => {
   const { data } = await svc.from('telegram_bot_settings').select('key, value').eq('key', PHOTO_READER_KEY);
   await Promise.all(copyProofFiles(svc, { id: link.id, user_id: link.user_id }, files, photosOn(data), undefined, true));
};

export async function lateLinkFiles(svc: SupabaseClient, id: string, o: { dry?: boolean } = {}, copy: LinkCopy = copyAll(svc), waitMs = WAIT_MS) {
   const [link] = await ask(svc, id);
   if (!link) return { ok: false, error: 'not found, or nothing open' };
   if (o.dry) return { ok: true, due: link.due, tries: link.tries, files: link.files.length };
   const { data: n } = await svc.rpc('link_files_try', { p_link: id });
   if (typeof n !== 'number') return { ok: false, error: 'not due' };

   const files: FollowupFile[] = [];
   let size = 0;
   for (const f of link.files.filter((x) => OPENS.test(x.mime))) {
      if (files.length >= MOST) break;
      const { data } = await svc.storage.from('proof-requests').download(f.path);
      let bytes: Uint8Array | null = data ? new Uint8Array(await data.arrayBuffer()) : null;
      if (bytes && f.mime === 'application/pdf' && readPdfInfo(bytes).encrypted)
         bytes = await openedPdf(svc, { bucket: 'proof-requests', path: f.path, userId: link.user_id, source: 'proof_request', sourceId: id, bytes });
      if (!bytes || size + bytes.length > MOST_BYTES) continue;
      size += bytes.length;
      files.push({ item: f.item, path: f.path, name: f.name, mime: f.mime, bytes: new Uint8Array(bytes) });
   }
   if (files.length) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<void>((r) => (timer = setTimeout(r, waitMs)));
      await Promise.race([copy(link, files).catch((err) => console.warn('link files: not copied', err instanceof Error ? err.message : err)), late]);
      clearTimeout(timer);
   }
   // What the link says now. Gone = everything has its copy, or somebody decided meanwhile.
   const left = (await ask(svc, id))[0]?.files ?? [];
   const done = { ok: !left.length, copied: link.files.length - left.length, left: left.length };
   if (!left.length) return done;
   // Only kinds nobody here can open: more tries change nothing.
   const stop = left.every((f) => !OPENS.test(f.mime));
   if (stop && n < TRIES) await svc.rpc('link_files_try', { p_link: id, p_stop: true });
   if (stop || n >= TRIES)
      await teamPost(svc, link.user_id, (who) => `📎 Proof link of ${who}: nobody looked at ${names(left)}. ${stop ? 'We can’t open that kind of file.' : `We tried ${n} times and could not read ${left.length === 1 ? 'it' : 'them'}.`} Please open ${left.length === 1 ? 'it' : 'them'} by hand and decide. The link stays open until you do.`, LINK_BUTTONS);
   else if (n === 1)
      await teamPost(svc, link.user_id, (who) => `📎 Proof link of ${who}: nobody looked at ${names(left)} yet, we could not make our copy. We try again by ourselves. Until then the link does not close by itself. They were told nothing.`, LINK_BUTTONS);
   return done;
}
