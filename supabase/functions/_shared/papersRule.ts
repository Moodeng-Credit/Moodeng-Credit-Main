import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { sendTelegramMessage } from './telegram.ts';

// Papers rule for a NEW user's pre-screening (migration 20261215220000_papers_rule): before an auto ✅, the papers Emma
// needs (a month of history, the whole month of payslips, the bill when the loan is for one, the GScore when they used a
// lending app, where the pay arrives when it did not land). public.papers_for_prescreen works out what is missing and
// sends ONE proof link (once per pre-screening); here a missing paper stops the auto ✅ and the team gets one line under
// the card. The person decides: nobody is auto-rejected. Switch telegram_bot_settings.papers_rule, exactly 'on'
// (trimmed, any case); anything else = off, and then this makes no call at all.
// Since 20261226000000 the papers are asked for right after the grade, before any hold (papersFirst, George 2026-12-25:
// "Build both"): a hold used to stop the check first, so people waited for days for papers nobody had asked them for.

/** telegram_bot_settings key. */
export const PAPERS_RULE_KEY = 'papers_rule';
/** On only when the setting says on. Pure. */
export const papersRuleOn = (value: unknown): boolean =>
   String(value ?? '')
      .trim()
      .toLowerCase() === 'on';

export type PrescreenPapers = {
   on?: boolean;
   no_account?: boolean;
   missing?: string[];
   /** Sent and waiting for a person (a team link not reviewed yet, a read still running): never asked again. 20261215250000. */
   waiting?: string[];
   asked?: boolean;
   asked_before?: boolean;
   /** papers_look only: turned down, blocked or told "not now" ('closed'), or already let in ('approved': the loan form asks). */
   skip?: string;
};
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);

/** The one line under the team card, or null when nothing needs saying (asked before: the first line is there). Pure. */
export const papersTeamLine = (r: PrescreenPapers | null, failed = false): string | null => {
   if (failed) return '📄 Papers check did not run, so not auto-approved. Your call: ✅ or ❌ on the card.';
   const missing = list(r?.missing);
   const waiting = list(r?.waiting);
   if (!r?.on || r.asked_before) return null;
   if (!missing.length)
      return waiting.length
         ? `📄 Papers sent, waiting for the team: ${waiting.join(' · ')}. Not auto-approved. Your call: ✅ or ❌ on the card.`
         : null;
   const sent = r.asked ? 'They got one link to send them.' : 'They already have an open proof link, so no second one went out.';
   return `📄 Papers missing: ${missing.join(' · ')}. Not auto-approved. ${sent} Your call: ✅ or ❌ on the card.`;
};

/** Does the papers rule stop this auto ✅? Off = false without a call. A failed check stops it (says so). */
export const papersStopAutoGood = async (
   svc: Pick<SupabaseClient, 'rpc'>,
   preScreeningId: string,
   setting: string | null,
   card: { chat: number | string; msg: number },
   send: typeof sendTelegramMessage = sendTelegramMessage,
   night?: (missing: string[]) => Promise<boolean>
): Promise<boolean> => {
   if (!papersRuleOn(setting)) return false;
   // At night nothing is sent to them: only looked at, and the sweep asks in the morning.
   if (night) {
      const look = await papersLook(svc, preScreeningId, setting);
      if (look && papersToAsk(look).length) {
         // Already kept by papersFirst: the team has the line.
         if (await night(papersToAsk(look))) await send(card.chat, papersNightLine(papersToAsk(look)), { replyToMessageId: card.msg }).catch(() => undefined);
         return true;
      }
   }
   let result: PrescreenPapers | null = null;
   let failed = false;
   try {
      const { data, error } = await svc.rpc('papers_for_prescreen', { p_pre_screening: preScreeningId });
      if (error) throw new Error(error.message);
      result = (data ?? null) as PrescreenPapers | null;
   } catch (err) {
      console.warn('papers rule: check failed', err instanceof Error ? err.message : String(err));
      failed = true;
   }
   const stop = failed || (!!result?.on && (list(result.missing).length > 0 || list(result.waiting).length > 0));
   const line = papersTeamLine(result, failed);
   if (line) await send(card.chat, line, { replyToMessageId: card.msg }).catch(() => undefined);
   return stop;
};

/** What is missing, asked of nobody and written nowhere (public.papers_look). null = the rule is off, or the look failed. */
export const papersLook = async (svc: Pick<SupabaseClient, 'rpc'>, preScreeningId: string, setting: string | null): Promise<PrescreenPapers | null> => {
   if (!papersRuleOn(setting)) return null;
   try {
      const { data, error } = await svc.rpc('papers_look', { p_pre_screening: preScreeningId });
      if (error) throw new Error(error.message);
      return (data ?? null) as PrescreenPapers | null;
   } catch (err) {
      console.warn('papers rule: look failed', err instanceof Error ? err.message : String(err));
      return null;
   }
};

/** Is there a paper to ask them for now? Pure. */
export const papersToAsk = (r: PrescreenPapers | null): string[] => (r?.on && !r.no_account && !r.skip && !r.asked_before ? list(r.missing) : []);

/** The one line under the card when the link went out before the rest of the check. Pure. */
export const papersFirstLine = (missing: string[], asked: boolean): string =>
   `📄 Papers missing: ${missing.join(' · ')}. ${asked ? 'They got one link to send them.' : 'They already have an open proof link, so no second one went out.'} No automatic ✅ until they are here.`;

/** The one line under the card when it is night in Manila: nobody is messaged then. Pure. */
export const papersNightLine = (missing: string[]): string =>
   `📄 Papers missing: ${missing.join(' · ')}. It is night in Manila, so their link goes out in the morning, from 8 AM. No automatic ✅ until they are here.`;

/**
 * Papers first: right after the grade, whatever the rest of the check says next. One link, once per pre-screening. Only when
 * something is missing: with nothing missing the ask itself would tell the team about papers that wait for them. A failed
 * look or ask changes nothing: papersStopAutoGood still looks before any automatic ✅. True = the ask was made.
 */
export const papersFirst = async (
   svc: Pick<SupabaseClient, 'rpc'>,
   preScreeningId: string,
   setting: string | null,
   card: { chat: number | string; msg: number },
   send: typeof sendTelegramMessage = sendTelegramMessage,
   night?: (missing: string[]) => Promise<boolean>
): Promise<boolean> => {
   const due = papersToAsk(await papersLook(svc, preScreeningId, setting));
   if (!due.length) return false;
   // Night in Manila: kept for the morning (the sweep), and the team sees it now.
   if (night) {
      if (await night(due)) await send(card.chat, papersNightLine(due), { replyToMessageId: card.msg }).catch(() => undefined);
      return false;
   }
   try {
      const { data, error } = await svc.rpc('papers_for_prescreen', { p_pre_screening: preScreeningId });
      if (error) throw new Error(error.message);
      const r = (data ?? null) as PrescreenPapers | null;
      const missing = list(r?.missing);
      if (!missing.length || r?.asked_before) return false;
      await send(card.chat, papersFirstLine(missing, r?.asked === true), { replyToMessageId: card.msg }).catch(() => undefined);
      return true;
   } catch (err) {
      console.warn('papers rule: first ask failed', err instanceof Error ? err.message : String(err));
      return false;
   }
};

/** Our own link for this pre-screening: the papers it names, and whether they sent it back. null = none (or not read). */
export type PaperLink = { ids: string[]; labels: string[]; sent: boolean };
export const paperLinkOf = async (svc: Pick<SupabaseClient, 'from'>, preScreeningId: string): Promise<PaperLink | null> => {
   try {
      const { data } = await svc
         .from('proof_requests')
         .select('items, status, created_at')
         .eq('pre_screening_id', preScreeningId)
         .in('status', ['open', 'submitted', 'reviewed'])
         .order('created_at', { ascending: false })
         .limit(1);
      const row = ((data ?? []) as Array<{ items?: unknown; status: string }>)[0];
      if (!row) return null;
      const items = (Array.isArray(row.items) ? row.items : []) as Array<{ id?: unknown; label?: unknown } | null>;
      const words = (k: 'id' | 'label') => items.map((i) => i?.[k]).filter((x): x is string => typeof x === 'string' && !!x);
      return { ids: words('id'), labels: words('label'), sent: row.status !== 'open' };
   } catch (err) {
      console.warn('papers rule: link not read', err instanceof Error ? err.message : String(err));
      return null;
   }
};
/** The link that goes out in the morning, as far as the chat must know: it never asks for the same paper tonight. Pure. */
export const morningLink = (labels: unknown): PaperLink | null => {
   const l = list(labels);
   return l.length ? { ids: l.map((x) => (/history/i.test(x) ? 'papers_history' : /payslip|what you earn/i.test(x) ? 'papers_payslips' : 'papers_other')), labels: l, sent: false } : null;
};
/** Does the link ask for this kind of paper? Pure. */
const linkAsks = (link: PaperLink | null, id: string) => !!link?.ids.some((x) => x.startsWith(id));
/** A gap of proofGaps.ts that the link already asks for: not asked for a second time in the chat. Pure. */
export const gapOnLink = (link: PaperLink | null, code: string): boolean =>
   code === 'payslip_other_half'
      ? linkAsks(link, 'papers_payslips')
      : code === 'too_old' || code === 'history_dates' || code === 'history_hole'
        ? linkAsks(link, 'papers_history') || linkAsks(link, 'papers_payslips')
        : false;
/** "Said more than the proof shows" asks for papers of their pay: the link's own papers come first. Pure. */
export const proofAskOnLink = (link: PaperLink | null): boolean => linkAsks(link, 'papers_history') || linkAsks(link, 'papers_payslips');
