// Repeat / mule / family accounts: other accounts tied to this one by a strong signal (same device,
// home internet, WhatsApp, Facebook, wallet, payout address, or the ID check's identity matches) —
// SQL public.linked_accounts (migration 20261120170000). "bad" = rejected, ghosted, blocked,
// blacklisted, or a loan 3+ days overdue.
//
//   preScreeningAsk.redFlags   a bad link is a red flag: no auto ✅ Good fit
//   linkedSweep (every 30 min, kyc-cross-check {"linked_sweep":true}, "dry":true previews)
//                              new accounts (last 3 days) linked to a bad one → ⚠️ once to the admin chat
//   autoRejectLinked           strong evidence it's the SAME PERSON as a bad account → rejected on its own
//                              (George 2026-11-21, after a 4th account from someone rejected 3 times).
//                              Runs in the sweep and when a pre-screening card is posted.
//   autoBlockLinked            any other link to a bad account → 🚫 blocked for good on its own (George 2026-12-03:
//                              "make the blocks automatic without requiring me to see it"). Quiet: nothing sent to
//                              them. Skipped (⚠️ to the team instead) when they or an account on the same Facebook has
//                              a funded loan. Setting linked_auto_block: block (default) | observe | off.
//   holdIfLinkedToNew          linked to a borrower who is still NEW (has a loan, no strong record) → on hold,
//                              no call booking, until that record is strong (linkedHold.ts, 2026-12-02). Also held:
//                              linked to someone turned down for sending no papers, until the team decides.
//   tellHousehold              lives with, or named, anyone else on Moodeng → 🏠 once to the admin chat. Informs only
//                              (householdLinks.ts, 2026-12-15).
//
// Strong = a person-level link (same Facebook, same Facebook profile, same wallet, ID check: same person /
// same document), OR a household link (WhatsApp, home internet, device, payout address, address) AND the
// same first name and surname. A household link alone is often family (an approved borrower shares a
// WhatsApp with a rejected relative), and a shared surname alone is family too: those stay a ⚠️ / red flag
// for the team. Setting linked_auto_reject: reject (default) | observe (say what it would do) | off.
// One exception (George 2026-12-03): the same phone/device AND the same WhatsApp number as ANY other account
// (bad or not, any name) is one person — a second account borrowed on the first one's phone and WhatsApp under
// another name while the first was still in good standing (mule, 2026-12-01).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { blockForGood, blockRows } from './blockForGood.ts';
import { REJECT_LABEL } from './callStrikes.ts';
import { tellHousehold } from './householdLinks.ts';
import { getAdminChatId, rejectUser } from './loanAccess.ts';
import { holdIfLinkedToNew, type HoldResult, releaseLinkedHolds } from './linkedHold.ts';
import { sendTelegramMessage } from './telegram.ts';

export type LinkedAccount = { user_id: string; username: string | null; status: string | null; via: string[]; bad: boolean; why: string };

export const loadLinkedAccounts = async (svc: SupabaseClient, userId: string): Promise<LinkedAccount[]> => {
   const { data, error } = await svc.rpc('linked_accounts', { p_user: userId });
   if (error) throw new Error(error.message);
   return (Array.isArray(data) ? data : []) as LinkedAccount[];
};

/** "@x (rejected) — same phone/device, same WhatsApp number". Pure. */
export const linkedLine = (a: LinkedAccount) =>
   `${a.username ? `@${a.username}` : a.user_id.slice(0, 8)}${a.why ? ` (${a.why})` : ''} — ${a.via.join(', ')}`;

/** Red flag text for pre-screening, or null. Give it loadCountedLinks (below), not the raw list. Pure. */
export const linkedRedFlag = (links: LinkedAccount[]): string | null => {
   const bad = links.filter((a) => a.bad);
   return bad.length
      ? `linked to ${bad.length === 1 ? 'a bad account' : `${bad.length} bad accounts`}: ${bad.slice(0, 3).map(linkedLine).join('; ')}`
      : null;
};

// ---- Same person → automatic reject ------------------------------------------------------------

// The link itself says it's the same person.
const PERSON_VIA = new Set(['same Facebook', 'same Facebook profile', 'same wallet', 'ID check: same person', 'ID check: same document']);

/** Same handset AND same WhatsApp number: one person, whatever the names say. Pure. */
export const sameHandset = (via: string[]) => via.includes('same phone/device') && via.includes('same WhatsApp number');
// Name parts too common to tell two people apart (shared by siblings, cousins, half the country).
const COMMON_NAME_PARTS = new Set([
   'mae',
   'ann',
   'anne',
   'marie',
   'maria',
   'mary',
   'jane',
   'joy',
   'grace',
   'rose',
   'john',
   'jay',
   'dela',
   'del',
   'los'
]);

export type NameParts = { parts: Set<string>; firsts: Set<string> };

const splitName = (n: string | null | undefined) =>
   (n ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((p) => p.length >= 3 && !COMMON_NAME_PARTS.has(p));

/** Name parts for matching (lowercase letters only, 3+ letters, not too common) and each name's first part. Pure. */
export const nameParts = (...names: Array<string | null | undefined>): NameParts => {
   const parts = new Set<string>();
   const firsts = new Set<string>();
   for (const n of names) {
      const split = splitName(n);
      split.forEach((p) => parts.add(p));
      if (split[0]) firsts.add(split[0]);
   }
   return { parts, firsts };
};

/**
 * Same first name and surname, in any order: two shared name parts, one of them the first part of a
 * name. Siblings share a middle name (the mother's surname) and a surname, so that alone isn't enough. Pure.
 */
export const sameName = (a: NameParts, b: NameParts) => {
   const shared = [...a.parts].filter((p) => b.parts.has(p));
   return shared.length >= 2 && shared.some((p) => a.firsts.has(p) || b.firsts.has(p));
};

export type NamedLink = LinkedAccount & { names: NameParts; rejectReason?: string | null };

/**
 * The links that show it's the same person (see the top of the file): bad accounts, plus any account on the
 * same phone and WhatsApp. An account that is bad only because THIS rule rejected it is not evidence (no
 * chains of automatic rejects; of two new accounts on one phone, the first one checked is rejected and the
 * other stays). Pure.
 */
export const samePersonLinks = (myNames: NameParts, links: NamedLink[]): NamedLink[] =>
   links.filter((a) => {
      const handset = sameHandset(a.via);
      if (!a.bad && !handset) return false;
      if (a.rejectReason === 'linked_account' && a.why === 'rejected') return false;
      // "Not yet" (income questions: no income of their own yet) is not a bad account: a returning person or
      // someone in the same home is never turned down because of it.
      if (a.rejectReason === 'no_income' && a.why === 'rejected') return false;
      if (handset || a.via.some((v) => PERSON_VIA.has(v))) return true;
      return sameName(myNames, a.names);
   });

type LinkedPerson = { id: string; display_name: string | null; facebook_name: string | null; loan_access_reject_reason: string | null };

/**
 * The links as they count against THIS person. Someone turned down automatically only because they sent no papers
 * (reason no_papers) is bad news about nobody else: on a DIFFERENT person in the same home their link is no longer
 * "bad" (no red flag, no block). What happens to them is the one-borrower-per-home hold (linkedHold.ts): they wait,
 * they are told, the team decides. On the same person coming back (samePersonLinks) it stays. Pure.
 */
export const countedLinks = (myNames: NameParts, links: LinkedAccount[], others: LinkedPerson[]): LinkedAccount[] => {
   const byId = new Map(others.map((o) => [o.id, o]));
   return links.map((a) => {
      const o = byId.get(a.user_id);
      if (!a.bad || a.why !== 'rejected' || o?.loan_access_reject_reason !== 'no_papers') return a;
      const named = { ...a, names: nameParts(o.facebook_name, o.display_name), rejectReason: 'no_papers' };
      return samePersonLinks(myNames, [named]).length ? a : { ...a, bad: false, why: '' };
   });
};

/** loadLinkedAccounts, then countedLinks. When the reasons can't be read every link counts, as before. */
export const loadCountedLinks = async (svc: SupabaseClient, userId: string): Promise<LinkedAccount[]> => {
   const links = await loadLinkedAccounts(svc, userId);
   const rejected = links.filter((a) => a.bad && a.why === 'rejected');
   if (!rejected.length) return links;
   const { data, error } = await svc
      .from('users')
      .select('id, display_name, facebook_name, loan_access_reject_reason')
      .in('id', [userId, ...rejected.map((a) => a.user_id)]);
   const people = (data ?? []) as LinkedPerson[];
   const me = people.find((p) => p.id === userId);
   if (error || !me) return links;
   return countedLinks(nameParts(me.facebook_name, me.display_name), links, people);
};

/**
 * The risk check's facts (risk_check_input_for) with the same rule: 'linked_bad' keeps only the links that count, and
 * 'shared_with' shows such an account as "no papers sent" instead of "rejected". Any failure: the facts as they came.
 */
export const countedRiskFacts = async <T extends Record<string, unknown>>(svc: SupabaseClient, userId: string, facts: T): Promise<T> => {
   if (!Array.isArray(facts.linked_bad) || !facts.linked_bad.length) return facts;
   try {
      const links = await loadLinkedAccounts(svc, userId);
      const counted = await loadCountedLinks(svc, userId);
      const bad = counted.filter((a) => a.bad);
      const cleared = new Set(links.filter((a, i) => a.bad && !counted[i]?.bad).map((a) => a.user_id));
      if (!cleared.size) return facts;
      const shared = Array.isArray(facts.shared_with) ? (facts.shared_with as Array<Record<string, unknown>>) : null;
      return {
         ...facts,
         linked_bad: bad.length ? bad.map((a) => ({ other: a.username, via: a.via, why: a.why })) : null,
         ...(shared ? { shared_with: shared.map((s) => (cleared.has(String(s.user_id)) ? { ...s, status: 'no papers sent' } : s)) } : {})
      };
   } catch (err) {
      console.error('linked accounts: risk facts not narrowed', userId, err instanceof Error ? err.message : err);
      return facts;
   }
};

const loadRejectMode = async (svc: SupabaseClient): Promise<'reject' | 'observe' | 'off'> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'linked_auto_reject').maybeSingle();
   const v = String((data as { value?: string } | null)?.value ?? 'reject')
      .trim()
      .toLowerCase();
   return v === 'off' || v === 'false' ? 'off' : v === 'observe' ? 'observe' : 'reject';
};

export type LinkedRejectResult = { user: string; evidence: string[]; done: 'rejected' | 'would_reject' | 'observed' };

/**
 * Rejects them (the normal reject: told their application is closed, cards stamped, call cancelled)
 * when they're the same person as a bad account. Skips test accounts, lenders, anyone approved or
 * already rejected, anyone with a funded loan, anyone the team let back in (/reopen), and anyone this
 * already rejected once. Returns what it did, or null. Never throws.
 */
export async function autoRejectLinked(
   svc: SupabaseClient,
   userId: string,
   opts: { dry?: boolean } = {}
): Promise<LinkedRejectResult | null> {
   try {
      const [{ data: me }, { count: funded }, { data: mark }] = await Promise.all([
         svc
            .from('users')
            .select('id, username, display_name, facebook_name, is_test, user_role, loan_access_status')
            .eq('id', userId)
            .maybeSingle(),
         svc.from('loans').select('id', { count: 'exact', head: true }).eq('borrower_user_id', userId).not('funded_at', 'is', null),
         svc.from('linked_account_alerts').select('auto_rejected_at, team_cleared_at').eq('user_id', userId).maybeSingle()
      ]);
      if (!me || me.is_test || me.user_role === 'lender' || funded) return null;
      if (me.loan_access_status === 'approved' || me.loan_access_status === 'rejected') return null;
      if (mark?.auto_rejected_at || mark?.team_cleared_at) return null;

      const bad = (await loadLinkedAccounts(svc, userId)).filter((a) => a.bad || sameHandset(a.via));
      if (!bad.length) return null;
      const { data: others } = await svc
         .from('users')
         .select('id, display_name, facebook_name, loan_access_reject_reason')
         .in(
            'id',
            bad.map((a) => a.user_id)
         );
      const byId = new Map(
         (
            (others ?? []) as Array<{
               id: string;
               display_name: string | null;
               facebook_name: string | null;
               loan_access_reject_reason: string | null;
            }>
         ).map((o) => [o.id, o])
      );
      const myNames = nameParts(me.facebook_name, me.display_name);
      const named: NamedLink[] = bad.map((a) => ({
         ...a,
         names: nameParts(byId.get(a.user_id)?.facebook_name, byId.get(a.user_id)?.display_name),
         rejectReason: byId.get(a.user_id)?.loan_access_reject_reason ?? null
      }));
      const strong = samePersonLinks(myNames, named);
      if (!strong.length) return null;

      const whoText = me.username ? `@${me.username}` : (me.display_name ?? userId.slice(0, 8));
      const evidence = strong.map((a) => `${linkedLine(a)}${sameHandset(a.via) || a.via.some((v) => PERSON_VIA.has(v)) ? '' : ', same name'}`);
      const allBad = strong.every((a) => a.bad);
      if (opts.dry) return { user: whoText, evidence, done: 'would_reject' };

      const mode = await loadRejectMode(svc);
      if (mode === 'off') return null;
      const chat = await getAdminChatId(svc);
      if (mode === 'observe') {
         if (!mark) {
            await svc.from('linked_account_alerts').upsert({ user_id: userId, detail: strong.map(({ names: _n, ...a }) => a) });
            if (chat)
               await sendTelegramMessage(
                  chat,
                  [
                     `👀 Linked accounts (observe only, not rejected) — ${whoText} looks like the same person as:`,
                     ...evidence.map((e) => `• ${e}`)
                  ].join('\n')
               ).catch(() => undefined);
         }
         return { user: whoText, evidence, done: 'observed' };
      }

      const result = await rejectUser(svc, userId, REJECT_LABEL.linked_account, { strikeReason: 'linked_account' });
      if (!result.ok) {
         console.log('linked accounts: auto reject skipped for', userId, result.summary);
         return null;
      }
      await svc
         .from('linked_account_alerts')
         .upsert({ user_id: userId, auto_rejected_at: new Date().toISOString(), detail: strong.map(({ names: _n, ...a }) => a) });
      const text = [
         allBad
            ? `🤖 Auto-rejected ${whoText} — same person as ${strong.length === 1 ? 'an account' : `${strong.length} accounts`} we already turned down:`
            : `🤖 Auto-rejected ${whoText} — same phone and WhatsApp number as another account (one borrower per phone; mule check):`,
         ...evidence.slice(0, 6).map((e) => `• ${e}`),
         'They were told their application is closed (not why).',
         `Wrong? /reopen @${me.username ?? userId}`
      ].join('\n');
      if (chat) await sendTelegramMessage(chat, text).catch((err) => console.error('linked accounts: telegram failed', err));
      return { user: whoText, evidence, done: 'rejected' };
   } catch (err) {
      console.error('linked accounts: auto reject failed', userId, err instanceof Error ? err.message : err);
      return null;
   }
}

// ---- Linked to a bad account → automatic 🚫 Block for good -------------------------------------

/** ghosted_by for accounts this blocks (the "auto:" prefix keeps them out of the evidence for others). */
export const AUTO_BLOCK_BY = 'auto: linked to a bad account';

type OtherAccount = { id: string; loan_access_reject_reason: string | null; ghosted_by: string | null };

/**
 * The bad links that count for an automatic block. Left out, so one automatic decision never chains
 * into the next (a neighbour on the same Wi-Fi as someone we blocked automatically): accounts blocked or
 * rejected automatically (ghosted_by "auto: …", or rejected as the same person), and "Not yet" rejects
 * (no income of their own yet — not a bad account), gambling lines and "sent no papers". Pure.
 */
export const blockEvidence = (links: LinkedAccount[], others: OtherAccount[]): LinkedAccount[] => {
   const byId = new Map(others.map((o) => [o.id, o]));
   return links.filter((a) => {
      if (!a.bad) return false;
      const o = byId.get(a.user_id);
      if (o?.ghosted_by?.startsWith('auto:')) return false;
      if (a.why === 'rejected' && (o?.loan_access_reject_reason === 'linked_account' || o?.loan_access_reject_reason === 'no_income')) return false;
      // Rejected automatically for gambling lines in their proof of income (incomeDocGambling.ts): nobody on the
      // team decided it, so it never blocks the people they live with by itself. (The same person coming back on
      // another account is still turned down: samePersonLinks.)
      if (a.why === 'rejected' && o?.loan_access_reject_reason === 'gambling') return false;
      // Turned down automatically because they sent no papers (signupNoPapers.ts): says nothing about the people they
      // live with: they go on hold instead (linkedHold.ts), never blocked for good. (The same person coming
      // back on another account is still turned down: samePersonLinks.)
      if (a.why === 'rejected' && o?.loan_access_reject_reason === 'no_papers') return false;
      return true;
   });
};

const loadBlockMode = async (svc: SupabaseClient): Promise<'block' | 'observe' | 'off'> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'linked_auto_block').maybeSingle();
   const v = String((data as { value?: string } | null)?.value ?? 'block')
      .trim()
      .toLowerCase();
   return v === 'off' || v === 'false' ? 'off' : v === 'observe' ? 'observe' : 'block';
};

export type LinkedBlockResult = { user: string; evidence: string[]; done: 'blocked' | 'would_block' | 'observed' | 'skipped'; why?: string };

/**
 * 🚫 Blocks them for good (blockForGood: ghosted, marked so later accounts on the same WhatsApp are blocked
 * too, pre-screening closed, unfunded requests hidden — nothing sent to them) when they're linked to a bad
 * account. The team gets one line with the undo. Skips test accounts, lenders, anyone already rejected,
 * and anyone the team let back in (/reopen). Returns 'skipped' with the reason when blockForGood refuses
 * (a funded loan on the same Facebook) — the sweep's ⚠️ then asks the team. Never throws.
 */
export async function autoBlockLinked(svc: SupabaseClient, userId: string, opts: { dry?: boolean } = {}): Promise<LinkedBlockResult | null> {
   try {
      const [{ data: me }, { data: mark }] = await Promise.all([
         svc.from('users').select('id, username, display_name, is_test, user_role, loan_access_status, ghosted_at').eq('id', userId).maybeSingle(),
         svc.from('linked_account_alerts').select('team_cleared_at').eq('user_id', userId).maybeSingle()
      ]);
      if (!me || me.is_test || me.user_role === 'lender' || me.ghosted_at || me.loan_access_status === 'rejected') return null;
      if (mark?.team_cleared_at) return null;

      const bad = (await loadLinkedAccounts(svc, userId)).filter((a) => a.bad);
      if (!bad.length) return null;
      const { data: others, error: othersError } = await svc
         .from('users')
         .select('id, loan_access_reject_reason, ghosted_by')
         .in(
            'id',
            bad.map((a) => a.user_id)
         );
      // Without the reasons we cannot tell who was turned down automatically: never block for good on a guess.
      if (othersError) throw new Error(othersError.message);
      const evidenceLinks = blockEvidence(bad, (others ?? []) as OtherAccount[]);
      if (!evidenceLinks.length) return null;

      const whoText = me.username ? `@${me.username}` : (me.display_name ?? userId.slice(0, 8));
      const evidence = evidenceLinks.map(linkedLine);
      if (opts.dry) return { user: whoText, evidence, done: 'would_block' };

      const mode = await loadBlockMode(svc);
      if (mode === 'off') return null;
      if (mode === 'observe') return { user: whoText, evidence, done: 'observed' };

      const result = await blockForGood(svc, userId, AUTO_BLOCK_BY);
      if (!result.ok) return { user: whoText, evidence, done: 'skipped', why: result.summary };
      await svc
         .from('linked_account_alerts')
         .upsert({ user_id: userId, auto_rejected_at: new Date().toISOString(), detail: evidenceLinks });
      const handle = me.username ?? userId;
      const text = [
         `🚫 Blocked automatically: ${whoText} is linked to ${evidenceLinks.length === 1 ? 'a bad account' : `${evidenceLinks.length} bad accounts`}:`,
         ...evidence.slice(0, 6).map((e) => `• ${e}`),
         'Rejected quietly, nothing sent to them. New accounts on the same WhatsApp are blocked too.',
         `Wrong? /unghost @${handle} then /reopen @${handle} · Admin: https://moodeng.app/admin?user=${userId}`
      ].join('\n');
      const chat = await getAdminChatId(svc);
      if (chat) await sendTelegramMessage(chat, text).catch((err) => console.error('linked accounts: auto-block telegram failed', err));
      return { user: whoText, evidence, done: 'blocked' };
   } catch (err) {
      console.error('linked accounts: auto block failed', userId, err instanceof Error ? err.message : err);
      return null;
   }
}

const NEW_ACCOUNT_DAYS = 3;

/**
 * Everyone linked to a person turned down for sending no papers in the last 3 days. That turn-down comes on day 7 or
 * later, so the people at home who signed up with them are no longer new accounts and the sweep would miss them.
 * Every sweep looks again, so a run that died or a failed read loses nobody. Never throws.
 */
const housematesOfNoPapers = async (svc: SupabaseClient, since: string): Promise<string[]> => {
   const out = new Set<string>();
   try {
      const { data: steps, error } = await svc.from('signup_no_papers_steps').select('user_id').eq('step', 'reject').gte('claimed_at', since).limit(200);
      if (error) throw new Error(error.message);
      const ids = [...new Set(((steps ?? []) as Array<{ user_id: string }>).map((s) => s.user_id))];
      if (!ids.length) return [];
      // Still turned down for it: after a /reopen there is nothing to wait for.
      const { data: people, error: peopleError } = await svc.from('users').select('id, loan_access_status, loan_access_reject_reason').in('id', ids);
      if (peopleError) throw new Error(peopleError.message);
      for (const p of (people ?? []) as Array<{ id: string; loan_access_status: string | null; loan_access_reject_reason: string | null }>) {
         if (p.loan_access_status !== 'rejected' || p.loan_access_reject_reason !== 'no_papers') continue;
         const { data, error: linksError } = await svc.rpc('linked_accounts', { p_user: p.id });
         if (linksError) console.error('linked sweep: housemates not read, tried again next time', p.id, linksError.message);
         for (const a of (Array.isArray(data) ? data : []) as LinkedAccount[]) if (a.status !== 'approved' && a.status !== 'rejected') out.add(a.user_id);
      }
   } catch (err) {
      console.error('linked sweep: no-papers turn-downs not read', err instanceof Error ? err.message : err);
   }
   return [...out];
};

export async function linkedSweep(svc: SupabaseClient, opts: { dry?: boolean } = {}) {
   const since = new Date(Date.now() - NEW_ACCOUNT_DAYS * 86_400_000).toISOString();
   const { data: fresh, error } = await svc
      .from('users')
      .select('id, username, display_name, loan_access_status')
      .gte('created_at', since)
      .or('is_test.is.null,is_test.eq.false')
      .or('loan_access_status.is.null,loan_access_status.neq.rejected')
      .limit(300);
   if (error) return { ok: false, error: error.message };
   const { data: done } = await svc
      .from('linked_account_alerts')
      .select('user_id')
      .in(
         'user_id',
         (fresh ?? []).map((u) => u.id)
      );
   const already = new Set(((done ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));
   const chat = opts.dry ? null : await getAdminChatId(svc);
   const found: Array<{ user: string; links: string[] }> = [];
   const rejected: LinkedRejectResult[] = [];
   const held: HoldResult[] = [];
   const blocked: LinkedBlockResult[] = [];
   const household: Array<{ user: string; lines: string[] }> = [];
   for (const u of (fresh ?? []) as Array<{ id: string; username: string | null; display_name: string | null }>) {
      // Same person as a bad account → rejected. Checked every time (a WhatsApp or Facebook added after
      // the ⚠️ can make the evidence strong later); autoRejectLinked itself never acts twice.
      const auto = await autoRejectLinked(svc, u.id, opts);
      if (auto) {
         rejected.push(auto);
         if (auto.done !== 'observed') continue;
      }
      // Linked to a bad account (any other link) → blocked for good on its own; the team only hears.
      const block = await autoBlockLinked(svc, u.id, opts);
      if (block) {
         blocked.push(block);
         if (block.done === 'blocked' || block.done === 'would_block') continue;
      }
      // Linked to a borrower who is still new (not a bad account) → on hold until that record is strong.
      const hold = await holdIfLinkedToNew(svc, u.id, opts);
      if (hold) held.push(hold);
      if (already.has(u.id)) continue;
      let links: LinkedAccount[] = [];
      try {
         links = await loadCountedLinks(svc, u.id);
      } catch (err) {
         console.error('linked sweep: lookup failed', u.id, err instanceof Error ? err.message : err);
         continue;
      }
      const bad = links.filter((a) => a.bad);
      if (!bad.length) {
         // Nothing wrong with the link: the team still hears who they live with, once (householdLinks.ts).
         if (!hold && (opts.dry || chat)) {
            const home = await tellHousehold(svc, u, { dry: opts.dry, send: (text) => sendTelegramMessage(chat as string, text, { aboutUserIds: [u.id] }) });
            if (home) household.push(home);
         }
         continue;
      }
      const who = u.username ? `@${u.username}` : (u.display_name ?? u.id.slice(0, 8));
      found.push({ user: who, links: bad.map(linkedLine) });
      if (opts.dry) continue;
      const text = [
         `⚠️ New account ${who} is linked to ${bad.length === 1 ? 'a bad account' : `${bad.length} bad accounts`} — maybe the same person coming back, a mule or family:`,
         ...bad.slice(0, 6).map((a) => `• ${linkedLine(a)}`),
         '',
         block?.done === 'skipped'
            ? `Not blocked automatically — ${block.why?.replace(/^Not blocked: /, '') ?? 'look first'} · Admin: https://moodeng.app/admin?user=${u.id}`
            : `🚫 Block for good = quiet reject, plus later accounts on the same WhatsApp. Or /ghost @${u.username ?? u.id} · Admin: https://moodeng.app/admin?user=${u.id}`
      ].join('\n');
      if (chat)
         await sendTelegramMessage(chat, text, block?.done === 'skipped' ? {} : { inlineKeyboard: blockRows(u.id) }).catch((err) =>
            console.error('linked sweep: telegram failed', err)
         );
      await svc.from('linked_account_alerts').upsert({ user_id: u.id, detail: bad });
   }
   // The same three checks, in the same order, for people at home with someone just turned down for no papers.
   const seen = new Set(((fresh ?? []) as Array<{ id: string }>).map((u) => u.id));
   for (const id of await housematesOfNoPapers(svc, since)) {
      if (seen.has(id)) continue;
      const auto = await autoRejectLinked(svc, id, opts);
      if (auto) {
         rejected.push(auto);
         if (auto.done !== 'observed') continue;
      }
      const block = await autoBlockLinked(svc, id, opts);
      if (block) {
         blocked.push(block);
         if (block.done === 'blocked' || block.done === 'would_block') continue;
      }
      const hold = await holdIfLinkedToNew(svc, id, opts);
      if (hold) held.push(hold);
   }
   const autoBlocked = await alertAutoBlocked(svc, since, opts.dry ? null : chat, !!opts.dry);
   const holdsLifted = await releaseLinkedHolds(svc, opts);
   return { ok: true, checked: (fresh ?? []).length, rejected, blocked, held, holdsLifted, flagged: found, household, autoBlocked };
}

/**
 * New accounts the DB trigger blocked on their own (same verified WhatsApp as a 🚫 Block for good
 * account): the team hears once, so a wrong match (a shared family phone) gets undone. Never throws.
 */
async function alertAutoBlocked(svc: SupabaseClient, since: string, chat: string | null, dry: boolean) {
   const { data } = await svc
      .from('users')
      .select('id, username, display_name, facebook_name')
      .gte('created_at', since)
      .like('ghosted_by', 'auto:%')
      .not('blocked_for_good_at', 'is', null)
      .limit(50);
   const rows = (data ?? []) as Array<{ id: string; username: string | null; display_name: string | null; facebook_name: string | null }>;
   if (!rows.length) return [];
   const { data: done } = await svc
      .from('linked_account_alerts')
      .select('user_id')
      .in(
         'user_id',
         rows.map((u) => u.id)
      );
   const already = new Set(((done ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));
   const out: string[] = [];
   for (const u of rows) {
      if (already.has(u.id)) continue;
      const who = u.username ? `@${u.username}` : (u.display_name ?? u.id.slice(0, 8));
      out.push(who);
      if (dry) continue;
      let links: LinkedAccount[] = [];
      try {
         links = await loadLinkedAccounts(svc, u.id);
      } catch {
         // the alert still goes, just without the list
      }
      const text = [
         `🚫 Blocked automatically: ${who}${u.facebook_name ? ` (Facebook: ${u.facebook_name})` : ''} verified the same WhatsApp number as an account the team blocked for good. Rejected quietly, nothing sent.`,
         ...links
            .filter((a) => a.bad)
            .slice(0, 6)
            .map((a) => `• ${linkedLine(a)}`),
         '',
         `Not the same person (e.g. a shared family phone)? /unghost @${u.username ?? u.id} then /reopen @${u.username ?? u.id} · Admin: https://moodeng.app/admin?user=${u.id}`
      ].join('\n');
      if (chat) await sendTelegramMessage(chat, text).catch((err) => console.error('linked sweep: auto-block alert failed', err));
      await svc.from('linked_account_alerts').upsert({ user_id: u.id, detail: links.filter((a) => a.bad) });
   }
   return out;
}
