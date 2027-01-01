// What a race costs and gives, in plain words, from the numbers the server sends. The plain words say that nobody loses the entry,
// so they are used only while the pay table really gives it back to third and fourth; else the page shows the table itself.
import type { TansanT } from '@/views/tansan/strings';

export function costLine(t: TansanT, pay: readonly number[], entry: number, where: 'page' | 'card'): string | null {
   if (pay.length < 4) return null;
   const [a, b, c, d] = pay;
   if (entry > 0 && c === entry && d === entry && a > entry && b > entry)
      return where === 'page' ? t('costPage', { x: a - entry, y: b - entry, e: entry }) : t('costCard', { e: entry, a, b });
   return t('payTable', { a, b, c, d });
}
