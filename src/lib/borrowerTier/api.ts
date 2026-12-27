import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The Fund popup's "Why this tier" panel (admins only). Reads come from public.admin_borrower_tier_panel;
// "Ask AI again" calls admin-fund-loan {action:'tier_review'}; "Change tier" calls
// public.admin_set_limit_ceiling (a person's choice, with a reason). The AI never changes a tier itself.

export type TierId = 'g1' | 'g2' | 'g3' | 'g4' | 'g5';

export interface TierChoice {
   id: TierId;
   name: string;
   cap: number;
   band: string;
}

export interface BorrowerAiReview {
   tier_suggested: TierId | null;
   tier_now?: string | null;
   repay_chance: number | null;
   verdict: 'lend' | 'careful' | 'hold' | null;
   summary: string;
   reasons: string[] | null;
   flags: string[] | null;
   lessons_live?: number | null;
   made_by?: 'admin' | 'batch';
   at: string;
   /** Older than their newest document, loan, repayment or team tier change: the panel reads again. */
   stale?: boolean;
}

export interface TierPanelInput {
   on_tiers?: boolean;
   limit_usd?: number;
   job?: string;
   /** users.monthly_income: what they tapped, or the band we placed them in (saidPay.ts tells which). */
   signup_income_band_usd?: string;
   payday?: string;
   tier?: { group?: TierId | null; name?: string; ceiling?: number; source?: string; tier?: number } | null;
   team_tier_note?: string;
   pre_screening?: {
      score?: number;
      verdict?: string;
      repay_chance?: number;
      said_money?: string;
      employment_proof?: string;
      income_proof?: { type?: string; monthly_in_php?: string; net_pay_php?: string; months_covered?: string; score_of_10?: string; note?: string };
   };
   income_documents?: Array<{ at?: string; type?: string; verdict?: string; risk?: string; score?: number; monthly_php?: number; team_decision?: string }>;
   loan_history?: { funded?: number; repaid_on_time?: number; repaid_late?: number; open?: number; open_past_due?: number };
}

export interface TierPanel {
   input: TierPanelInput | null;
   review: BorrowerAiReview | null;
   tiers: TierChoice[];
}

export async function getTierPanel(userId: string): Promise<TierPanel> {
   const supabase = getSupabaseBrowserClient();
   const { data, error } = await supabase.rpc('admin_borrower_tier_panel', { p_user: userId });
   if (error) throw new Error(error.message || 'Could not load the tier');
   return data as TierPanel;
}

export async function askAiReview(userId: string): Promise<BorrowerAiReview> {
   const supabase = getSupabaseBrowserClient();
   const { data, error } = await supabase.functions.invoke('admin-fund-loan', { body: { action: 'tier_review', userId } });
   if (error || !data?.ok) throw new Error(data?.error || error?.message || 'The AI could not read this borrower');
   return data.review as BorrowerAiReview;
}

/** tier null = back to automatic (the team row is removed). */
export async function setBorrowerTier(userId: string, tier: TierChoice | null, reason: string): Promise<void> {
   const supabase = getSupabaseBrowserClient();
   const note = reason.trim();
   const { error } = await supabase.rpc('admin_set_limit_ceiling', {
      p_user: userId,
      p_ceiling: tier ? tier.cap : null,
      // Kept in the audit log either way (a removed row keeps no note of its own).
      p_note: `Fund popup: ${note}`,
      p_group: tier ? tier.id : null
   });
   if (error) throw new Error(error.message || 'Could not change the tier');
}
