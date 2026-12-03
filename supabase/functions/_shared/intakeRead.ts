// Income questions: the AI read of ONE upload while they are still answering (check-loan-input kind
// prescreen_intake_read). The phone waits up to 20 seconds; the read is saved on the row either way
// (public.intake_save_read), so the server's result at grading has it even when the phone gave up.
// Uses the same reader as pre-screening and /documents (incomeDocs.readIncomeDoc: DeepSeek Flash, thinking
// off, prompt wrapped with today's date). Betting, senders and "regular" are worked out in code from the
// rows it read; a bill gets one extra note in the prompt (incomeDocs BILL_NOTE).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { computeMetrics, type Extracted, type IncomeProofRead, readIncomeDoc } from './incomeDocs.ts';
import { countedPay, docMonthlyPhp } from './incomeLadder.ts';
import type { IntakeRead } from './intakeCards.ts';
import { bankInOf, gapDocOf, longestGapOf, manilaToday, proofGaps } from './proofGaps.ts';
import { ageMonths, DEFAULT_LISTS, HISTORY_CHUNK_FILES, HISTORY_MAX_FILES, historyFacts, type Lists, mergeTransactions, toList } from './intakeHistory.ts'; // INTERVIEW hook
import { GAMBLING_SEED, LENDER_SEED } from './intakeInterviewSignals.ts'; // INTERVIEW hook

const BUCKET = 'pre-screenings';
// extra = the other account sent on the "help us understand" card (spec 3.8), read like proof.
const CARDS = new Set(['proof', 'bill', 'gcash', 'extra']);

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
 * The monthly peso figure for the income questions. A payslip is its counted pay (gross, less heavy deductions), doubled only when the dates
 * clearly show a half month (13–16 days); an unknown period is counted as it is (spec 2). Anything else:
 * the same rule as the income ceiling (docMonthlyPhp). Non-peso documents give no figure. Pure.
 */
export const intakeMonthlyPhp = (read: IncomeProofRead, regular: Array<{ amount: number }> | null, pay?: { monthly?: number | null } | null): number | null => {
   if ((read.currency ?? 'PHP').toUpperCase() !== 'PHP') return null;
   const period = days(read.period_start, read.period_end);
   const net = read.doc_type === 'payslip' ? countedPay(read.gross_pay, read.net_pay) : null;
   if (net != null) {
      return Math.round(period != null && period >= 13 && period <= 16 ? net * 2 : net);
   }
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
/**
 * What one just-read proof card is missing that the borrower can add right now, on the same card: the other
 * cut-off of a one-cut-off payslip. (Old proof and another name have their own screens; a bank source is asked
 * on Messenger.) Pure.
 */
export const cardGaps = (read: IntakeRead, name: string | null, today = manilaToday()): Array<{ code: string; en: string; fil: string }> => {
   const doc = gapDocOf(read);
   if (!doc || doc.kind !== 'payslip') return [];
   return proofGaps({ today, name, docs: [doc] })
      .filter((g) => g.code === 'payslip_other_half')
      .map((g) => ({ code: g.code, en: g.en, fil: g.fil }));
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
   const list = (Array.isArray(paths) ? paths : [paths]).filter((p): p is string => typeof p === 'string').slice(0, card === 'gcash' ? HISTORY_MAX_FILES : 3);
   if (!/^[0-9a-f]{32}$/.test(token) || typeof card !== 'string' || !CARDS.has(card) || !list.length)
      return { ok: false, error: 'bad_request' };
   if (list.some((p) => !p.startsWith(`${token}/intake-${card}-`) || p.includes('..'))) return { ok: false, error: 'bad_path' };
   const path = list[0];
   const { data } = await svc
      .from('pre_screenings')
      .select('id, intake_flow, name')
      .eq('token', token)
      .eq('user_id', userId)
      .eq('status', 'open')
      .maybeSingle();
   const row = data as { id: string; intake_flow: boolean; name: string | null } | null;
   if (!row?.intake_flow) return { ok: false, error: 'not_found' };
   let read: IntakeRead;
   if (!apiKey) read = failed(path, 'failed');
   else {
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
         const outs = (await Promise.all(chunks.map((c) => readIncomeDoc(apiKey, c, { bill: card === 'bill' }).catch(() => null)))).filter((o): o is NonNullable<typeof o> => Boolean(o));
         const out = outs.find((o) => o.read.readable) ?? outs[0] ?? null;
         const doc = out?.doc && outs.length > 1 ? { ...out.doc, transactions: mergeTransactions(outs.flatMap((o) => (o.doc ? [o.doc] : []))) } : (out?.doc ?? null);
         read = out ? toIntakeRead(card as 'proof' | 'bill' | 'gcash' | 'extra', path, out.read, doc, { lists: await loadLists(svc) }) : failed(path, 'failed');
      }
   }
   // A payslip for one cut-off: the hippo asks for the other one right away (proofGaps.ts), by its dates.
   if (card === 'proof') {
      const gaps = cardGaps(read, row.name);
      if (gaps.length) read = { ...read, gaps };
   }
   const { error } = await svc.rpc('intake_save_read', { p_id: row.id, p_card: card, p_read: read });
   if (error) console.warn('intake read: save failed', error.message);
   return { ok: true, read };
}

/** INTERVIEW hook: the team's maintained lists (telegram_bot_settings.gambling_merchants / lender_names), else the seeds. */
export async function loadLists(svc: SupabaseClient): Promise<Lists> {
   try {
      const { data } = await svc.from('telegram_bot_settings').select('key, value').in('key', ['gambling_merchants', 'lender_names']);
      const rows = (data as Array<{ key: string; value: string | null }> | null) ?? [];
      const parse = (key: string) => {
         try {
            return JSON.parse(rows.find((r) => r.key === key)?.value ?? 'null');
         } catch {
            return null;
         }
      };
      return { merchants: toList(parse('gambling_merchants'), GAMBLING_SEED), lenders: toList(parse('lender_names'), LENDER_SEED) };
   } catch {
      return DEFAULT_LISTS;
   }
}
