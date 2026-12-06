// Income questions: the AI read of ONE upload while they are still answering (check-loan-input kind
// prescreen_intake_read). The phone waits up to 20 seconds; the read is saved on the row either way
// (public.intake_save_read), so the server's result at grading has it even when the phone gave up.
// Uses the same reader as pre-screening and /documents (incomeDocs.readIncomeDoc: DeepSeek Flash, thinking
// off, prompt wrapped with today's date). Betting, senders and "regular" are worked out in code from the
// rows it read; a bill gets one extra note in the prompt (incomeDocs BILL_NOTE).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { DOCUMENT_SCANS_KEY, keepDocumentScan, loadHolderName, scansOnValue } from './documentScans.ts';
import { evidenceSignupOn, GSCORE_IMAGE_TYPES, GSCORE_MAX_FILES, GSCORE_SYSTEM, gscoreEvidenceValue, gscoreIntakeRead, normalizeGscore } from './gscoreRead.ts';
import { INCOME_DEFINITIONS_KEY, incomeDefinitionsFromRows } from './incomeDefinitions.ts';
import { type ChatPart, computeMetrics, deepseekJson, type Extracted, type IncomeProofRead, PAYSLIP_LIST_NOTE, readIncomeDoc, slipsOf } from './incomeDocs.ts';
import { countedPay, docMonthlyPhp } from './incomeLadder.ts';
import type { IntakeRead } from './intakeCards.ts';
import { payMonth } from './payslipMonth.ts';
import { paydayPayAll } from './paydayPay.ts';
import { bankInOf, cutoffLabel, day, longestGapOf, manilaToday, otherCutoff } from './proofGaps.ts';
import { ageMonths, DEFAULT_LISTS, HISTORY_CHUNK_FILES, HISTORY_MAX_FILES, historyFacts, type Lists, mergeTransactions, toList } from './intakeHistory.ts'; // INTERVIEW hook
import { GAMBLING_SEED, LENDER_SEED } from './intakeInterviewSignals.ts'; // INTERVIEW hook

const BUCKET = 'pre-screenings';
// extra = the other account sent on the "help us understand" card (spec 3.8), read like proof.
// gscore = EVIDENCE (switch evidence_signup): the GScore screenshot, read by its own small reader (readGscoreUpload).
const CARDS = new Set(['proof', 'bill', 'gcash', 'extra', 'gscore']);

// Betting and gaming payees seen in GCash / Maya histories in the Philippines. Rows going OUT only.
const BETTING =
   /\b(e-?sabong|sabong|bingo ?plus|bingoplus|arena ?plus|arenaplus|okbet|ok bet|bet88|betso88|bet ?ph|playtime|game ?zone|gamezone|perya|pcso|lotto|e-?lotto|jili|casino|okada|solaire|lucky ?cola|luckycola|sportsbook|1xbet|bet365|phwin|peso88|milyon88|fb777|jackpot|tongits ?go|pusoy|color game)\b/i;

/** Money that went to betting or gaming in the rows read, per month. Pure. */
export const bettingOf = (doc: Pick<Extracted, 'transactions'>, months: number): { total_php: number; count: number } | null => {
   const rows = doc.transactions.filter((t) => t.amount < 0 && BETTING.test(`${t.description} ${t.source_text}`));
   if (!rows.length) return null;
   const total = rows.reduce((s, t) => s - t.amount, 0);
   return { total_php: Math.round(total / Math.max(1, months)), count: rows.length };
};

const senderLabel = (description: string) =>
   description
      .replace(/^(received|receive money|transfer|fund transfer|instapay|pesonet|cash in|remittance)\s*(from|-|:)?\s*/i, '')
      .replace(/\b(ref(erence)?\.?\s*(no\.?)?\s*[\w-]+)$/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40) || 'unknown';

/** Who sends money in, and in how many different months. "regular" = one sender in 2+ months. Pure. */
export const sendersOf = (doc: Pick<Extracted, 'transactions'>) => {
   const by = new Map<string, Set<string>>();
   for (const t of doc.transactions) {
      if (t.amount <= 0 || t.amount < 100) continue;
      const month = /^\d{4}-\d{2}/.test(t.date) ? t.date.slice(0, 7) : null;
      if (!month) continue;
      const label = senderLabel(t.description).toLowerCase();
      const set = by.get(label) ?? new Set<string>();
      set.add(month);
      by.set(label, set);
   }
   const senders = [...by.entries()]
      .map(([label, m]) => ({ label, months: m.size }))
      .sort((a, b) => b.months - a.months)
      .slice(0, 5);
   const covered = new Set(doc.transactions.map((t) => t.date.slice(0, 7))).size;
   return { senders, regular: senders.length ? senders[0].months >= Math.min(2, Math.max(covered, 1)) && covered >= 2 : null };
};

const days = (start: string | null, end: string | null) => {
   if (!start || !end) return null;
   const span = (Date.parse(end) - Date.parse(start)) / 86_400_000;
   return Number.isFinite(span) && span >= 0 ? Math.round(span) + 1 : null;
};
const fieldNum = (doc: Extracted, key: string) => {
   const f = doc.fields.find((x) => x.key === key);
   const n = f ? Number(String(f.value).replace(/[₱,\s]/g, '')) : NaN;
   return Number.isFinite(n) ? n : null;
};
const fieldDate = (doc: Extracted, key: string) => {
   const v = doc.fields.find((x) => x.key === key)?.value ?? '';
   return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
};

/**
 * The monthly peso figure for the income questions. A payslip is its counted pay (gross, less heavy deductions),
 * as it shows: one half-month payslip is half a month, never doubled (George 2026-12-03: "the issue is it's only
 * half"); the card asks for the other half and adds both up (payslipCard). Anything else: the same rule as the
 * income ceiling (docMonthlyPhp). Non-peso documents give no figure. Pure.
 */
export const intakeMonthlyPhp = (read: IncomeProofRead, regular: Array<{ amount: number }> | null, pay?: { monthly?: number | null } | null): number | null => {
   if ((read.currency ?? 'PHP').toUpperCase() !== 'PHP') return null;
   const counted = read.doc_type === 'payslip' ? countedPay(read.gross_pay, read.net_pay) : null;
   if (counted != null) return Math.round(counted);
   return docMonthlyPhp({
      currency: read.currency,
      doc_type: read.doc_type,
      net_pay: read.net_pay,
      gross_pay: read.gross_pay,
      months_covered: read.months_covered,
      regular_deposits: regular,
      pay,
      monthly_in: read.monthly_in
   });
};

/** One read, in the shape the cards use. Pure. */
export const toIntakeRead = (
   card: 'proof' | 'bill' | 'gcash' | 'extra',
   path: string,
   read: IncomeProofRead,
   doc: Extracted | null,
   // INTERVIEW hook: the team's lists and today's date, for the history facts worked out in code.
   ctx: { lists?: Lists; today?: string } = {}
): IntakeRead => {
   const today = ctx.today ?? new Date().toISOString().slice(0, 10);
   const base: IntakeRead = {
      path,
      status: read.readable ? 'read' : 'unreadable',
      readable: read.readable,
      doc_type: read.doc_type,
      monthly_php: null,
      period_days: days(read.period_start, read.period_end),
      currency: read.currency,
      warnings: read.warnings.slice(0, 6),
      // INTERVIEW hook: whose name is on it, and how old it is.
      holder_name: read.holder_name ? read.holder_name.slice(0, 80) : null,
      age_months: ageMonths(read.period_end, today),
      // WHAT'S MISSING (proofGaps.ts): the document's own dates (a payslip's cut-off).
      period_start: read.period_start,
      period_end: read.period_end
   };
   if (!read.readable || !doc) return base;
   if (card === 'bill') {
      return {
         ...base,
         amount_due: fieldNum(doc, 'amount_due'),
         due_date: fieldDate(doc, 'due_date'),
         months_late: fieldNum(doc, 'months_late')
      };
   }
   const metrics = computeMetrics(doc);
   const history = read.doc_type !== 'payslip';
   const { senders, regular } = sendersOf(doc);
   const monthly = intakeMonthlyPhp(read, metrics.regular_deposits, metrics.pay);
   return {
      ...base,
      monthly_php: monthly,
      // INTERVIEW hook: largest transfers in, dates covered, betting and lender repayments, all worked out in code.
      ...(history && doc.transactions.length ? { history: historyFacts(doc, ctx.lists ?? DEFAULT_LISTS, card === 'gcash' ? null : monthly, today) } : {}),
      // WHAT'S MISSING (proofGaps.ts): which bank accounts the money came from, and the longest silent stretch.
      ...(history && doc.transactions.length
         ? {
              bank_in: bankInOf(doc.transactions.map((x) => ({ amount: x.amount, description: `${x.description ?? ''} ${x.source_text ?? ''}` }))).slice(0, 3),
              history_hole: longestGapOf(doc.transactions.map((x) => String(x.date ?? '').slice(0, 10)))
           }
         : {}),
      ...(history
         ? { monthly_in: read.monthly_in, betting: bettingOf(doc, Math.max(1, Math.round(metrics.months_covered || 1))), senders, regular }
         : {}),
      // PAYDAY PAY (2026-12-04, paydayPay.ts): the deposits on the 15th/30th or the month's end, for whichever payday
      // they answered; pay_source says whether monthly_php is a pay line found in the rows or just the money in.
      ...(history && doc.transactions.length
         ? {
              payday_php: paydayPayAll(
                 doc.transactions.map((x) => ({ date: String(x.date ?? ''), amount: Number(x.amount) })),
                 read.period_start,
                 read.period_end
              ),
              pay_source: metrics.pay && (metrics.pay.monthly ?? 0) > 0 ? ('pay_line' as const) : ('money_in' as const)
           }
         : {})
   };
};

const failed = (path: string, status: IntakeRead['status']): IntakeRead => ({
   path,
   status,
   readable: false,
   doc_type: null,
   monthly_php: null,
   period_days: null,
   currency: null,
   warnings: []
});

/**
 * Read the file(s) just uploaded on one intake card (the pages of one payslip, 2–3 history screenshots) for
 * the caller's own open pre-screening (token + user) and save the read, tied to the first file. Never
 * throws: anything wrong comes back as a read with status 'failed' / 'unreadable'.
 */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Payslip dates as the card shows them: "Nov 1–15", or "Nov 15" when only the pay date is printed. Pure. */
const slipLabel = (s: { period_start: string | null; period_end: string | null }) =>
   s.period_start && s.period_end && ISO_DAY.test(s.period_start) && ISO_DAY.test(s.period_end)
      ? cutoffLabel(s.period_start, s.period_end)
      : s.period_end && ISO_DAY.test(s.period_end)
        ? day(s.period_end)
        : null;
/**
 * A payslip on the proof card (George 2026-12-03: "the card says we got one half, where's the other half"). The AI
 * lists every payslip on the pages with its own dates (PAYSLIP_LIST_NOTE); from that list:
 * - pay_halves.got: the payslips received, by their dates, oldest first.
 * - pay_halves.full: together they cover a month (payslipMonth.ts) → the month's pay counts: gross and net added
 *   up over the payslips, then countedPay on the totals (deductions over 20% of gross come off once, for the month).
 * - pay_halves.need: otherwise the other cut-off of the newest payslip, by its dates (proofGaps.otherCutoff); '' when
 *   it's one cut-off but the dates aren't printed (asked without dates). Absent = nothing to ask (a monthly payslip,
 *   or older than 45 days: the "latest month" ask is elsewhere).
 * One half alone counts as it shows (intakeMonthlyPhp), never doubled. Pure.
 */
export const payslipCard = (read: IntakeRead, doc: Pick<Extracted, 'doc_type' | 'period_start' | 'period_end' | 'payslip' | 'slips'> | null, today = manilaToday()): IntakeRead => {
   if (!doc || !read.readable || read.doc_type !== 'payslip') return read;
   const slips = slipsOf(doc).filter((x) => (x.gross_pay ?? 0) > 0 || (x.net_pay ?? 0) > 0);
   if (!slips.length) return read;
   const byEnd = [...slips].sort((x, y) => String(x.period_end ?? '').localeCompare(String(y.period_end ?? '')));
   const got = [...new Set(byEnd.map(slipLabel).filter((l): l is string => !!l))];
   const month = payMonth(slips);
   if (month.status === 'full') {
      const counted = countedPay(month.gross, month.net);
      const starts = byEnd.map((x) => x.period_start).filter((d): d is string => !!d && ISO_DAY.test(d)).sort();
      const start = starts[0] ?? null;
      const end = byEnd[byEnd.length - 1].period_end;
      return {
         ...read,
         monthly_php: counted != null ? Math.round(counted / (month.months || 1)) : read.monthly_php,
         period_start: start,
         period_end: end,
         period_days: days(start, end),
         pay_halves: { got, full: true }
      };
   }
   const newest = byEnd[byEnd.length - 1];
   const s = newest.period_start;
   const e = newest.period_end;
   const dated = !!s && !!e && ISO_DAY.test(s) && ISO_DAY.test(e);
   const len = dated ? (days(s, e) ?? 99) : null;
   const old = !!e && ISO_DAY.test(e) && Date.parse(today) - Date.parse(e) > 45 * 86_400_000;
   const oneCut = dated ? (len as number) <= 17 : newest.frequency === 'semi_monthly' || newest.frequency === 'biweekly';
   if (old || !oneCut) return { ...read, pay_halves: { got, full: false } };
   const other = dated ? otherCutoff(s as string, e as string, today) : null;
   return { ...read, pay_halves: { got, full: false, need: other ? cutoffLabel(other.from, other.to) : '' } };
};

export async function readIntakeUpload(
   svc: SupabaseClient,
   userId: string,
   token: string,
   card: unknown,
   paths: unknown,
   apiKey: string | undefined
): Promise<{ ok: boolean; error?: string; read?: IntakeRead }> {
   // INTERVIEW hook: a history may be up to 6 files (scrolling screenshots), read 3 at a time.
   const list = (Array.isArray(paths) ? paths : [paths])
      .filter((p): p is string => typeof p === 'string')
      .slice(0, card === 'gcash' ? HISTORY_MAX_FILES : card === 'gscore' ? GSCORE_MAX_FILES : 3);
   if (!/^[0-9a-f]{32}$/.test(token) || typeof card !== 'string' || !CARDS.has(card) || !list.length)
      return { ok: false, error: 'bad_request' };
   if (list.some((p) => !p.startsWith(`${token}/intake-${card}-`) || p.includes('..'))) return { ok: false, error: 'bad_path' };
   const path = list[0];
   const { data } = await svc
      .from('pre_screenings')
      .select('id, intake_flow')
      .eq('token', token)
      .eq('user_id', userId)
      .eq('status', 'open')
      .maybeSingle();
   const row = data as { id: string; intake_flow: boolean } | null;
   if (!row?.intake_flow) return { ok: false, error: 'not_found' };
   if (card === 'gscore') return readGscoreUpload(svc, userId, row.id, path, apiKey);
   let read: IntakeRead;
   if (!apiKey) read = failed(path, 'failed');
   else {
      // The team's lists and the document_scans setting, in one query, started next to the downloads.
      const settings = loadIntakeSettings(svc);
      // Setting on only: the borrower's real name for the copy (own cash-ins), waited for by the background save alone.
      const holder = settings.then((s) => (s.scans ? loadHolderName(svc, userId, row.id) : null));
      const files = await Promise.all(
         list.map(async (p) => {
            const file = await svc.storage.from(BUCKET).download(p);
            if (file.error || !file.data) return null;
            const mime = file.data.type || (p.endsWith('.pdf') ? 'application/pdf' : p.endsWith('.png') ? 'image/png' : 'image/jpeg');
            return { name: p.split('/').pop() ?? 'file', mime, bytes: new Uint8Array(await file.data.arrayBuffer()) };
         })
      );
      if (files.some((f) => !f)) read = failed(path, 'failed');
      else {
         // INTERVIEW hook: chunks of 3 files (hard cap 6), the rows merged; the team's betting / lender lists from settings.
         const all = files as Array<{ name: string; mime: string; bytes: Uint8Array<ArrayBuffer> }>;
         const chunks: Array<typeof all> = [];
         for (let i = 0; i < all.length; i += HISTORY_CHUNK_FILES) chunks.push(all.slice(i, i + HISTORY_CHUNK_FILES));
         const { lists, scans, definitions } = await settings;
         const outs = (
            await Promise.all(
               chunks.map(async (c, n) => {
                  const o = await readIncomeDoc(apiKey, c, { bill: card === 'bill', ...(card === 'proof' ? { note: PAYSLIP_LIST_NOTE } : {}), ...(scans ? { scan: true } : {}), ...(definitions ? { definitions: true } : {}) }).catch(() => null);
                  // document_scans on: keep the reader's full output for this read (background, never fails the read).
                  if (scans && o?.doc) {
                     const from = n * HISTORY_CHUNK_FILES;
                     keepDocumentScan(svc, { userId, preScreeningId: row.id, origin: 'intake_card', slot: card, paths: list.slice(from, from + c.length), doc: o.doc, holderName: holder, bytes: c.map((f) => f.bytes) });
                  }
                  return o;
               })
            )
         ).filter((o): o is NonNullable<typeof o> => Boolean(o));
         const out = outs.find((o) => o.read.readable) ?? outs[0] ?? null;
         const doc = out?.doc && outs.length > 1 ? { ...out.doc, transactions: mergeTransactions(outs.flatMap((o) => (o.doc ? [o.doc] : []))) } : (out?.doc ?? null);
         read = out ? toIntakeRead(card as 'proof' | 'bill' | 'gcash' | 'extra', path, out.read, doc, { lists }) : failed(path, 'failed');
         // A payslip: which cut-offs came, which one is still needed, and the month's pay once both are in.
         if (card === 'proof' && out) read = payslipCard(read, doc);
      }
   }
   const { error } = await svc.rpc('intake_save_read', { p_id: row.id, p_card: card, p_read: read });
   if (error) console.warn('intake read: save failed', error.message);
   return { ok: true, read };
}

/**
 * EVIDENCE (switch evidence_signup): the GScore screenshot on the GCash branch of the sign-up questions. Only for a
 * person the switch is on for, and never on the Indonesia track. Its own small prompt (gscoreRead.ts), not the
 * income reader, and no document scan. The read is kept with the other card reads (intake_save_read 'gscore'); a
 * real GScore screen is written to the evidence record HERE (never by the phone, so the number can't be typed in).
 * Never shown to the borrower. Never throws.
 */
async function readGscoreUpload(
   svc: SupabaseClient,
   userId: string,
   preScreeningId: string,
   path: string,
   apiKey: string | undefined
): Promise<{ ok: boolean; error?: string; read?: IntakeRead }> {
   try {
      const [{ data: sw }, { data: me }] = await Promise.all([
         svc.from('telegram_bot_settings').select('key, value').in('key', ['evidence_signup', 'evidence_signup_test_user_ids']),
         svc.from('users').select('market').eq('id', userId).maybeSingle()
      ]);
      const rows = (sw as Array<{ key: string; value: string | null }> | null) ?? [];
      const value = (k: string) => rows.find((r) => r.key === k)?.value ?? null;
      if (!evidenceSignupOn(value('evidence_signup'), value('evidence_signup_test_user_ids'), userId)) return { ok: false, error: 'off' };
      if ((me as { market?: string | null } | null)?.market === 'ID') return { ok: false, error: 'off' };
   } catch {
      return { ok: false, error: 'off' };
   }
   let read = gscoreIntakeRead(path, null, 'failed');
   if (apiKey) {
      const file = await svc.storage.from(BUCKET).download(path);
      const mime = file.data?.type || (path.endsWith('.png') ? 'image/png' : path.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
      if (!file.error && file.data && GSCORE_IMAGE_TYPES.has(mime)) {
         const bytes = new Uint8Array(await file.data.arrayBuffer());
         let binary = '';
         for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
         const content: ChatPart[] = [
            { type: 'image_url', image_url: { url: `data:${mime};base64,${btoa(binary)}`, detail: 'high' } },
            { type: 'text', text: 'Is this the GCash GScore screen? Reply in json.' }
         ];
         const raw = await deepseekJson<unknown>(apiKey, GSCORE_SYSTEM, content, 400, { feature: 'gscore_read', timeoutMs: 18_000 }).catch((err) => {
            console.warn('gscore read failed', err instanceof Error ? err.message : err);
            return null;
         });
         if (raw) read = gscoreIntakeRead(path, normalizeGscore(raw));
      } else if (!file.error && file.data) read = gscoreIntakeRead(path, normalizeGscore(null));
   }
   const { error } = await svc.rpc('intake_save_read', { p_id: preScreeningId, p_card: 'gscore', p_read: read });
   if (error) console.warn('gscore read: save failed', error.message);
   const evidence = gscoreEvidenceValue(read.gscore);
   if (evidence) {
      const { error: evError } = await svc.from('borrower_evidence').upsert(
         { user_id: userId, pre_screening_id: preScreeningId, claim: 'debts', key: 'debts:gscore', value: evidence, source: 'signup', updated_at: new Date().toISOString() },
         { onConflict: 'user_id,key' }
      );
      if (evError) console.warn('gscore read: evidence save failed', evError.message);
   }
   return { ok: true, read: read as IntakeRead };
}

/** INTERVIEW hook: the team's maintained lists (telegram_bot_settings.gambling_merchants / lender_names), else the seeds. */
export async function loadLists(svc: SupabaseClient): Promise<Lists> {
   return (await loadIntakeSettings(svc)).lists;
}

/**
 * The lists above plus the document_scans and income_definitions settings (documentScans.ts, incomeDefinitions.ts),
 * in one query. Never throws: anything unreadable = the seeds, scans off and definitions off.
 */
export async function loadIntakeSettings(svc: SupabaseClient): Promise<{ lists: Lists; scans: boolean; definitions: boolean }> {
   try {
      const { data } = await svc.from('telegram_bot_settings').select('key, value').in('key', ['gambling_merchants', 'lender_names', DOCUMENT_SCANS_KEY, INCOME_DEFINITIONS_KEY]);
      const rows = (data as Array<{ key: string; value: string | null }> | null) ?? [];
      const parse = (key: string) => {
         try {
            return JSON.parse(rows.find((r) => r.key === key)?.value ?? 'null');
         } catch {
            return null;
         }
      };
      return {
         lists: { merchants: toList(parse('gambling_merchants'), GAMBLING_SEED), lenders: toList(parse('lender_names'), LENDER_SEED) },
         scans: scansOnValue(rows.find((r) => r.key === DOCUMENT_SCANS_KEY)?.value),
         definitions: incomeDefinitionsFromRows(rows)
      };
   } catch {
      return { lists: DEFAULT_LISTS, scans: false, definitions: false };
   }
}
