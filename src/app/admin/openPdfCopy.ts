import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** How long "no row" is believed: a locked file gets its row only once the AI has tried to read it. */
const NO_ROW_MS = 5 * 60_000;
/** What we know: the open copy for good, the file itself for a few minutes. */
const known = new Map<string, { open: string; until: number }>();

/**
 * The file to open for the team: a locked PDF's copy without a password once the AI opened it
 * (public.locked_pdfs, supabase/functions/_shared/lockedPdfs.ts), else the file itself. Never throws.
 * A copy is asked for once; a file with no row is asked again after a few minutes, a locked one every time.
 */
export async function openPdfCopy(bucket: 'income-docs' | 'pre-screenings' | 'proof-requests', path: string): Promise<string> {
   if (!/\.pdf$/i.test(path)) return path;
   const key = `${bucket}:${path}`;
   const had = known.get(key);
   if (had && had.until > Date.now()) return had.open;
   try {
      const { data, error } = await getSupabaseBrowserClient()
         .from('locked_pdfs')
         .select('open_path')
         .eq('bucket', bucket)
         .eq('path', path)
         .maybeSingle();
      const row = data as { open_path: string | null } | null;
      const open = row?.open_path ?? path;
      if (!error && (!row || row.open_path)) known.set(key, { open, until: row ? Infinity : Date.now() + NO_ROW_MS });
      return open;
   } catch {
      return path;
   }
}
