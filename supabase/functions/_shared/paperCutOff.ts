// The switch for refusing a money history whose amount columns are cut off (incomeDocs.ts moneyCutOff).
//
//   switch   telegram_bot_settings.paper_cut_off = 'on'. Anything else, or no row = off.
//   off      a paper is handled as before; the read may carry the mark money_cut_off, and nothing looks at it.
//   on       a marked paper is refused with resend_reason 'cut_off' and its own card.
//
// Why a switch (2026-12-22): it has never run on a real paper, and one wrong mark refuses a whole send. Try papers first
// with kyc-cross-check {"income_doc_read_dry": …} (incomeDocDry.ts).
export const PAPER_CUT_OFF_KEY = 'paper_cut_off';
export const paperCutOffOn = (rows: unknown): boolean =>
   String((Array.isArray(rows) ? (rows as Array<{ key?: unknown; value?: unknown }>) : []).find((r) => r?.key === PAPER_CUT_OFF_KEY)?.value ?? '')
      .trim()
      .toLowerCase() === 'on';
