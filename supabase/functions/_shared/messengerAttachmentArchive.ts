// Keep a copy of every photo and file people send the Page on Messenger (George, 2026-12-02: "save all").
// Until then only photos we were waiting for (proof of income) were saved, and the rest lived only in the
// Facebook Page inbox, whose fbcdn links expire after a few weeks.
//
// - sendpulse-events calls archiveEventAttachments for each incoming message, in the background.
// - admin-messenger { action: 'archive_backfill', days? } re-reads messenger_contact_events and saves the
//   older ones whose links still work (backfillAttachments).
// Stored in the private messenger-attachments bucket as <user id | contact-<contact id>>/<date>-<uuid>.<ext>,
// one row per item in messenger_attachments (unique per contact + media path, so re-runs skip what's saved).
// Videos are stored too since 2026-12-29 (George: the team could not open one; Facebook's own link to a video dies after about
// a day and a half). They go after the photos, one at a time, so a big one never holds a photo up. No AI looks at them.
// 👍 and other stickers are skipped.
// Only what's relevant is stored (George, 2026-12-02): each photo gets one quick AI look first
// (messengerAttachmentRelevance.ts). Selfies, memes, food and other random photos get a row with
// skipped = 'not_relevant' and their category, and no file. When the AI can't tell, the photo is kept.
// Two AIs name each photo; second_category is what the second one said when both looked. Neither can: the photo is saved as 'unchecked'. The next photo
// that does get sorted shows one of them is back, and up to CATCH_UP waiting ones are sorted right after it (sortUnchecked). Found 2026-12-19: 78 photos since
// 12-07 had no label, and nothing ever went back to them.
// Switch: telegram_bot_settings.messenger_archive ('off' = save nothing).
import { deepseekCategory, photoRelevance, readablePhoto } from './messengerAttachmentRelevance.ts';
import { inGroups } from './inGroups.ts';
import { parseSendPulseEvents } from './sendpulseEvents.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export const BUCKET = 'messenger-attachments';
export const MAX_BYTES = 10 * 1024 * 1024;
/** Also the bucket's own limit (migration 20261229120000). A phone video on Messenger is about 10 MB a minute. */
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
const AT_ONCE = 5;

export type OnLabel = (url: string, category: string | null) => void;
export type ArchiveItem = { kind: 'image' | 'file' | 'video'; url: string };

/** The media's stable identity: the fbcdn URL without its signed query (which changes per delivery). */
export const sourceKey = (url: string) => {
   try {
      const u = new URL(url);
      return `${u.host}${u.pathname}`;
   } catch {
      return url.split('?')[0];
   }
};

export const itemsOf = (e: { imageUrls: string[]; fileUrls: string[]; videoUrls: string[] }): ArchiveItem[] => [
   ...e.imageUrls.map((url) => ({ kind: 'image' as const, url })),
   ...e.fileUrls.map((url) => ({ kind: 'file' as const, url })),
   ...e.videoUrls.map((url) => ({ kind: 'video' as const, url }))
];

/** What the bytes are: the header when it says, else the first bytes (fbcdn often says octet-stream). */
export const sniffMime = (bytes: Uint8Array, header: string) => {
   const h = header.split(';')[0].trim().toLowerCase();
   if (h && h !== 'application/octet-stream' && h !== 'binary/octet-stream') return h;
   const head = String.fromCharCode(...bytes.subarray(0, 12));
   if (head.startsWith('%PDF-')) return 'application/pdf';
   if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
   if (head.startsWith('\x89PNG')) return 'image/png';
   if (head.startsWith('GIF8')) return 'image/gif';
   if (head.startsWith('PK')) return 'application/zip';
   if (head.slice(4, 8) === 'ftyp') return head.slice(8, 10) === 'qt' ? 'video/quicktime' : 'video/mp4';
   return 'application/octet-stream';
};

const EXT: Record<string, string> = {
   'application/pdf': 'pdf',
   'image/jpeg': 'jpg',
   'image/png': 'png',
   'image/gif': 'gif',
   'image/webp': 'webp',
   'image/heic': 'heic',
   'application/zip': 'zip',
   'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
   'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
   'application/msword': 'doc',
   'application/vnd.ms-excel': 'xls',
   'text/plain': 'txt',
   'video/mp4': 'mp4',
   'video/quicktime': 'mov',
   'video/webm': 'webm'
};
export const extOf = (mime: string) => EXT[mime] ?? 'bin';

/** Folder for the object: their account when we know it, else the Messenger contact. */
export const folderOf = (userId: string | null, contactId: string) => userId ?? `contact-${contactId.replace(/[^\w-]/g, '')}`;

export async function archiveOn(svc: Svc): Promise<boolean> {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_archive').maybeSingle();
   return String((data as { value?: unknown } | null)?.value ?? 'on').replace(/"/g, '').trim().toLowerCase() !== 'off';
}

type Row = {
   contact_id: string;
   user_id: string | null;
   kind: string;
   source_key: string;
   path: string | null;
   mime: string | null;
   size: number | null;
   skipped: string | null;
   category: string | null;
   second_category: string | null;
   sent_at: string;
};

async function fetchBytes(url: string, max = MAX_BYTES, waitMs = 20_000): Promise<{ bytes: Uint8Array; mime: string } | { skipped: string }> {
   try {
      const res = await fetch(url, { signal: AbortSignal.timeout(waitMs) });
      if (!res.ok) return { skipped: `http_${res.status}` };
      const length = Number(res.headers.get('content-length') ?? '0');
      if (length > max) {
         await res.body?.cancel();
         return { skipped: 'too_big' };
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!bytes.length) return { skipped: 'empty' };
      if (bytes.length > max) return { skipped: 'too_big' };
      return { bytes, mime: sniffMime(bytes, res.headers.get('content-type') ?? '') };
   } catch (err) {
      return { skipped: err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'fetch_failed' };
   }
}

export const CATCH_UP = 5;
/** Older ones are left alone, so a photo that times out every time is not paid for forever. */
const CATCH_UP_DAYS = 14;

/**
 * Sort photos that were saved while the AI could not look. Only the label changes: the file stays, also when the label
 * is one we would not have stored. Stops at the second one nobody can look at (they are down again; one alone may be a bad
 * photo). Returns how many got a label.
 */
export async function sortUnchecked(svc: Svc, limit = CATCH_UP): Promise<number> {
   const since = new Date(Date.now() - CATCH_UP_DAYS * 86_400_000).toISOString();
   const { data, error } = await svc
      .from('messenger_attachments')
      .select('id, path, mime')
      .eq('category', 'unchecked')
      .not('path', 'is', null)
      .gte('sent_at', since)
      .order('sent_at', { ascending: false })
      .limit(limit);
   if (error) throw new Error(error.message);
   let sorted = 0;
   let missed = 0;
   for (const r of (data as Array<{ id: string; path: string; mime: string | null }> | null) ?? []) {
      const { data: blob } = await svc.storage.from(BUCKET).download(r.path);
      if (!blob) continue;
      const bytes = new Uint8Array(await (blob as Blob).arrayBuffer());
      const { category, second } = await photoRelevance(svc, { mime: sniffMime(bytes, r.mime ?? ''), bytes });
      if (category === 'unchecked') {
         if (++missed === 2) break;
         continue;
      }
      const { error: failed } = await svc.from('messenger_attachments').update({ category, second_category: second }).eq('id', r.id).eq('category', 'unchecked');
      if (!failed) sorted++;
   }
   return sorted;
}

/**
 * Save one message's attachments. Items already saved for this contact are skipped. Returns how many new
 * rows were written (stored or listed as skipped), and whether the AI sorted a photo.
 * `onLabel` hears each photo's category as soon as it is known (null = none), also for one saved before.
 */
export async function archiveAttachments(
   svc: Svc,
   input: { contactId: string; userId: string | null; at: number; items: ArchiveItem[]; onLabel?: OnLabel }
): Promise<{ written: number; aiSorted: boolean }> {
   if (!input.items.length) return { written: 0, aiSorted: false };
   const keys = input.items.map((i) => sourceKey(i.url));
   const { data: existing } = await svc.from('messenger_attachments').select('source_key, category').eq('contact_id', input.contactId).in('source_key', keys);
   const saved = new Map(((existing as Array<{ source_key: string; category: string | null }> | null) ?? []).map((r) => [r.source_key, r.category]));
   const have = new Set(saved.keys());
   for (const item of input.items) if (saved.has(sourceKey(item.url))) input.onLabel?.(item.url, saved.get(sourceKey(item.url)) ?? null);
   const sentAt = new Date(input.at).toISOString();
   let written = 0;
   let aiSorted = false;
   const todo = input.items.filter((item) => {
      const key = sourceKey(item.url);
      if (have.has(key)) return false;
      have.add(key);
      return true;
   });
   // Five at a time: one by one, 6 photos took up to 68 s and 30 would outlive the function.
   const store = async (item: ArchiveItem): Promise<Row> => {
      const row: Row = { contact_id: input.contactId, user_id: input.userId, kind: item.kind, source_key: sourceKey(item.url), path: null, mime: null, size: null, skipped: null, category: null, second_category: null, sent_at: sentAt };
      const video = item.kind === 'video';
      const got = video ? await fetchBytes(item.url, MAX_VIDEO_BYTES, 60_000) : await fetchBytes(item.url);
      if ('skipped' in got) {
         input.onLabel?.(item.url, null);
         return { ...row, skipped: got.skipped };
      }
      const relevance = video ? null : await photoRelevance(svc, got);
      if (relevance) input.onLabel?.(item.url, relevance.category);
      if (relevance) Object.assign(row, { category: relevance.category, second_category: relevance.second });
      if (relevance && !['file', 'unchecked', 'unsorted'].includes(relevance.category)) aiSorted = true;
      if (relevance && !relevance.keep) return { ...row, skipped: 'not_relevant' };
      const path = `${folderOf(input.userId, input.contactId)}/${sentAt.slice(0, 10)}-${crypto.randomUUID()}.${extOf(got.mime)}`;
      const { error } = await svc.storage.from(BUCKET).upload(path, got.bytes, { contentType: got.mime, upsert: false });
      return error ? { ...row, skipped: `upload_failed: ${String(error.message).slice(0, 80)}` } : { ...row, path, mime: got.mime, size: got.bytes.length };
   };
   const stills = todo.filter((i) => i.kind !== 'video');
   const groups: ArchiveItem[][] = [];
   for (let i = 0; i < stills.length; i += AT_ONCE) groups.push(stills.slice(i, i + AT_ONCE));
   for (const v of todo) if (v.kind === 'video') groups.push([v]);
   for (const group of groups) {
      // The rows go in one by one, in the order they were sent.
      for (const row of await inGroups(group, AT_ONCE, store)) {
         const { error } = await svc.from('messenger_attachments').upsert(row, { onConflict: 'contact_id,source_key', ignoreDuplicates: true });
         if (error) {
            console.error('messenger archive: row insert failed', error.message);
            // Don't leave an orphan object behind a row that didn't save.
            if (row.path) await svc.storage.from(BUCKET).remove([row.path]).catch(() => null);
            continue;
         }
         written++;
      }
   }
   return { written, aiSorted };
}

/** sendpulse-events: one incoming message. Never throws. */
export async function archiveEventAttachments(
   svc: Svc,
   event: { contactId: string | null; at: number; imageUrls: string[]; fileUrls: string[]; videoUrls: string[] },
   userId: string | null,
   onLabel?: OnLabel
): Promise<void> {
   const items = itemsOf(event);
   if (!items.length || !event.contactId) return;
   try {
      if (!(await archiveOn(svc))) return;
      const { aiSorted } = await archiveAttachments(svc, { contactId: event.contactId, userId, at: event.at, items, onLabel });
      if (aiSorted) await sortUnchecked(svc);
   } catch (err) {
      console.error('messenger archive failed', err instanceof Error ? err.message : err);
   }
}

/** A logged message (messenger_contact_events.payload) read back the way sendpulse-events read it live. */
export const itemsFromLoggedPayload = (payload: unknown, contactId: string, occurredAt: string): ArchiveItem[] => {
   const p = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
   if (!p?.info) return [];
   const [event] = parseSendPulseEvents({ title: 'incoming_message', info: p.info, contact: { id: contactId, last_message: p.last_message ?? null }, date: Date.parse(occurredAt) });
   return event ? itemsOf(event) : [];
};

/**
 * admin-messenger 'archive_backfill': attachments logged in the last `days` days that aren't saved yet.
 * Stops after `budgetMs` so one call fits the function's time limit; call again until `left` is 0.
 */
export async function backfillAttachments(svc: Svc, opts: { days: number; budgetMs?: number; dry?: boolean }) {
   const started = Date.now();
   const budget = opts.budgetMs ?? 100_000;
   const since = new Date(Date.now() - opts.days * 86_400_000).toISOString();
   const stats = { messages: 0, items: 0, saved: 0, already: 0, left: 0 };
   let from = 0;
   for (;;) {
      const { data, error } = await svc
         .from('messenger_contact_events')
         .select('contact_id, user_id, occurred_at, payload')
         .eq('kind', 'message')
         .gte('occurred_at', since)
         .not('payload', 'is', null)
         .order('occurred_at', { ascending: true })
         .range(from, from + 499);
      if (error) throw new Error(error.message);
      const rows = (data as Array<{ contact_id: string; user_id: string | null; occurred_at: string; payload: unknown }> | null) ?? [];
      for (const r of rows) {
         const items = itemsFromLoggedPayload(r.payload, r.contact_id, r.occurred_at);
         if (!items.length) continue;
         stats.messages++;
         stats.items += items.length;
         const { data: existing } = await svc
            .from('messenger_attachments')
            .select('source_key')
            .eq('contact_id', r.contact_id)
            .in('source_key', items.map((i) => sourceKey(i.url)));
         const done = new Set(((existing as Array<{ source_key: string }> | null) ?? []).map((x) => x.source_key));
         const todo = items.filter((i) => !done.has(sourceKey(i.url)));
         stats.already += items.length - todo.length;
         if (!todo.length) continue;
         if (opts.dry || Date.now() - started > budget) {
            stats.left += todo.length;
            continue;
         }
         stats.saved += (await archiveAttachments(svc, { contactId: r.contact_id, userId: r.user_id, at: Date.parse(r.occurred_at), items: todo })).written;
      }
      if (rows.length < 500) break;
      from += 500;
   }
   return stats;
}

/** admin-messenger 'sort_check': what DeepSeek would call these saved photos, next to the label they have. Saves nothing. */
export async function checkBackupSort(svc: Svc, ids: string[]) {
   const { data, error } = await svc.from('messenger_attachments').select('id, path, mime, category').in('id', ids).not('path', 'is', null);
   if (error) throw new Error(error.message);
   const out: Array<{ id: string; label: string | null; deepseek: string | null; ms: number }> = [];
   for (const r of (data as Array<{ id: string; path: string; mime: string | null; category: string | null }> | null) ?? []) {
      const { data: blob } = await svc.storage.from(BUCKET).download(r.path);
      if (!blob) continue;
      const bytes = new Uint8Array(await (blob as Blob).arrayBuffer());
      const img = await readablePhoto({ mime: sniffMime(bytes, r.mime ?? ''), bytes });
      const started = Date.now();
      out.push({ id: r.id, label: r.category, deepseek: img ? await deepseekCategory(img) : null, ms: Date.now() - started });
   }
   return { photos: out };
}
