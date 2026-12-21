import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * The file to open for the team: a locked PDF's copy without a password once the AI opened it
 * (public.locked_pdfs, supabase/functions/_shared/lockedPdfs.ts), else the file itself. Never throws.
 */
export async function openPdfCopy(bucket: 'income-docs' | 'pre-screenings' | 'proof-requests', path: string): Promise<string> {
   if (!/\.pdf$/i.test(path)) return path;
   try {
      const { data } = await getSupabaseBrowserClient().from('locked_pdfs').select('open_path').eq('bucket', bucket).eq('path', path).maybeSingle();
      return (data as { open_path: string | null } | null)?.open_path ?? path;
   } catch {
      return path;
   }
}
