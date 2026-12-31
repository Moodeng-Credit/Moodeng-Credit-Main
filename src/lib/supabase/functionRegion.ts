/**
 * Supabase runs a server function in the data centre nearest the caller: for the Philippines that is Singapore, sometimes
 * Seoul. Our database is in Mumbai, so every question a function asked it crossed half of Asia and back. Measured
 * 2027-01-01 with loan-access's own db_ping: one database question took about 200 ms from Singapore and about 25 ms from
 * Mumbai, and a function with a single question was already no slower end to end.
 *
 * So the app sends its function calls to the database's region: one longer trip for the caller, then every question the
 * function asks is next door.
 *
 * Only as an option in the address. Never the `x-region` header, and never supabase-js's own `region` option (it sends
 * that header): our functions' CORS answers allow `authorization, x-client-info, apikey, content-type` only, so the
 * browser would refuse every call. `src/test/functionRegion.test.ts` holds this.
 *
 * If the database ever moves, this is the one place to change.
 */
export const DATABASE_REGION = 'ap-south-1';

const REGION_OPTION = 'forceFunctionRegion';

/** The address of a server function, set to run next to the database. Any other address comes back untouched. */
export function nearDatabase(address: string): string {
   let url: URL;
   try {
      url = new URL(address);
   } catch {
      return address;
   }
   if (!url.pathname.startsWith('/functions/v1/') || url.searchParams.has(REGION_OPTION)) return address;
   url.searchParams.set(REGION_OPTION, DATABASE_REGION);
   return url.toString();
}

/** For the Supabase client: the same fetch, with function calls sent next to the database. */
export const fetchNearDatabase =
   (next: typeof fetch): typeof fetch =>
   (input, init) => {
      if (typeof input === 'string') return next(nearDatabase(input), init);
      if (input instanceof URL) return next(new URL(nearDatabase(input.href)), init);
      return next(input, init);
   };
