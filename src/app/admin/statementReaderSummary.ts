// Admin → Test lab → "Statement photo reader": the readers to pick from and the plain-words summary of one run.
// The run itself happens in admin-messenger (supabase/functions/_shared/statementPhotoRead.ts); nothing is saved.

export const STATEMENT_READERS = [
   { id: 'current', label: 'Live reader (DeepSeek)' },
   { id: 'deepseek_single', label: 'DeepSeek, one photo at a time' },
   { id: 'gemini_whole', label: 'Gemini, whole photo' },
   { id: 'gemini_live', label: 'Gemini, as the forms would use it' },
   { id: 'gemini_ultra', label: 'Gemini, whole photo, sharpest setting' },
   { id: 'gemini_bands', label: 'Gemini, cut in strips' },
   { id: 'gemini_bands_2x', label: 'Gemini, cut in strips and enlarged' },
   { id: 'gemini_lite_31', label: 'Gemini 3.1 Flash-Lite (cheaper), whole photo' },
   { id: 'gemini_lite_35', label: 'Gemini 3.5 Flash-Lite (cheaper), whole photo' },
   { id: 'deepseek_ocr', label: 'DeepSeek text reader' },
   { id: 'deepseek_ocr_layout', label: 'DeepSeek text reader, keeping tables' }
] as const;
export type StatementReaderId = (typeof STATEMENT_READERS)[number]['id'];
/** The readers that cut each photo into strips, and so can cut it on Vercel or in Supabase. */
export const STRIP_READERS: readonly StatementReaderId[] = ['gemini_bands', 'gemini_bands_2x'];
export const CUT_ON_CHOICES = [
   { id: 'vercel', label: 'Vercel (default)' },
   { id: 'supabase', label: 'Supabase' }
] as const;
export type CutOn = (typeof CUT_ON_CHOICES)[number]['id'];

export const READER_MAX_FILES = 6;
export const READER_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const READER_FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

type Total = { printed: number | null; rows: number | null; ok: boolean | null };
export type StatementReaderResult = {
   arm?: string;
   label?: string;
   error?: string;
   rows?: unknown[];
   /** Text readers only: each photo's words as read (null: not read). */
   text?: Array<string | null> | null;
   printed?: { total_debit: number | null; total_credit: number | null; ending_balance: number | null } | null;
   balance_signs?: { flipped: number; rows?: unknown[] };
   reconcile?: {
      rows: number;
      money_in: number;
      money_out: number;
      first_date: string | null;
      last_date: string | null;
      lowest_balance: number | null;
      adds_up: 'yes' | 'no' | 'no_totals';
      below_zero: boolean;
      totals: { debit: Total; credit: Total; ending: Total };
   };
   stats?: {
      wall_seconds: number;
      image_ms: number;
      cut_on?: string | null;
      vercel_ms?: number;
      vercel_round_trip_ms?: number;
      ai_calls: number;
      tries?: number;
      finish_reasons?: Array<string | null>;
      cut_off?: boolean;
      cost_usd: number;
      model: string;
      error: string | null;
   };
};

/** Why these files can't be sent, or null when they can. */
export const readerFilesProblem = (files: Array<{ name: string; type: string; size: number }>): string | null => {
   if (!files.length) return 'Pick 1 to 6 photos.';
   if (files.length > READER_MAX_FILES) return 'At most 6 photos.';
   const wrong = files.find((f) => !READER_FILE_TYPES.includes(f.type));
   if (wrong) return `${wrong.name}: JPEG, PNG or WebP only.`;
   const big = files.find((f) => f.size > READER_MAX_FILE_BYTES);
   if (big) return `${big.name} is over 5 MB.`;
   return null;
};

export const peso = (n: number | null | undefined) =>
   n == null ? '—' : `₱${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const dollars = (n: number | null | undefined) => `$${(n ?? 0).toFixed(4)}`;

const ADDS_UP = { yes: 'yes', no: 'no', no_totals: 'no totals seen' } as const;

/** The result as label/value lines, in the card's order. */
export const summaryLines = (r: StatementReaderResult): Array<[string, string]> => {
   // A text reader gives words, not rows: no dates, sums or balance checks to show.
   const c = r.text ? undefined : r.reconcile;
   const p = r.printed;
   const lines: Array<[string, string]> = r.text
      ? [
           ['Reader', r.label ?? r.arm ?? '—'],
           ['Letters read', String(r.text.reduce((s, t) => s + (t?.length ?? 0), 0))],
           ['Seconds', r.stats ? String(r.stats.wall_seconds) : '—']
        ]
      : [
           ['Reader', r.label ?? r.arm ?? '—'],
           ['Rows read', String(c?.rows ?? r.rows?.length ?? 0)],
           ['First and last date', c?.first_date ? `${c.first_date} → ${c.last_date}` : '—'],
           ['Money in', peso(c?.money_in)],
           ['Money out', peso(c?.money_out)],
           ['Lowest balance', peso(c?.lowest_balance)],
           [
              'Printed totals as read',
              p ? `Debit ${peso(p.total_debit)} · Credit ${peso(p.total_credit)} · Ending ${peso(p.ending_balance)}` : 'none seen'
           ],
           ['Adds up to the printed totals', c ? ADDS_UP[c.adds_up] : '—'],
           ['Balance below zero', c ? (c.below_zero ? 'yes' : 'no') : '—'],
           ['Rows the balance check would flip', String(r.balance_signs?.flipped ?? 0)],
           ['Seconds', r.stats ? String(r.stats.wall_seconds) : '—']
        ];
   if (r.stats?.cut_on) {
      lines.push(['Picture cut on', r.stats.cut_on]);
      lines.push([
         'Picture time',
         `Vercel ${r.stats.vercel_ms ?? 0} ms (round trip ${r.stats.vercel_round_trip_ms ?? 0} ms) · Supabase ${r.stats.image_ms} ms`
      ]);
   }
   const s = r.stats;
   if (s?.finish_reasons?.length) {
      lines.push(['Tries', `${s.tries ?? s.ai_calls} for ${s.ai_calls} call${s.ai_calls === 1 ? '' : 's'}`]);
      lines.push(['How each answer ended', s.finish_reasons.map((f) => f ?? 'no answer').join(' · ')]);
   }
   if (s?.cut_off) lines.push(['Cut off', "yes: an answer hit the length limit, so that photo's rows are missing (not a reading score)"]);
   lines.push(['Cost', dollars(r.stats?.cost_usd)]);
   const error = r.stats?.error ?? r.error;
   if (error) lines.push(['Error', error]);
   return lines;
};

/** What the reader read, as plain text: the words of each photo (text readers), else one line per row. */
export const whatItRead = (r: StatementReaderResult): string => {
   if (r.text) return r.text.map((t, i) => `=== photo ${i + 1} ===\n${t ?? '(not read)'}`).join('\n');
   return (r.rows ?? []).map((row) => JSON.stringify(row)).join('\n');
};

/** The summary as plain text, for Copy summary. */
export const summaryText = (r: StatementReaderResult) =>
   summaryLines(r)
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n');
