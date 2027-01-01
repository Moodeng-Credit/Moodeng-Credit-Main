// Every locked PDF ends somewhere (2027-01-01: 8 of 61 in a month had no ask on record, and nobody could say why). It was opened, they were asked
// for its password, or the team was told. asked_at is only the password message (lockedPdfChat.ts). Two other asks left no trace:
//   statement    the card at sign-up asks at once ("This file is locked"), and takes screenshots instead
//   income_doc   the paper's own message, the card on their next step, and the box on /documents
// Those are written down in asked_elsewhere_at. And one way out was not watched: my_info_needed shows the box only while the locked paper is their
// newest one. They send another paper, the box is gone, and the locked one stays unread. Then the team gets one line.
//
// Run by the 30-minute prescreen-sweep, in the team's day. Never a message to the borrower. Never about somebody turned down.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type PdfSource, WAIT_MS } from './lockedPdfRows.ts';
import { sendTelegramMessage } from './telegram.ts';

const HOUR = 3_600_000;
const MINUTE = 60_000;
/** The read, the ask and the cards are all done by then. */
const SETTLE_MS = 30 * MINUTE;
/** A paper still not read after this long is not "being read". */
const STUCK_MS = 6 * HOUR;
const PER_SWEEP = 200;

export type LockedEndRow = {
   bucket: string;
   path: string;
   user_id: string;
   source: PdfSource;
   source_id: string | null;
   found_at: string;
   asked_at: string | null;
   asked_elsewhere_at: string | null;
};
/** What the paper it belongs to says. Null = that paper is gone. */
export type LockedPaper =
   | {
        source: 'income_doc';
        status: string;
        verdict: string | null;
        resend_reason: string | null;
        decision: string | null;
        decided_at: string | null;
        error: string | null;
        notified_at: string | null;
        analyzed_at: string | null;
        /** Papers they sent after it. */
        later: number;
     }
   | { source: 'statement'; submitted_at: string | null; team_posted_at: string | null; unlock: string | null; problems: string[] | null }
   | { source: 'proof_request'; status: string; expires_at: string | null; reviewed_at: string | null }
   | { source: 'pre_screening'; status: string | null; team_decision: string | null; asked_at: string | null }
   | null;

export type LockedEnd =
   /** They were asked, on the day given. */
   | { asked: string }
   /** A person on the team saw that it is locked, on the day given. */
   | { told: string }
   /** Nothing asks them and nobody knows: say so. `why` goes after the first line. */
   | { tell: string }
   | null;

const more = (n: number) => `They sent ${n === 1 ? 'another paper' : `${n} more papers`} after it, so nothing asks for its password any more.`;
const NOBODY = 'Nothing asks them for its password.';

/** Where this locked PDF ended. Null = too early to say, or there is nothing to do. Pure. */
export const lockedEnd = (row: LockedEndRow, paper: LockedPaper, now: number): LockedEnd => {
   const age = now - Date.parse(row.found_at);
   if (!paper || !(age >= SETTLE_MS)) return null;
   switch (paper.source) {
      case 'income_doc': {
         if (paper.decision) return { told: paper.decided_at ?? row.found_at };
         if (paper.status === 'pending' || paper.status === 'processing') return age < STUCK_MS ? null : { tell: NOBODY };
         if (paper.verdict === 'resend' && paper.resend_reason === 'password_protected')
            return paper.later ? { tell: more(paper.later) } : { asked: paper.notified_at ?? paper.analyzed_at ?? row.found_at };
         // Waits for a person for another reason (a sign of a fake): the team's card says that it is locked.
         if (/password-protected/i.test(paper.error ?? '')) return { told: paper.analyzed_at ?? row.found_at };
         return { tell: NOBODY };
      }
      case 'statement': {
         // Not sent in yet: the card that asked is still where they left it.
         if (!paper.submitted_at) return { asked: row.found_at };
         const said = paper.unlock === 'failed' || (paper.problems ?? []).includes('locked');
         if (said && paper.team_posted_at) return { told: paper.team_posted_at };
         return now - Date.parse(paper.submitted_at) < SETTLE_MS ? null : { tell: 'They went on with screenshots at sign-up.' };
      }
      case 'proof_request': {
         if (row.asked_at) return null;
         if (paper.status === 'submitted' || (paper.status === 'open' && Date.parse(paper.expires_at ?? '') > now)) return { asked: row.found_at };
         if (paper.reviewed_at) return { told: paper.reviewed_at };
         return { tell: 'Their link is closed, so nothing asks for its password any more.' };
      }
      case 'pre_screening': {
         if (row.asked_at) return null;
         if (paper.asked_at) return { asked: paper.asked_at };
         if (paper.team_decision) return { told: row.found_at };
         return age < STUCK_MS ? null : { tell: NOBODY };
      }
   }
};

const WHAT: Record<PdfSource, string> = { statement: 'money history', income_doc: 'proof of income', pre_screening: 'sign-up papers', proof_request: 'proof link' };
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short' });

/** The team's line: one per person. Pure. */
export const lockedEndLine = (who: string, files: Array<{ source: PdfSource; found_at: string; why: string }>): string => {
   const first = files[0];
   return [
      files.length === 1 ? `🔒 ${who}: a locked PDF nobody has opened (${WHAT[first.source]}, ${day(first.found_at)})` : `🔒 ${who}: ${files.length} locked PDFs nobody has opened`,
      ...(files.length === 1 ? [first.why] : files.map((f) => `• ${WHAT[f.source]}, ${day(f.found_at)}: ${f.why}`)),
      'If you still need it, ask them for screenshots of every page.'
   ].join('\n');
};

// deno-lint-ignore no-explicit-any
type Any = any;
const byId = (rows: Any[] | null) => new Map<string, Any>((rows ?? []).map((r) => [String(r.id), r]));

/** The papers those rows belong to, and who was turned down. Throws when a read fails: then nothing is said this time. */
const load = async (svc: SupabaseClient, rows: LockedEndRow[]) => {
   const ids = (source: PdfSource) => [...new Set(rows.filter((r) => r.source === source && r.source_id).map((r) => r.source_id!))];
   const users = [...new Set(rows.map((r) => r.user_id))];
   const ask = async (table: string, fields: string, column: string, values: string[]): Promise<Any[]> => {
      if (!values.length) return [];
      const { data, error } = await (svc as Any).from(table).select(fields).in(column, values).limit(1000);
      if (error) throw new Error(`${table}: ${error.message}`);
      return data ?? [];
   };
   const [docs, statements, links, screenings, people] = await Promise.all([
      // All their papers, not only the locked ones: what came after counts.
      ask('income_documents', 'id, user_id, status, verdict, resend_reason, decision, decided_at, error, notified_at, analyzed_at, created_at', 'user_id', ids('income_doc').length ? users : []),
      ask('borrower_statements', 'id, submitted_at, team_posted_at, unlock, problems', 'id', ids('statement')),
      ask('proof_requests', 'id, status, expires_at, reviewed_at', 'id', ids('proof_request')),
      ask('pre_screenings', 'id, status, team_decision, grade->>pdf_unlock_asked_at', 'id', ids('pre_screening')),
      ask('users', 'id, username, display_name, loan_access_status', 'id', users)
   ]);
   const maps = { income_doc: byId(docs), statement: byId(statements), proof_request: byId(links), pre_screening: byId(screenings) };
   const paperOf = (row: LockedEndRow): LockedPaper => {
      const p = row.source_id ? maps[row.source].get(row.source_id) : null;
      if (!p) return null;
      if (row.source === 'income_doc') return { ...p, source: 'income_doc', later: docs.filter((d) => d.user_id === p.user_id && Date.parse(d.created_at) > Date.parse(p.created_at)).length };
      if (row.source === 'pre_screening') return { source: 'pre_screening', status: p.status, team_decision: p.team_decision, asked_at: p.pdf_unlock_asked_at ?? null };
      return { ...p, source: row.source };
   };
   return { paperOf, person: byId(people) };
};

/** Writes down where each locked PDF ended, and tells the team about the ones nobody knows of. Returns who the team was told about. Never throws. */
export async function settleLockedPdfs(svc: SupabaseClient, opts: { dry?: boolean; now?: number } = {}): Promise<string[]> {
   const now = opts.now ?? Date.now();
   const out: string[] = [];
   try {
      const { data, error } = await svc
         .from('locked_pdfs')
         .select('bucket, path, user_id, source, source_id, found_at, asked_at, asked_elsewhere_at')
         .is('opened_at', null)
         .is('team_told_at', null)
         .gte('found_at', new Date(now - WAIT_MS).toISOString())
         .lte('found_at', new Date(now - SETTLE_MS).toISOString())
         .order('found_at', { ascending: true })
         .limit(PER_SWEEP);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as LockedEndRow[];
      if (!rows.length) return out;
      const { paperOf, person } = await load(svc, rows);
      const mark = async (r: LockedEndRow, values: Record<string, string>) => {
         const { data: done } = await svc.from('locked_pdfs').update(values).eq('bucket', r.bucket).eq('path', r.path).is('opened_at', null).is('team_told_at', null).select('path');
         return Boolean(done?.length);
      };
      const tell = new Map<string, Array<{ row: LockedEndRow; why: string }>>();
      for (const row of rows) {
         const who = person.get(row.user_id);
         if (!who || who.loan_access_status === 'rejected') continue;
         const end = lockedEnd(row, paperOf(row), now);
         if (!end) continue;
         if ('tell' in end) tell.set(row.user_id, [...(tell.get(row.user_id) ?? []), { row, why: end.tell }]);
         else if (opts.dry) continue;
         else if ('told' in end) await mark(row, { team_told_at: end.told });
         else if (!row.asked_at && !row.asked_elsewhere_at) await mark(row, { asked_elsewhere_at: end.asked });
      }
      if (!tell.size) return out;
      const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
      const chat = (setting as { value?: string } | null)?.value;
      if (!chat) return out;
      for (const [userId, files] of tell) {
         const u = person.get(userId);
         const name = u.username ? `@${u.username}` : u.display_name?.trim() || 'Someone';
         if (opts.dry) {
            out.push(name);
            continue;
         }
         // Marked first: never said twice. Taken back when the post did not go out.
         const mine: typeof files = [];
         for (const f of files) if (await mark(f.row, { team_told_at: new Date(now).toISOString() })) mine.push(f);
         if (!mine.length) continue;
         const sent = await sendTelegramMessage(chat, lockedEndLine(name, mine.map((f) => ({ source: f.row.source, found_at: f.row.found_at, why: f.why }))), {
            aboutUserIds: [userId],
            inlineKeyboard: [[{ text: '👀 Open their page', url: `https://moodeng.app/admin/user/${userId}` }]]
         }).then(
            () => true,
            () => false
         );
         if (sent) out.push(name);
         else for (const f of mine) await svc.from('locked_pdfs').update({ team_told_at: null }).eq('bucket', f.row.bucket).eq('path', f.row.path);
      }
   } catch (err) {
      console.error('locked pdf: where it ended failed', err instanceof Error ? err.message : err);
   }
   return out;
}
