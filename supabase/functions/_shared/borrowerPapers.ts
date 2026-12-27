// Everything a borrower has sent, put together for moreAsks.ts: what is still missing is a question about the person, not
// about one send (2026-12-18). The sign (a transfer from their other wallet) can be in one send and the "lend" in another,
// and two sends can be read at the same moment.
// Names from incomeDocs.ts are only used inside functions (it imports this file).
import { otherAccounts, printsNumber, surelyTwoAccounts } from './docAccounts.ts';
import { type Extracted, statementNumber } from './incomeDocs.ts';
import { isEarnings, type MissingPaper, MORE_ASKS_SWITCH, moreAsksOn, otherAccountMissing, OTHER_ACCOUNT_FLAG, restate, restOfPayMissing, SPENDING_ACCOUNT_FLAG, spendingAccountMissing } from './moreAsks.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
export type SentPaper = {
   id: string;
   created_at: string;
   status: string;
   verdict: string | null;
   decision: string | null;
   extracted: Extracted | null;
   flags?: unknown;
   ai_note?: string | null;
   questions?: unknown;
   answers?: unknown;
};
export type BorrowerPapers = { on: boolean; phones: Array<string | null>; sends: SentPaper[]; signUp: Extracted[]; /** Bank histories from sign-up, a proof link or the statement check. */ signUpBank?: Extracted[]; reading: string[] };

const DAY = 86_400_000;
/** A send still being read after this long has failed. */
const READING_MS = 6 * 60_000;

const usable = (d: Extracted | null | undefined): d is Extracted => !!d && Array.isArray(d.transactions) && d.readable !== false;
const accountsOf = (d: Extracted): Extracted[] => [d, ...otherAccounts(d)];

/** What is missing for one send of this borrower. A send we asked them to do again is not a paper we have. Pure. */
export const missingFor = (b: BorrowerPapers, sendId: string): MissingPaper[] => {
   if (!b.on) return [];
   const sends = b.sends.filter((s) => s.verdict !== 'resend' && usable(s.extracted)).sort((x, y) => y.created_at.localeCompare(x.created_at));
   const docs = sends.flatMap((s) =>
      accountsOf(s.extracted!).map((d) => ({ ...d, send: s.id, asked: (Array.isArray(s.flags) ? s.flags : []).some((f: { code?: string }) => f?.code === OTHER_ACCOUNT_FLAG) }))
   );
   const own = sends.find((s) => s.id === sendId)?.extracted;
   const flagged = (s: SentPaper, code: string) => (Array.isArray(s.flags) ? s.flags : []).some((f: { code?: string }) => f?.code === code);
   // The team said yes with a bank history in front of them: that one and the older ones are settled.
   const yesAt = sends.find((s) => s.decision === 'approved' && accountsOf(s.extracted!).some((d) => d.doc_type === 'bank_statement'))?.created_at ?? null;
   return [
      spendingAccountMissing(
         [
            ...sends.flatMap((s) => accountsOf(s.extracted!).map((d) => ({ ...d, asked: flagged(s, SPENDING_ACCOUNT_FLAG), settled: !!yesAt && s.created_at <= yesAt }))),
            ...b.signUp,
            ...(b.signUpBank ?? []).map((d) => ({ ...d, settled: !!yesAt }))
         ],
         surelyTwoAccounts,
         printsNumber
      ),
      otherAccountMissing([...docs, ...b.signUp], b.phones, statementNumber),
      own && isEarnings(own.doc_type) ? restOfPayMissing(own, docs.filter((d) => d.send !== sendId)) : null
   ].filter((m): m is MissingPaper => m !== null);
};

/** Null when it could not be read: the caller then knows nothing is sure. */
export const loadBorrowerPapers = async (svc: Svc, userId: string): Promise<BorrowerPapers | null> => {
   const since = new Date(Date.now() - 120 * DAY).toISOString();
   const scansOf = (types: string[]) =>
      svc.from('document_scans').select('extracted').eq('user_id', userId).in('doc_type', types).neq('origin', 'income_doc').gte('created_at', since).order('created_at', { ascending: false }).limit(8);
   const [sends, scans, bankScans, user, sw] = await Promise.all([
      svc
         .from('income_documents')
         .select('id, created_at, status, verdict, decision, extracted, flags, ai_note, questions, answers')
         .eq('user_id', userId)
         .gte('created_at', since)
         .order('created_at', { ascending: false })
         .limit(12),
      // What they sent at sign-up, on a proof link, or for the statement check.
      scansOf(['gcash_history', 'maya_history']),
      scansOf(['bank_statement']),
      svc.from('users').select('whatsapp_number, viber_number').eq('id', userId).maybeSingle(),
      svc.from('telegram_bot_settings').select('value').eq('key', MORE_ASKS_SWITCH).maybeSingle()
   ]);
   if (sends.error || user.error || scans.error || bankScans.error) {
      console.error('borrower papers not read', (sends.error ?? user.error ?? scans.error ?? bankScans.error).message);
      return null;
   }
   const rows = (sends.data ?? []) as SentPaper[];
   return {
      on: moreAsksOn(sw.data?.value),
      phones: [user.data?.whatsapp_number ?? null, user.data?.viber_number ?? null],
      sends: rows.filter((r) => r.status === 'done'),
      signUpBank: ((bankScans.data ?? []) as Array<{ extracted: Extracted | null }>).map((r) => r.extracted).filter(usable),
      signUp: ((scans.data ?? []) as Array<{ extracted: Extracted | null }>).map((r) => r.extracted).filter(usable),
      reading: rows.filter((r) => (r.status === 'pending' || r.status === 'processing') && Date.now() - Date.parse(r.created_at) < READING_MS).map((r) => r.id)
   };
};

/**
 * After a send is saved: every undecided send of theirs says what is missing now. Whichever of two sends read side by
 * side is saved last puts both right. Never throws, never decides, messages nobody.
 */
export const restateSends = async (svc: Svc, userId: string): Promise<void> => {
   try {
      const b = await loadBorrowerPapers(svc, userId);
      if (!b?.on) return;
      for (const s of b.sends) {
         if (s.decision || s.verdict === 'resend') continue;
         const next = restate(s, missingFor(b, s.id));
         if (!next) continue;
         const { error } = await svc.from('income_documents').update(next).eq('id', s.id).is('decision', null);
         if (error) console.error('income doc: send not restated', error.message);
      }
   } catch (err) {
      console.error('income doc: sends not restated', err instanceof Error ? err.message : err);
   }
};

/**
 * Read only, switch on or off: who with a paper from the last `days` days is missing something, by the same code
 * (kyc-cross-check {"more_asks_try": days}). Ids, the last 4 digits and dates only.
 */
export const tryMissing = async (svc: Svc, days: number) => {
   const { data, error } = await svc.from('income_documents').select('user_id').eq('status', 'done').gte('created_at', new Date(Date.now() - days * DAY).toISOString()).limit(500);
   if (error) return { ok: false, error: error.message };
   const people = [...new Set(((data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id))];
   const found: unknown[] = [];
   let unread = 0;
   for (const userId of people) {
      const b = await loadBorrowerPapers(svc, userId);
      if (!b) unread++;
      for (const s of b?.sends ?? [])
         for (const m of missingFor({ ...b!, on: true }, s.id)) found.push({ user: userId, send: s.id.slice(0, 8), at: s.created_at.slice(0, 10), type: s.extracted?.doc_type ?? null, verdict: s.verdict, decision: s.decision, ...m });
   }
   return { ok: true, people: people.length, unread, found };
};
