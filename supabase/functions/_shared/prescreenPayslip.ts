// The payslips someone sent in pre-screening, added up to one month of pay (George 2026-12-03: half-month
// payslips there were doubled, and nobody asked for the other half).
//
// - Read: every payslip in the proof of income is listed (same AI read and prompt as /documents), added up by
//   payslipMonth.ts and saved in pre_screenings.payslip_month. Its own run (kyc-cross-check
//   {"prescreen_payslip": id}), so it never slows or changes the grade, the score or the card.
// - Counted: the database decides (app_private.payslip_month_php). A whole month counts in full; one half counts
//   as what it shows, never doubled, until the other half comes.
// - Asked: someone still being decided gets proofGaps' "other cut-off" question with the usual follow-ups. Someone
//   already ✅ is asked once on Messenger by the sweep (askOtherHalves).
// - The other half: a photo in the follow-up round is added here; a new proof (Messenger or /documents) is added up
//   with these payslips in incomeDocs.ts.
// Switch: telegram_bot_settings.prescreen_payslip_month ('on' = all of this; anything else = off).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { otherHalfQuestion, PAYSLIP_LIST_NOTE, readIncomeDoc, slipsOf } from './incomeDocs.ts';
import { photoReaderFor } from './photoReader.ts';
import { refuseUnreadFor } from './unreadPhotos.ts';
import { loadIncomeDefinitions } from './incomeDefinitions.ts';
import { asOpened } from './lockedPdfs.ts';
import { langOf } from './messengerIncomeDocReply.ts';
import { normalPay } from './oneTimePay.ts';
import { halfAskOf, payMonth, type PayMonth, type Slip, slipsOnce } from './payslipMonth.ts';
import { gapDocOf, manilaToday, proofGaps, sameName } from './proofGaps.ts';
import { sendLinkFor } from './sendLink.ts';
import { sendMessengerMessage } from './sendpulse.ts';

export const PRESCREEN_PAYSLIP_SWITCH = 'prescreen_payslip_month';

/** What is saved in pre_screenings.payslip_month. */
export type PrescreenPayslips = Omit<PayMonth, 'status'> & {
   v: 1;
   status: PayMonth['status'];
   slips: Slip[];
   /** The list fits what the grader read (its net pay is one of these payslips, or their sum). Else it never counts. */
   agreed: boolean;
   /** Read again for a borrower who already had a doubled half: kept as it was until the other half comes. */
   grandfathered?: boolean;
   /** When they were asked for the other half. */
   asked_at?: string | null;
   at: string;
};

type Row = {
   id: string;
   name: string | null;
   user_id: string | null;
   income_files: Array<{ path: string; name?: string; mime?: string; kind?: string }> | null;
   grade: { income?: { read?: Record<string, unknown> | null } | null } | null;
   payslip_month: PrescreenPayslips | null;
   files_removed_at: string | null;
};
const COLUMNS = 'id, name, user_id, income_files, grade, payslip_month, files_removed_at';

export const payslipSwitchOn = async (svc: SupabaseClient) =>
   String(((await svc.from('telegram_bot_settings').select('value').eq('key', PRESCREEN_PAYSLIP_SWITCH).maybeSingle()).data as { value?: string | null } | null)?.value ?? '')
      .trim()
      .toLowerCase() === 'on';

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, b * 0.02);

/**
 * Does the list fit the one figure the grader read: one of the payslips, all of them, or the month? The grader may give the
 * pay as printed or without the 13th month (oneTimePay.ts), so the month counts both ways. Pure.
 */
export const fitsGrade = (slips: Slip[], month: PayMonth, graded: { net_pay?: unknown; gross_pay?: unknown }) => {
   const asPrinted = payMonth(slips.map(({ one_time_pay: _lines, ...s }) => s));
   const normal = slips.map(normalPay);
   const check = (want: unknown, of: (s: Slip) => number | null, totals: Array<number | null>) => {
      const n = Number(want);
      if (want == null || !Number.isFinite(n) || n <= 0) return null;
      const each = slips.map(of).filter((x): x is number => x != null);
      return [...each, each.reduce((x, y) => x + y, 0), ...totals.filter((x): x is number => x != null)].some((x) => close(x, n));
   };
   return (
      check(graded.net_pay, (s) => s.net_pay, [month.net, asPrinted.net, ...normal.map((p) => p.net)]) ??
      check(graded.gross_pay, (s) => s.gross_pay, [month.gross, asPrinted.gross, ...normal.map((p) => p.gross)]) ??
      false
   );
};

/** The saved list plus a new read's payslips → what to save. Pure. */
export const addPayslips = (
   before: PrescreenPayslips | null,
   slips: Slip[],
   graded: { net_pay?: unknown; gross_pay?: unknown },
   at: string
): PrescreenPayslips => {
   const unique = slipsOnce([...(before?.slips ?? []), ...slips], (s) => `${s.period_start ?? ''}|${s.period_end ?? ''}|${s.net_pay ?? ''}|${s.gross_pay ?? ''}`);
   const month = payMonth(unique);
   return {
      v: 1,
      ...month,
      slips: unique,
      agreed: before?.agreed === true || fitsGrade(unique, month, graded),
      ...(before?.grandfathered && month.status !== 'full' ? { grandfathered: true } : {}),
      ...(before?.asked_at ? { asked_at: before.asked_at } : {}),
      at
   };
};

/**
 * Read the payslips of one pre-screening and save the month. `photos`: follow-up photos (income-docs bucket),
 * added to the payslips already saved, only when they carry the same name and no sign of editing.
 * `keep`: a borrower's old doubled half stays as it is until the other half comes (one-time re-read of older rows).
 * dry = read and show, save nothing. Never throws; never messages anyone.
 */
export async function readPrescreenPayslips(
   svc: SupabaseClient,
   id: string,
   apiKey: string | undefined,
   opts: { dry?: boolean; photos?: string[]; keep?: boolean } = {}
): Promise<{ id: string; skipped?: string; error?: string; saved?: boolean; month?: PrescreenPayslips }> {
   try {
      if (!apiKey) return { id, error: 'no AI key' };
      // The income_definitions setting (incomeDefinitions.ts), read next to the row.
      const definitions = loadIncomeDefinitions(svc);
      const row = (await svc.from('pre_screenings').select(COLUMNS).eq('id', id).maybeSingle()).data as Row | null;
      if (!row) return { id, skipped: 'not found' };
      const graded = row.grade?.income?.read ?? null;
      if (graded?.readable !== true || graded.doc_type !== 'payslip') return { id, skipped: 'no readable payslip' };
      if (String(graded.currency ?? 'PHP').toUpperCase() !== 'PHP') return { id, skipped: 'not pesos' };
      const photos = (opts.photos ?? []).filter((p) => typeof p === 'string' && !p.includes('..') && !!row.user_id && p.startsWith(`${row.user_id}/`)).slice(0, 10);
      if (opts.photos?.length && (!photos.length || !row.payslip_month)) return { id, skipped: 'no first payslip saved to add these to' };
      if (!photos.length && row.files_removed_at) return { id, skipped: 'files removed' };
      const want = photos.length
         ? photos.map((path) => ({ bucket: 'income-docs' as const, path, name: path, mime: '' }))
         : (row.income_files ?? [])
              .filter((f) => !f.kind || f.kind === 'history')
              .map((f) => ({ bucket: 'pre-screenings' as const, path: f.path, name: f.name || f.path, mime: f.mime ?? '' }));
      const files = (
         await Promise.all(
            want.map(async (f) => {
               const { data } = await svc.storage.from(f.bucket).download(f.path);
               if (!data) return null;
               return await asOpened(svc, f.bucket, f.path, { name: f.name, mime: f.mime || data.type || 'image/jpeg', bytes: new Uint8Array(await data.arrayBuffer()) });
            })
         )
      ).filter((f): f is { name: string; mime: string; bytes: Uint8Array<ArrayBuffer> } => !!f);
      if (!files.length) return { id, skipped: 'no files' };
      const { read, doc } = await readIncomeDoc(apiKey, files, { note: PAYSLIP_LIST_NOTE, ...((await definitions) ? { definitions: true } : {}), ...(await photoReaderFor(svc)), ...(await refuseUnreadFor(svc)) });
      if (!doc || !read.readable) return { id, skipped: read.problem ?? 'could not read it' };
      const slips = doc.slips?.length ? doc.slips : slipsOf(doc);
      if (!slips.length) return { id, skipped: 'no payslip in it' };
      if (photos.length) {
         if (read.warnings.length) return { id, skipped: 'the new photos look edited' };
         if (sameName(read.holder_name, row.name) === false) return { id, skipped: 'the new payslip is in another name' };
      }
      const month = addPayslips(photos.length ? row.payslip_month : null, slips, graded, new Date().toISOString());
      if (opts.keep && month.status === 'part' && month.count === 1) month.grandfathered = true;
      if (!photos.length && row.payslip_month?.asked_at) month.asked_at = row.payslip_month.asked_at;
      if (opts.dry) return { id, month, saved: false };
      const { error } = await svc.from('pre_screenings').update({ payslip_month: month }).eq('id', id);
      return error ? { id, month, saved: false, error: error.message } : { id, month, saved: true };
   } catch (err) {
      return { id, error: err instanceof Error ? err.message : String(err) };
   }
}

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

/** Start that read in its own run (kyc-cross-check), when the switch is on. Never throws. */
export async function startPayslipRead(svc: SupabaseClient, id: string, photos: string[] = []) {
   try {
      if (!(await payslipSwitchOn(svc))) return;
      const run = fetch(`${Deno.env.get('SUPABASE_URL') ?? ''}/functions/v1/kyc-cross-check`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'X-Admin-Token': Deno.env.get('ADMIN_API_TOKEN') ?? '' },
         body: JSON.stringify({ prescreen_payslip: id, dry: false, ...(photos.length ? { photos } : {}) }),
         signal: AbortSignal.timeout(100_000)
      }).then(
         () => undefined,
         (err) => console.error('pre-screening payslips: start failed', err instanceof Error ? err.message : err)
      );
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(run);
      else await run;
   } catch (err) {
      console.error('pre-screening payslips: start failed', err instanceof Error ? err.message : err);
   }
}

/** The ask, in their language: the exact other cut-off when the dates are printed, else the general one. Pure. */
export const otherHalfAsk = (
   read: Record<string, unknown> | null,
   month: Pick<PrescreenPayslips, 'slips'>,
   lang: 'en' | 'fil' | 'id',
   today: string,
   url: string | null = null
) => {
   const s = month.slips[0];
   const exact =
      s && month.slips.length === 1 && s.period_start && s.period_end
         ? proofGaps({
              today,
              name: null,
              docs: [gapDocOf({ readable: true, doc_type: 'payslip', period_start: s.period_start, period_end: s.period_end })!]
           }).find((g) => g.code === 'payslip_other_half')
         : null;
   const q = otherHalfQuestion(lang === 'id' ? 'Indonesia' : 'Philippines', halfAskOf(month.slips, [], today));
   const text = exact && lang !== 'id' ? (lang === 'en' ? exact.en : exact.fil) : lang === 'en' ? q.en : (q.local ?? q.en);
   const where = url
      ? {
           en: `Add the photo here 👉 ${url} 🦛`,
           // FIL: native check
           fil: `Dito mo i-add ang photo 👉 ${url} 🦛`,
           // ID: native check
           id: `Tambahkan fotonya di sini 👉 ${url} 🦛`
        }[lang]
      : {
      en: 'You can send the photo right here in this chat. 🦛',
      fil: 'Pwede mong i-send ang photo dito mismo sa chat. 🦛',
      id: 'Fotonya bisa langsung dikirim di chat ini. 🦛'
   }[lang];
   return `${text}\n\n${where}`;
};

type AskRow = {
   id: string;
   user_id: string | null;
   grade: Row['grade'];
   payslip_month: PrescreenPayslips | null;
   team_decision: string | null;
   team_decided_at: string | null;
   team_rejected_at: string | null;
   followup_questions: Array<{ en?: string }> | null;
   asks: unknown;
};

/** ✅ less than 20 hours ago (Meta's 24 hours), one half read, not asked yet in any way. Pure. */
export const otherHalfDue = (r: Omit<AskRow, 'id' | 'grade'>, now: number) =>
   !!r.user_id &&
   r.team_decision === 'good' &&
   !r.team_rejected_at &&
   !!r.team_decided_at &&
   now - Date.parse(r.team_decided_at) < 20 * 3_600_000 &&
   !!r.payslip_month &&
   r.payslip_month.agreed &&
   r.payslip_month.status !== 'full' &&
   !r.payslip_month.grandfathered &&
   !r.payslip_month.asked_at &&
   !/other cut-off|other payslip/i.test(JSON.stringify([r.followup_questions ?? null, r.asks ?? null]));

/**
 * Sweep: ask the ones just ✅ with half a month of pay for the other half, once, on Messenger. Their photo is then
 * read as proof of income (messengerPhotoIntake) and added up with the first one. Never throws.
 */
export async function askOtherHalves(svc: SupabaseClient, opts: { dry?: boolean; now?: number } = {}) {
   const now = opts.now ?? Date.now();
   const out: Array<{ id: string; sent: boolean; why?: string }> = [];
   try {
      if (!(await payslipSwitchOn(svc))) return out;
      const { data } = await svc
         .from('pre_screenings')
         .select('id, user_id, grade, payslip_month, team_decision, team_decided_at, team_rejected_at, followup_questions, asks')
         .eq('team_decision', 'good')
         .not('payslip_month', 'is', null)
         .gte('team_decided_at', new Date(now - 20 * 3_600_000).toISOString())
         .limit(50);
      for (const r of ((data ?? []) as AskRow[]).filter((x) => otherHalfDue(x, now))) {
         const { data: user } = await svc
            .from('users')
            .select('messenger_psid, preferred_locale, market, loan_access_status, blocked_for_good_at')
            .eq('id', r.user_id!)
            .maybeSingle();
         const u = user as { messenger_psid: string | null; preferred_locale: string | null; market: string | null; loan_access_status: string | null; blocked_for_good_at: string | null } | null;
         if (!u?.messenger_psid || u.blocked_for_good_at || u.loan_access_status === 'rejected') {
            out.push({ id: r.id, sent: false, why: 'no Messenger or closed' });
            continue;
         }
         if (opts.dry) {
            out.push({ id: r.id, sent: false, why: 'dry' });
            continue;
         }
         const text = otherHalfAsk(r.grade?.income?.read ?? null, r.payslip_month!, langOf(u.preferred_locale, u.market), manilaToday(now), await sendLinkFor(svc, r.user_id));
         // Marked first: a second sweep never asks twice.
         const { data: claimed } = await svc
            .from('pre_screenings')
            .update({ payslip_month: { ...r.payslip_month!, asked_at: new Date(now).toISOString() } })
            .eq('id', r.id)
            .filter('payslip_month->>asked_at', 'is', null)
            .select('id')
            .maybeSingle();
         if (!claimed) continue;
         const sent = await sendMessengerMessage(u.messenger_psid, { text, label: 'other_payslip' }).catch(() => ({ ok: false }));
         if (sent.ok) await svc.from('users').update({ messenger_photo_intake_until: new Date(now + 2 * 86_400_000).toISOString() }).eq('id', r.user_id!);
         out.push({ id: r.id, sent: sent.ok });
      }
   } catch (err) {
      console.error('pre-screening payslips: ask failed', err instanceof Error ? err.message : err);
   }
   return out;
}
