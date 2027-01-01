import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import { type BetDay, mergeDays } from '../../../supabase/functions/_shared/betSize';
import { type BetFacts, savedWhose, type Whose } from '../../../supabase/functions/_shared/betWhose';

// The betting a request waits for, all of it in one place (public.admin_betting_facts). Only shown to the team: it decides nothing.

type RawPaper = {
   src: string;
   at: string;
   php: number | null;
   open: number | null;
   names: string[] | null;
   type: string | null;
   days: Array<{ d?: string | null; php?: number | null }> | null;
};
export type RawBetting = { limit: number | null; papers: RawPaper[] | null; repaid: number | null; whose: unknown };

export type BettingPaper = { key: string; label: string; at: string; php: number; open: number; days: number };
export type Betting = {
   /** From here on it is a lot. */
   limit: number;
   /** What our rule goes by: the paper that shows the most. */
   biggest: number;
   /** Every day once, with the most any paper shows for it. */
   days: BetDay[];
   daySum: number;
   /** Pesos in a paper without a day we could read, at most. */
   undated: number;
   /** Bets whose amount nobody could read. */
   open: number;
   names: string[];
   papers: BettingPaper[];
   repaid: number;
   whose: { whose: Whose; facts: BetFacts } | null;
};

const LABEL: Record<string, string> = {
   gcash_history: 'GCash history',
   maya_history: 'Maya history',
   bank_statement: 'Bank history'
};
const FROM: Record<string, string> = { statement: 'Money history', 'sign-up': 'History from sign-up', 'proof link': 'History on a proof link' };

/** Pure. */
export function bettingOf(raw: RawBetting): Betting {
   const papers = (raw.papers ?? []).map((p, i) => {
      const days = mergeDays([(p.days ?? []).flatMap((x) => (x.d && Number(x.php) > 0 ? [{ d: x.d, php: Number(x.php) }] : []))]);
      return { p, days, key: `${p.src}|${p.at}|${i}`, php: Number(p.php) || 0, open: Number(p.open) || 0 };
   });
   const days = mergeDays(papers.map((x) => x.days));
   const sum = (list: readonly BetDay[]) => Math.round(list.reduce((n, x) => n + x.php, 0));
   return {
      limit: Number(raw.limit) || 1000,
      biggest: Math.round(Math.max(0, ...papers.map((x) => x.php))),
      days,
      daySum: sum(days),
      undated: Math.max(0, ...papers.map((x) => Math.round(x.php) - sum(x.days))),
      open: Math.max(0, ...papers.map((x) => x.open)),
      names: [...new Set(papers.flatMap((x) => x.p.names ?? []))],
      papers: papers.map((x) => ({
         key: x.key,
         label: FROM[x.p.src] ?? LABEL[x.p.type ?? ''] ?? 'Proof of income',
         at: x.p.at,
         php: Math.round(x.php),
         open: x.open,
         days: x.days.length
      })),
      repaid: Number(raw.repaid) || 0,
      whose: savedWhose(raw.whose)
   };
}

/** Throws when it can't be read: that is "not loaded", never "no betting". */
export async function loadBetting(userId: string): Promise<Betting> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_betting_facts' as never, { p_user: userId } as never);
   if (error) throw new Error((error as { message: string }).message);
   const raw = data as unknown as RawBetting | null;
   if (!Array.isArray(raw?.papers)) throw new Error('admin_betting_facts: no answer');
   return bettingOf(raw);
}
