// The risk check's 🔴 STOP, wired to funding (switch telegram_bot_settings.risk_stop_gate = on | off, default off).
//
// The risk check (_shared/riskVerdict.ts) reads every other check, but until now its verdict only reached a person:
// the Fund window asked for a tick and the server checked nothing. With the switch on, a STOP works like a
// borrower's cap (_shared/loanCap.ts):
//   - a new request whose pre-funding check says STOP is held off the lender board ('risk_stop'); the borrower sees
//     a normal request and is told nothing;
//   - funding it needs an override with a written reason (admin-fund-loan action risk_stop_override): saved on the
//     loan (public.risk_stop_overrides), posted to the team, and the hold released;
//   - the steps that move money on the server (Indonesia vault draw, automatic Walt payout) refuse without it.
// An override covers the red checks it was written for. A later check with a NEW red line needs a new reason.
// A hold never outlives its reason: when the Fund window opens (or the check is run again) and the newest check is
// no longer STOP, or the switch has been turned off, the request goes back on the lender board.
// Switch off (or no row): nothing here holds or blocks, exactly as before.
//
// Not covered (say so when switching it on): a first loan already held for its video call keeps that hold, and goes
// to the lender board when the team taps Showed up; and the first lender pings for a new request can go out a few
// seconds before the check finishes. The Fund window and the server money steps still ask for the reason.
import { postDiscord } from './discord.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export const RISK_STOP_GATE_KEY = 'risk_stop_gate';
export const RISK_STOP_HOLD = 'risk_stop';
export const MIN_RISK_REASON = 10;

type Check = { key?: string; title?: string; status?: string };
export type RedCheck = { key: string; title: string };

export type RiskStopStatus = {
   /** The switch. Off: nothing below blocks. */
   gate: boolean;
   /** The newest risk check saved for this loan says STOP. */
   stop: boolean;
   reds: RedCheck[];
   checkedAt: string | null;
   /** An override that covers every red check of the newest verdict (an older, narrower one is not returned). */
   override: { reason: string; at: string; by: string | null } | null;
};

/** Only the exact word "on" opens the gate: a missing row, a typo or anything else is off. Pure. */
export const gateOn = (value: unknown): boolean => String(value ?? '').trim().toLowerCase() === 'on';

/** The red checks of a verdict's check list. Pure. */
export const redChecks = (checks: unknown): RedCheck[] =>
   (Array.isArray(checks) ? (checks as Check[]) : [])
      .filter((c) => c && c.status === 'stop' && typeof c.key === 'string')
      .map((c) => ({ key: String(c.key), title: String(c.title ?? c.key) }));

/** An override covers a verdict when every red check now was red when the reason was written. Pure. */
export const overrideCovers = (redNow: RedCheck[], overriddenKeys: unknown): boolean => {
   const had = new Set((Array.isArray(overriddenKeys) ? overriddenKeys : []).map(String));
   return redNow.every((c) => had.has(c.key));
};

/** Error text when funding must stop: gate on, STOP, and no reason written for these red checks. Pure. */
export const riskStopBlock = (s: RiskStopStatus): string | null =>
   s.gate && s.stop && !s.override
      ? `The risk check says STOP (${s.reds.map((c) => c.title).join(', ') || 'see the check'}). Tap Override and write why first.`
      : null;

export const riskStopGateOn = async (svc: Svc): Promise<boolean> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', RISK_STOP_GATE_KEY).maybeSingle();
   return gateOn((data as { value?: unknown } | null)?.value);
};

/** The gate, the newest verdict for this loan and its override, in one read. */
export const riskStopStatus = async (svc: Svc, loanId: string): Promise<RiskStopStatus> => {
   const [gate, { data: last }, { data: ov }] = await Promise.all([
      riskStopGateOn(svc),
      svc.from('risk_verdicts').select('verdict, checks, created_at').eq('loan_id', loanId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      svc.from('risk_stop_overrides').select('reason, red_keys, overridden_at, overridden_by').eq('loan_id', loanId).maybeSingle()
   ]);
   const stop = last?.verdict === 'stop';
   const reds = stop ? redChecks(last?.checks) : [];
   const override = ov && overrideCovers(reds, ov.red_keys) ? { reason: ov.reason, at: ov.overridden_at, by: ov.overridden_by } : null;
   return { gate, stop, reds, checkedAt: last?.created_at ?? null, override };
};

/**
 * A new request whose check says STOP: held off the lender board. Only when the gate is on, the request is still
 * open and nothing else already holds it (a call hold or a cap hold keeps its own reason). True = it is held now.
 */
export const holdForRiskStop = async (svc: Svc, loanId: string, verdict: string | null | undefined): Promise<boolean> => {
   if (verdict !== 'stop' || !(await riskStopGateOn(svc))) return false;
   const { data, error } = await svc
      .from('loans')
      .update({ on_hold_since: new Date().toISOString(), on_hold_reason: RISK_STOP_HOLD })
      .eq('id', loanId)
      .eq('loan_status', 'Requested')
      .is('on_hold_since', null)
      .select('id');
   if (error) throw new Error(error.message);
   return Array.isArray(data) && data.length > 0;
};

/** A risk hold has nothing left to stand on: the gate was switched off, or the newest check no longer says STOP. Pure. */
export const riskHoldIsStale = (s: Pick<RiskStopStatus, 'gate' | 'stop'>): boolean => !s.gate || !s.stop;

/**
 * Puts a request back on the lender board when its risk hold is stale (a fresh check came back clean, or the switch
 * was turned off while it was held). Only ever clears a 'risk_stop' hold. True = it was released now.
 */
export const releaseStaleRiskHold = async (svc: Svc, loanId: string, s: Pick<RiskStopStatus, 'gate' | 'stop'>): Promise<boolean> => {
   if (!riskHoldIsStale(s)) return false;
   const { data, error } = await svc.from('loans').update({ on_hold_since: null, on_hold_reason: null }).eq('id', loanId).eq('on_hold_reason', RISK_STOP_HOLD).select('id');
   if (error) throw new Error(error.message);
   return Array.isArray(data) && data.length > 0;
};

const teamAlert = async (svc: Svc, text: string, title: string, about: string | null) => {
   const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
   const chatId = (setting?.value as string | undefined)?.trim();
   if (chatId) {
      await sendTelegramMessage(chatId, text, about ? { aboutUserIds: [about] } : undefined).catch((e: Error) => console.error('riskStop Telegram failed:', e.message));
   }
   await postDiscord({ embeds: [{ title, description: text, color: 0xb42318, timestamp: new Date().toISOString() }] });
};

const nameOf = async (svc: Svc, userId: string | null) => {
   if (!userId) return 'someone';
   const { data } = await svc.from('users').select('username, display_name').eq('id', userId).maybeSingle();
   return data?.username ? `@${data.username}` : (data?.display_name ?? 'someone');
};

/** Saves the reason (who, when, which red checks it covers), releases the risk hold, tells the team. */
export const overrideRiskStop = async (svc: Svc, loanId: string, adminId: string, rawReason: unknown) => {
   const reason = String(rawReason ?? '').trim();
   if (reason.length < MIN_RISK_REASON) return { ok: false, error: `Write a reason (at least ${MIN_RISK_REASON} characters)` };
   const status = await riskStopStatus(svc, loanId);
   if (!status.gate) return { ok: false, error: 'The STOP gate is switched off: nothing to override' };
   if (!status.stop) return { ok: false, error: 'The last risk check for this loan does not say STOP' };

   const { data: loan, error } = await svc.from('loans').select('tracking_id, borrower_user_id, on_hold_reason, loan_status').eq('id', loanId).maybeSingle();
   if (error) return { ok: false, error: error.message };
   if (!loan || loan.loan_status !== 'Requested') return { ok: false, error: 'This loan is not an open request' };
   const at = new Date().toISOString();
   const { error: saveError } = await svc.from('risk_stop_overrides').upsert({
      loan_id: loanId,
      reason,
      red_keys: status.reds.map((c) => c.key),
      red_titles: status.reds.map((c) => c.title),
      verdict_at: status.checkedAt,
      overridden_by: adminId,
      overridden_at: at
   });
   if (saveError) return { ok: false, error: saveError.message };
   if (loan.on_hold_reason === RISK_STOP_HOLD) {
      await svc.from('loans').update({ on_hold_since: null, on_hold_reason: null }).eq('id', loanId).eq('on_hold_reason', RISK_STOP_HOLD);
   }

   const [who, borrower] = await Promise.all([nameOf(svc, adminId), nameOf(svc, loan.borrower_user_id)]);
   await teamAlert(
      svc,
      `🔓 STOP overridden: ${borrower}, request ${loan.tracking_id ?? loanId}\n` +
         `${status.reds.map((c) => `• ${c.title}`).join('\n')}\n` +
         `By ${who}. Reason: ${reason}`,
      '🔓 Risk STOP overridden',
      loan.borrower_user_id ?? null
   ).catch((e: Error) => console.error('riskStop alert failed:', e.message));
   return { ok: true, status: { ...status, override: { reason, at, by: adminId } } };
};
