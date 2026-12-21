// Papers a borrower sent that no AI has read, because our read failed (no AI credit, a download that broke). The risk
// check (riskVerdict.ts) names them: on 2026-12-19 both AI accounts were empty and a new electric bill was not mentioned.
// Only our own failures: a photo we read and turned down, or "not income", was looked at.
import { shortDate } from './statementWords.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type CardSend = { card?: unknown; path?: unknown; failed?: unknown; created_at?: unknown };
export type DocSend = { status?: unknown; error?: unknown; created_at?: unknown };

/** How far back: an older paper has been dealt with, or sent again. */
export const UNREAD_DAYS = 30;

const cardName = (s: CardSend): string => {
   if (s.card === 'gscore') return 'GScore photo';
   if (s.card === 'rent') return 'rent paper';
   return /\/bill-elec-/.test(String(s.path ?? '')) ? 'electric bill' : 'bill';
};
/** Manila's day, where the borrower is. */
const dayOf = (at: unknown): string => {
   const t = Date.parse(String(at ?? ''));
   return (Number.isFinite(t) && shortDate(new Date(t + 8 * 3600_000).toISOString())) || 'day not known';
};

/** Both lists newest first. A kind of card counts only when its newest send failed; a file, when nothing newer was read. Pure. */
export const unreadPapers = (cards: CardSend[], docs: DocSend[]): string[] => {
   const out: string[] = [];
   const seen = new Set<string>();
   for (const s of cards) {
      const name = cardName(s);
      if (seen.has(name)) continue;
      seen.add(name);
      if (s.failed === true) out.push(`${name} (sent ${dayOf(s.created_at)})`);
   }
   const newest = docs[0];
   if (newest?.status === 'failed' && /^(read|download) failed/i.test(String(newest.error ?? '')))
      out.push(`proof of income (sent ${dayOf(newest.created_at)})`);
   return out;
};

/** Never throws: the risk check goes on without it. */
export const loadUnreadPapers = async (svc: Svc, userId: string): Promise<string[]> => {
   try {
      const since = new Date(Date.now() - UNREAD_DAYS * 86_400_000).toISOString();
      const [cards, docs] = await Promise.all([
         svc
            .from('evidence_card_attempts')
            .select('card, path, failed, created_at')
            .eq('user_id', userId)
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .limit(30),
         svc
            .from('income_documents')
            .select('status, error, created_at')
            .eq('user_id', userId)
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .limit(1)
      ]);
      return unreadPapers(Array.isArray(cards?.data) ? cards.data : [], Array.isArray(docs?.data) ? docs.data : []);
   } catch (err) {
      console.error('unread papers not loaded', err instanceof Error ? err.message : err);
      return [];
   }
};
