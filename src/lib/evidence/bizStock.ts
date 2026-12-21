// Business branch story check: near-empty shelves vs high sales. The goods-for-sale photos (sari-sari shelves, a stall
// with its goods, an online seller's stock) carry a stock_level from the photo reader (supabase/functions/_shared/
// bizRead.ts BIZ_STOCK_PHOTOS), kept on the team's evidence row only. When a photo the reader matched looks nearly empty
// and what they said they make (or the orders their seller dashboard shows) is ₱14,000 a month or more, the team gets a
// note with the number. It sits next to the other story checks (bizNotes in src/lib/intake/business.ts) in buildClaims.
//
// Pure: no I/O, no clock. A team note only: no borrower reaction, no score, limit, meter or decision, no AI prompt.
import type { BizNote } from '@/lib/intake/business';

/** "High sales": at or above this a month. */
export const STOCK_NOTE_MIN_PHP = 14_000;
/** The photos whose read carries a stock_level (the ids in the one table, src/lib/intake/business.ts). */
export const STOCK_PHOTO_IDS: readonly string[] = ['shelves', 'stall', 'stock'];

export type StockPhotoFacts = {
   photo: string;
   matches_ask: boolean;
   stock_level: string | null;
   numbers: Record<string, unknown>;
};

const peso = (n: number) =>
   `₱${Math.round(n)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
const posNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/**
 * "Shelves look nearly empty; says about ₱S a month". S is, in this order: the peso figure they said (sales, or the
 * side income amount), else the low end of their income band (a band starting at ₱14,000 or more), else the orders
 * total the seller dashboard or orders photo shows ("…; seller dashboard shows ₱S in orders this month"). The first
 * that is at or above ₱14,000 is used. Nothing when no matched goods photo looks nearly empty. Pure.
 */
export function stockNote(input: { photos: readonly StockPhotoFacts[]; saidPhp: number | null; band: { lo: number } | null }): BizNote[] {
   const empty = input.photos.some((p) => STOCK_PHOTO_IDS.includes(p.photo) && p.matches_ask && p.stock_level === 'nearly_empty');
   if (!empty) return [];
   const said = posNum(input.saidPhp);
   if (said != null && said >= STOCK_NOTE_MIN_PHP)
      return [{ line: `Shelves look nearly empty; says about ${peso(said)} a month`, far: true }];
   const lo = posNum(input.band?.lo);
   if (lo != null && lo >= STOCK_NOTE_MIN_PHP) return [{ line: `Shelves look nearly empty; says about ${peso(lo)} a month`, far: true }];
   const orders =
      input.photos
         .filter((p) => (p.photo === 'dashboard' || p.photo === 'orders') && p.matches_ask)
         .map((p) => posNum(p.numbers.orders_total))
         .find((n): n is number => n != null) ?? null;
   if (orders != null && orders >= STOCK_NOTE_MIN_PHP)
      return [{ line: `Shelves look nearly empty; seller dashboard shows ${peso(orders)} in orders this month`, far: true }];
   return [];
}
