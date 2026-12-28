import type { AdsReport } from '@/app/admin/ads/spendModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → Money → Facebook ads: the saved numbers (admin_ads_report) and a new look at Meta (the meta-ads function).

/** The database does not have the ads report yet. */
export class AdsOffError extends Error {}

/** Everything the page shows for these days (Bangkok days, both included). Throws when it could not be read. */
export async function loadAdsReport(from: string | null, to: string | null): Promise<AdsReport> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_ads_report' as never, { p_from: from, p_to: to } as never);
   if (error) {
      const { code, message } = error as { code?: string; message: string };
      if (code === 'PGRST202') throw new AdsOffError(message);
      throw new Error(message);
   }
   return data as unknown as AdsReport;
}

/** Asks for new numbers from Meta. The server reads at most once every few minutes. */
export async function readMetaAgain(): Promise<void> {
   const { error } = await getSupabaseBrowserClient().functions.invoke('meta-ads', { body: {} });
   if (error) throw error;
}
