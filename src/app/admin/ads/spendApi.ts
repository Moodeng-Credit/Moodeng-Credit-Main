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
   const report = data as unknown as AdsReport;
   // The database still has the first version of the report, without where people came from: as good as not there.
   if (!report.borrowers) throw new AdsOffError('old report');
   return report;
}

/** Addresses for the saved posters, good for an hour. A poster that could not be opened is left out. */
export async function loadPosters(paths: string[]): Promise<Record<string, string>> {
   if (!paths.length) return {};
   const { data, error } = await getSupabaseBrowserClient().storage.from('spend-posters').createSignedUrls(paths, 3600);
   if (error) throw error;
   return Object.fromEntries(
      (data ?? []).flatMap((file: { path: string | null; signedUrl: string }) =>
         file.path && file.signedUrl ? [[file.path, file.signedUrl]] : []
      )
   );
}

/** Asks for new numbers from Meta. The server reads at most once every few minutes. */
export async function readMetaAgain(): Promise<void> {
   const { error } = await getSupabaseBrowserClient().functions.invoke('meta-ads', { body: {} });
   if (error) throw error;
}
