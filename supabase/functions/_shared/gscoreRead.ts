// EVIDENCE (switch evidence_signup, phase 2): the GScore screenshot read at sign-up (check-loan-input kind
// prescreen_intake_read, card 'gscore'; the call itself is in intakeRead.ts). Pure: no imports, so the phone's tests
// can load it too (src/test/evidenceSignup.test.ts).
//
// The reader returns ONLY {is_gscore_screen, score, has_gcredit, gcredit_limit, gcredit_used}. The score is never
// shown to the borrower: the server writes it to public.borrower_evidence (key debts:gscore) for the team. No rule,
// limit or decision reads it.

export type GscoreRead = {
   is_gscore_screen: boolean;
   score: number | null;
   has_gcredit: boolean | null;
   gcredit_limit: number | null;
   gcredit_used: number | null;
};

/** The one file the GScore card takes (a screenshot, or a photo of the screen). Images only. */
export const GSCORE_MAX_FILES = 1;
export const GSCORE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** The prompt (deepseekJson wraps it with today's date). */
export const GSCORE_SYSTEM = `You look at ONE phone screenshot, or a photo of a phone screen, sent by a loan applicant in the Philippines. It should be the GScore page of the GCash app (GCash's own credit score, a number from 0 to 1000; the same page often shows GCredit, GCash's credit line, with its limit and how much is used).
Reply in json with exactly these keys:
{"is_gscore_screen": boolean, "score": integer or null, "has_gcredit": boolean or null, "gcredit_limit": number or null, "gcredit_used": number or null}
- is_gscore_screen: true only when this really is the GCash GScore screen (the GCash look, the word GScore, a score number). Anything else (another app, a bank, a chat, a drawing, a blank or blurred image): false.
- score: the GScore number shown, 0 to 1000. null when not shown or not readable.
- has_gcredit: true when the screen shows an active GCredit line (a limit or a balance), false when it says GCredit is not available / not activated, null when the screen does not say.
- gcredit_limit / gcredit_used: the GCredit credit limit and the amount used, in pesos, digits only. null when not shown.
Never guess a number you cannot read. Reply in json.`;

const int = (v: unknown, lo: number, hi: number): number | null => {
   const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/[₱,\s]/g, '')) : NaN;
   return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n) : null;
};
const bool = (v: unknown): boolean | null => (v === true ? true : v === false ? false : null);

/** The model's json, cleaned: unknown keys dropped, numbers checked. A screen without a readable score is not a read. Pure. */
export const normalizeGscore = (raw: unknown): GscoreRead => {
   const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
   const score = int(o.score, 0, 1000);
   const screen = o.is_gscore_screen === true && score != null;
   return {
      is_gscore_screen: screen,
      score: screen ? score : null,
      has_gcredit: screen ? bool(o.has_gcredit) : null,
      gcredit_limit: screen ? int(o.gcredit_limit, 0, 10_000_000) : null,
      gcredit_used: screen ? int(o.gcredit_used, 0, 10_000_000) : null
   };
};

/**
 * The read as the income questions keep it (pre_screenings.intake_reads.gscore, via public.intake_save_read): the
 * usual envelope (path, status, readable) with the GScore facts inside. Pure.
 */
export const gscoreIntakeRead = (path: string, g: GscoreRead | null, failed: 'failed' | null = null) => ({
   path,
   status: failed ?? (g?.is_gscore_screen ? ('read' as const) : ('unreadable' as const)),
   readable: Boolean(g?.is_gscore_screen),
   doc_type: 'gscore',
   monthly_php: null,
   period_days: null,
   currency: null,
   warnings: [] as string[],
   gscore: g
});

/** The evidence record row for a GScore that was read (written by the server, not the phone). Null when not read. Pure. */
export const gscoreEvidenceValue = (g: GscoreRead | null): Record<string, unknown> | null =>
   g?.is_gscore_screen
      ? { status: 'read', score: g.score, has_gcredit: g.has_gcredit, gcredit_limit: g.gcredit_limit, gcredit_used: g.gcredit_used }
      : null;

/**
 * Is evidence_signup on for this person? The same rule as app_private.evidence_switch_on (migration
 * 20261207100000): 'on' = everyone, 'test' = the listed users.id (spaces and letter case ignored), else off. Pure.
 */
export const evidenceSignupOn = (
   value: string | null | undefined,
   testIds: string | null | undefined,
   userId: string | null | undefined
): boolean => {
   if (!userId) return false;
   const v = String(value ?? '')
      .trim()
      .toLowerCase();
   if (v === 'on') return true;
   if (v !== 'test') return false;
   return String(testIds ?? '')
      .replace(/\s/g, '')
      .toLowerCase()
      .split(',')
      .includes(userId.toLowerCase());
};
