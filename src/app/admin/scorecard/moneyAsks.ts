import type { GoesRecipient, MoneyGoes } from '@/app/admin/scorecard/moneyGoes';
import { isWhoAnswer, type WhoAnswer } from '@/lib/moneyGoes/whoIsThis';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The "Who is this?" questions (public.borrower_money_asks): written here, by the team's scorecard, from the
// recipients moneyGoes.ts marks `ask`; read back with what the borrower said. Team only. The answer is what they
// SAID and nothing reads it for a number or a decision.
//
// Writing never touches an answer: the upsert sends only the question's own columns, and only unanswered rows that
// are no longer asked about are removed.

export type AskRow = {
   user_id: string;
   key: string;
   topic: 'recipient';
   kind: 'person' | 'account';
   label: string;
   php: number;
   times: number;
   paper: string;
};

/** The rows to store for one person: the recipients marked `ask`. Pure. */
export function askRows(userId: string, goes: MoneyGoes | null): AskRow[] {
   if (!goes) return [];
   return goes.recipients
      .filter((r): r is GoesRecipient & { kind: 'person' | 'account' } => r.ask && (r.kind === 'person' || r.kind === 'account'))
      .map((r) => ({
         user_id: userId,
         key: r.key.slice(0, 120),
         topic: 'recipient',
         kind: r.kind,
         label: r.label.slice(0, 80),
         php: Math.round(r.php * 100) / 100,
         times: Math.max(1, Math.round(r.times)),
         paper: goes.paper
      }));
}

const db = () => getSupabaseBrowserClient();

/**
 * Store this person's questions: upsert the current ones, then remove unanswered ones no longer asked about
 * (only when there is a money history to go by).
 * Never throws: true when stored, false when not (the table not there yet, or no connection).
 */
export async function syncMoneyAsks(userId: string, goes: MoneyGoes | null): Promise<boolean> {
   // No money history worked out (none stored, or it could not be read this time): leave the questions as they are.
   if (!goes) return true;
   try {
      const rows = askRows(userId, goes);
      if (rows.length) {
         const { error } = await db()
            .from('borrower_money_asks' as never)
            .upsert(rows as never, { onConflict: 'user_id,key' });
         if (error) return false;
      }
      let gone = db()
         .from('borrower_money_asks' as never)
         .delete()
         .eq('user_id' as never, userId as never)
         .eq('topic' as never, 'recipient' as never)
         .is('answer' as never, null);
      if (rows.length) gone = gone.not('key' as never, 'in', `(${rows.map((r) => `"${r.key.replace(/"/g, '')}"`).join(',')})`);
      const { error } = await gone;
      return !error;
   } catch {
      return false;
   }
}

/** What they said, by question key. Empty when nothing is answered or it could not be read. Never throws. */
export async function readMoneyAnswers(userId: string): Promise<Map<string, WhoAnswer>> {
   const out = new Map<string, WhoAnswer>();
   try {
      const { data, error } = await db()
         .from('borrower_money_asks' as never)
         .select('key, answer')
         .eq('user_id' as never, userId as never)
         .not('answer' as never, 'is', null);
      if (error) return out;
      for (const row of (data ?? []) as unknown as Array<{ key?: unknown; answer?: unknown }>)
         if (typeof row.key === 'string' && isWhoAnswer(row.answer)) out.set(row.key, row.answer);
   } catch {
      // Not readable: no answers shown.
   }
   return out;
}
