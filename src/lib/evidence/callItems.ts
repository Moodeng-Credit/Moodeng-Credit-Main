// Evidence spec phase 5: the call sheet's open items. A short list of what is still open or was left for the call,
// worked out in code from public.borrower_evidence rows (never by an AI, never cached), shown next to the AI call
// brief (src/app/admin/CallBrief.tsx). The AI brief's prompt is not touched.
//
// Pure: no I/O, no clock (the caller passes `now`). Team only; nothing here holds, rejects, approves or scores anyone.
import { APPS_KEYS, APPS_UNREAD_LINE, type ClaimsEvidenceRow, EVIDENCE_KEYS, FOLLOWUP_KEY, settlePending } from '@/lib/evidence/claims';
import { pesos } from '@/lib/evidence/docMeaning';
import { under4Months } from '@/lib/evidence/teamView';
import { NOT_SURE, SOMETHING_ELSE } from '@/lib/intake/followups';

export const CALL_ITEM = {
   gscore: 'Ask to see GScore and GCredit',
   under4: 'Under 4 months in this job: ask about the job before',
   seenWrong: 'They said our read of their proof is wrong: ask what is wrong with it',
   /** "This is wrong" on the recap after the statement step (its own row, seen:gcash). */
   seenWrongGcash: 'They said our read of their GCash history is wrong: ask what is wrong with it',
   apps: 'Ask to see the apps on their phone',
   appsUnread: APPS_UNREAD_LINE
} as const;

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const value = (r: ClaimsEvidenceRow | undefined): Record<string, unknown> =>
   r && r.value && typeof r.value === 'object' && !Array.isArray(r.value) ? r.value : {};

/**
 * One line per item still open or left for the call, in a fixed order: GScore, under 4 months, "This is wrong" on a
 * read (the proof's, then the statement step's GCash history), then each sender answered "Something else", each cash-in "Someone lent it to me" and each sender, cash-in or
 * deduction answered "Not sure" (by row key), then the apps
 * on their phone when they left them for the call or the recording could not be read (or was never read: a read still
 * pending 10 minutes after `now`, see claims.ts settlePending). Pure.
 */
export function callOpenItems(rows: ClaimsEvidenceRow[] | null | undefined, now?: number | null): string[] {
   const all = settlePending(
      (rows ?? []).filter((r) => r && typeof r.key === 'string'),
      now
   );
   const byKey = (k: string) => all.find((r) => r.key === k);
   const out: string[] = [];

   const gscore = str(value(byKey(EVIDENCE_KEYS.gscore)).status);
   if (gscore === 'cant' || gscore === 'call') out.push(CALL_ITEM.gscore);

   const u4 = under4Months(all);
   if (u4.said || u4.paper) {
      const why = [
         u4.said ? 'they said less than 4 months' : null,
         u4.paper
            ? `a paper says ${u4.paperDate ? `they started ${u4.paperDate}` : 'so'}${u4.paperMonths != null ? `, ${u4.paperMonths} month${u4.paperMonths === 1 ? '' : 's'} before` : ''}`
            : null
      ].filter(Boolean);
      out.push(`${CALL_ITEM.under4} (${why.join('; ')})`);
   }

   if (str(value(byKey(EVIDENCE_KEYS.seenProof)).answer) === 'wrong') out.push(CALL_ITEM.seenWrong);
   if (str(value(byKey(EVIDENCE_KEYS.seenGcash)).answer) === 'wrong') out.push(CALL_ITEM.seenWrongGcash);

   const followups = all.filter((r) => FOLLOWUP_KEY.test(r.key)).sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
   for (const r of followups) {
      const v = value(r);
      const kind = str(v.kind);
      const option = str(v.option);
      const amount = num(v.php);
      const peso = amount != null ? pesos(amount) : 'the money';
      const date = day(v.date);
      if (kind === 'sender' && option === SOMETHING_ELSE.id) {
         const from = str(v.label);
         const said = str(v.text);
         out.push(
            `Ask who sent ${peso}${date ? ` on ${date}` : ''}${from ? ` (from ${from})` : ''}${said ? `. They said: "${said}"` : ''}`
         );
      } else if (kind === 'cash_in' && option === 'lent') {
         out.push(`Ask who lent ${peso}${date ? ` (cash in on ${date})` : ''} and when it is due`);
      } else if (option === NOT_SURE && (kind === 'sender' || kind === 'cash_in' || kind === 'deduct')) {
         // "Not sure": the team asks in the call (the read's own amount, date and name or label).
         const on = `Ask about ${peso}${date ? ` on ${date}` : ''}`;
         const named = str(v.label);
         if (kind === 'sender') out.push(`${on}${named ? ` (from ${named})` : ''}: they were not sure who sent it`);
         else if (kind === 'cash_in') out.push(`${on}: they were not sure where the cash came from`);
         else out.push(`${on}${named ? ` (${named})` : ''}: they were not sure if the ${peso} deduction is still running`);
      } else if (kind === 'lump' && option === NOT_SURE) {
         // "Not sure" what a lump taken from their pay is for: the team asks in the call (team words only).
         const named = str(v.label);
         out.push(`Ask about the ${peso} deduction${named ? ` (${named})` : ''}: they were not sure what it is for`);
      }
   }

   // The recording: a read that never finished (pending over 10 minutes) gets its own line; one still running gets none
   // yet; "in the call" or a recording that could not be read gets the usual line. One line at most.
   const appsRec = byKey(APPS_KEYS.recording);
   const rec = value(appsRec);
   const recStatus = str(rec.status);
   if (appsRec && recStatus === 'failed' && rec.unread === true) out.push(CALL_ITEM.appsUnread);
   else if (byKey(APPS_KEYS.call) || (appsRec && recStatus !== 'read' && recStatus !== 'pending')) out.push(CALL_ITEM.apps);
   return out;
}
