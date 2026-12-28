import type { AdminIncomeDocument } from '@/app/admin/adminSupabase';
import type { BentoTone } from '@/app/admin/bento/Bento';
import type { PaperCheck } from '@/app/admin/papers/paperWords';
import { paperWorries } from '@/app/admin/proof/paperWorries';

import { claimedIncome, isPlacedBand } from '../../../../supabase/functions/_shared/saidPay';

// The words on the card of one income paper. Pure.

export const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Red only with evidence for it (paperWorries.ts): a sum that is off is amber. */
export const shownRisk = (doc: AdminIncomeDocument) =>
   doc.risk === 'red' && !paperWorries({ ...doc, decision: null }).some((w) => w.level === 'red') ? 'orange' : doc.risk;

// The automatic verdict, like Didit's status: what the checks concluded before anyone looked.
const VERDICT: Record<string, { tone: BentoTone; words: string }> = {
   looks_good: { tone: 'good', words: 'Looks good' },
   needs_review: { tone: 'warn', words: 'Needs review' },
   resend: { tone: 'plain', words: 'Asked to send again' }
};
/** "Looks good" may not stand next to a part of the proof that is still missing. */
export const verdictOf = (doc: AdminIncomeDocument): { tone: BentoTone; words: string } | null =>
   doc.verdict === 'looks_good' &&
   !doc.decision &&
   doc.checks?.some((c) => c.status === 'skip' && (c.key === 'income' || c.key === 'recent'))
      ? { tone: 'warn', words: 'Not proven yet' }
      : doc.verdict
        ? (VERDICT[doc.verdict] ?? null)
        : null;

// pass = the paper shows it, skip = not shown yet (supabase/functions/_shared/incomeCard.ts).
const TONE = { pass: 'good', warn: 'warn', fail: 'bad', skip: 'plain' } as const;
export const NOT_CHECKED = 'Not checked, we could not read it';

/** The checks as boxes. A paper that waits for Claude only keeps what the files themselves already showed. Pure. */
export function checkBoxes(doc: AdminIncomeDocument, waits: boolean): PaperCheck[] {
   return (doc.checks ?? [])
      .filter((c) => !waits || (c.key !== 'readable' && (c.status === 'warn' || c.status === 'fail')))
      .map((c) => ({
         key: c.key,
         tone: TONE[c.status] ?? 'plain',
         label: c.label,
         notes: c.status === 'skip' && !c.notes.length ? [NOT_CHECKED] : c.notes
      }));
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "2 problems, 1 to look at, 1 not shown yet, 5 fine." null = no checks. Pure. */
export function checksLine(checks: readonly PaperCheck[]): string | null {
   if (!checks.length) return null;
   const n = (tone: BentoTone) => checks.filter((c) => c.tone === tone).length;
   if (n('good') === checks.length) return `All ${checks.length} checks fine.`;
   return `${[
      n('bad') ? count(n('bad'), 'problem', 'problems') : '',
      n('warn') ? `${n('warn')} to look at` : '',
      n('plain') ? `${n('plain')} not shown yet` : '',
      n('good') ? `${n('good')} fine` : ''
   ]
      .filter(Boolean)
      .join(', ')}.`;
}

export const STATUS_LINE: Record<string, string> = {
   pending: 'Waiting to be read.',
   processing: 'The AI is reading it.',
   skipped: 'No AI read it (no API key). Open the files and check by hand.'
};
export const READ_FAILED = 'The read failed. Open the files and check by hand.';

const typeWords = (type: string | null) => {
   const words = (type ?? 'document').replace(/_/g, ' ');
   return words.charAt(0).toUpperCase() + words.slice(1);
};
const onMessenger = (doc: AdminIncomeDocument) => doc.note?.startsWith('Sent on Messenger') ?? false;

/** The few facts needed to judge it, each a short tag: [quiet name, the fact]. Pure. */
export function sendTags(doc: AdminIncomeDocument): Array<[string, string]> {
   const said = doc.user?.monthly_income;
   const band = said ? claimedIncome(said)?.label : null;
   return [
      ['Paper', typeWords(doc.doc_type)],
      ...(doc.requested_amount ? [['Asks for', `$${Number(doc.requested_amount)}`] as [string, string]] : []),
      ...(said
         ? [(isPlacedBand(said) ? ['We placed them at', `${band} a month`] : ['They said', `${band ?? said} a month`]) as [string, string]]
         : []),
      ...(doc.score != null ? [['AI score', `${doc.score} of 100`] as [string, string]] : [])
   ];
}

/** The rest about the send, for the part that opens on a tap. Pure. */
export function sendFacts(doc: AdminIncomeDocument): string[] {
   const t = doc.tier;
   return [
      `Sent ${bkk(doc.created_at)}, Bangkok time${onMessenger(doc) ? (doc.note?.endsWith('unasked') ? ', on Messenger, without being asked' : ', on Messenger') : ''}.`,
      t
         ? `For the $${t.min} step: ${[
              t.months ? `${t.months} or more months` : 'any recent paper',
              t.fresh ? 'fresh' : '',
              t.maxShare != null ? `repaying takes at most ${Math.round(t.maxShare * 100)}% of the pay` : '',
              t.liveCall ? 'live GCash on the call' : '',
              t.autoApprove ? 'approves itself if every check passes' : ''
           ]
              .filter(Boolean)
              .join(', ')}.`
         : '',
      doc.note ? `Their note: “${doc.note}”` : ''
   ].filter(Boolean);
}

/** "Approved by Emma. They were told." Pure. */
export const decidedWords = (doc: AdminIncomeDocument): string =>
   `by ${doc.decided_by ?? 'admin'}${doc.notified_at ? '. They were told.' : '.'}`;

export type IncomeAccount = NonNullable<NonNullable<AdminIncomeDocument['extracted']>['accounts']>[number];

/** Two accounts in one send: each has its own table, its own currency and its own T1, T2… Pure. */
export const accountsOf = (doc: AdminIncomeDocument): IncomeAccount[] =>
   [doc.extracted, ...(doc.extracted?.accounts ?? [])].flatMap((a) => (a?.transactions?.length ? [a] : []));
