// NOW A WARNING ONLY (George 2026-12-23: "do not hold them up, just send us a warning"): the setting is on `observe`.
// Nobody is held or told anything; the team gets one ⚠️ that names both accounts, what matched and whether it looks
// like one person with two accounts (homeWarning). All six people ever held were the same person on a second account,
// not a housemate. What follows about holding only applies when the setting is `hold`.
//
// One new borrower per home (George 2026-12-02): "if the system detects the applicant is within the vicinity
// of someone who has a first loan… only if the current user already has built a strong record… we can proceed".
//
// An applicant linked (linked_accounts: same home internet, device, WhatsApp, Facebook, wallet, payout
// address, ID-check address…) to a borrower who has a loan but no strong record yet goes ON HOLD:
// no call booking (callBooking → 'on_hold', the app shows "Not yet", the bots say holdTextOf), no auto ✅.
// Strong = telegram_bot_settings.linked_hold_strong_loans (default 2) loans repaid on time, none late,
// nothing past due (SQL public.linked_hold_links). When every linked borrower is strong, the sweep lets
// them go and tells them to book their call. /reopen @user lets them go early (and for good).
//
// Also held (George 2026-12-15): linked to someone turned down automatically for sending no papers (reason no_papers,
// signupNoPapers.ts). That is never a block for good (linkedAccounts.ts blockEvidence) and there is no loan to wait
// for, so they are told "someone in your home already applied, our team will check" (HOME_HOLD_TEXT), and it never
// lifts while that person stays turned down: the team says /reopen or rejects. Both kinds of link: one hold, one
// message (the first one's words), both listed for the team. A really bad link is blocked before this runs.
//
// Runs in the 30-minute linked sweep (new accounts, last 3 days) and when a pre-screening card is posted.
// Setting linked_new_hold: hold | observe (the team is warned; nobody is held) | off.
// Skips: test, lenders, approved/rejected, anyone with a funded loan, Indonesia track, anyone the team
// cleared (/reopen), anyone held once already. Affiliates' accounts never hold anyone (SQL).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type Household, householdRecord, loadHousehold } from './householdLinks.ts';
import { isIdTrackUser } from './idTrack.ts';
import { BORROWER_COLUMNS, type BorrowerRow, getAdminChatId, notifyBorrower } from './loanAccess.ts';
import { holdKindOf } from './linkedHoldGate.ts';
import { nameParts, PERSON_VIA, sameHandset, sameName } from './linkedRead.ts';
import { sendTelegramMessage } from './telegram.ts';

export type HoldLink = { user_id: string; username: string | null; via: string[]; funded: number; on_time: number; late: number; overdue: boolean };
/** Someone linked who was turned down for sending no papers. `no_papers` marks it in hold_detail (holdKindOf). */
export type NoPapersLink = { user_id: string; username: string | null; via: string[]; why: string; no_papers: true };
export type HoldMode = 'hold' | 'observe' | 'off';
export type HoldResult = { user: string; links: string[]; done: 'held' | 'would_hold' | 'observed' };

const setting = async (svc: SupabaseClient, key: string): Promise<string | null> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
   const v = (data as { value?: string | null } | null)?.value;
   return v == null ? null : String(v).trim().toLowerCase();
};

/** hold | observe | off — anything unknown is observe (safe). Pure. */
export const holdModeOf = (v: string | null | undefined): HoldMode => (v === 'hold' || v === 'on' ? 'hold' : v === 'off' || v === 'false' ? 'off' : 'observe');

/** On-time loans that make a record strong, 1–10, default 2. Pure. */
export const strongLoansOf = (v: string | null | undefined) => {
   const n = Number.parseInt(String(v ?? ''), 10);
   return Number.isFinite(n) && n >= 1 && n <= 10 ? n : 2;
};

export const loadHoldLinks = async (svc: SupabaseClient, userId: string, strong: number): Promise<HoldLink[]> => {
   const { data, error } = await svc.rpc('linked_hold_links', { p_user: userId, p_strong: strong });
   if (error) throw new Error(error.message);
   return (Array.isArray(data) ? data : []) as HoldLink[];
};

/** Linked accounts turned down for sending no papers (users.loan_access_reject_reason). Throws when it can't be read. */
export const loadNoPapersLinks = async (svc: SupabaseClient, userId: string): Promise<NoPapersLink[]> => {
   const { data, error } = await svc.rpc('linked_accounts', { p_user: userId });
   if (error) throw new Error(error.message);
   const rejected = ((Array.isArray(data) ? data : []) as Array<{ user_id: string; username: string | null; via: string[]; status: string | null }>).filter(
      (a) => a.status === 'rejected'
   );
   if (!rejected.length) return [];
   const { data: rows, error: rowsError } = await svc
      .from('users')
      .select('id, loan_access_reject_reason')
      .in(
         'id',
         rejected.map((a) => a.user_id)
      );
   if (rowsError) throw new Error(rowsError.message);
   const noPapers = new Set(
      ((rows ?? []) as Array<{ id: string; loan_access_reject_reason: string | null }>).filter((r) => r.loan_access_reject_reason === 'no_papers').map((r) => r.id)
   );
   return rejected.filter((a) => noPapers.has(a.user_id)).map((a) => ({ user_id: a.user_id, username: a.username, via: a.via, why: 'sent no papers', no_papers: true }));
};

const nameOf = (a: { user_id: string; username: string | null }) => (a.username ? `@${a.username}` : a.user_id.slice(0, 8));

/** "@x — same home internet (turned down for sending no papers)". Pure. */
export const noPapersLine = (a: NoPapersLink) => `${nameOf(a)} — ${a.via.join(', ')} (turned down for sending no papers)`;

/** "@x — same home internet (1 loan, 0 repaid on time)". Pure. */
export const holdLine = (a: HoldLink) => {
   const record = [
      `${a.funded} loan${a.funded === 1 ? '' : 's'}`,
      `${a.on_time} repaid on time`,
      a.late ? `${a.late} late` : null,
      a.overdue ? 'one past due now' : null
   ]
      .filter(Boolean)
      .join(', ');
   return `${nameOf(a)} — ${a.via.join(', ')} (${record})`;
};

export type HomePerson = { username: string | null; display_name: string | null; facebook_name: string | null; email: string | null };

const lettersOf = (v: string | null | undefined) =>
   (v ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z]/g, '');
// Made-up addresses of phone and Facebook sign-ups ("facebook_5dd3…") say nothing about the person.
const mailOf = (p: HomePerson) => (/^(facebook|phone)_/i.test(p.email ?? '') ? '' : lettersOf((p.email ?? '').split('@')[0]));
const EMAIL_START = 7;

/**
 * Why two linked accounts look like ONE person, in the team's words, or null. `sure` = the same name or a link only one
 * person has; not sure = the same first name, or emails that start the same. Only words for the warning: rejecting and
 * blocking keep their own, stricter rule (samePersonLinks). Pure.
 */
export const samePersonWhy = (me: HomePerson, other: HomePerson, via: string[]): { sure: boolean; why: string } | null => {
   const person = via.find((v) => PERSON_VIA.has(v));
   if (person) return { sure: true, why: person };
   if (sameHandset(via)) return { sure: true, why: 'same phone and same WhatsApp number' };
   const mine = nameParts(me.facebook_name, me.display_name);
   const theirs = nameParts(other.facebook_name, other.display_name);
   if (sameName(mine, theirs)) return { sure: true, why: 'same name' };
   const why: string[] = [];
   if ([...mine.firsts].some((f) => theirs.firsts.has(f))) why.push('same first name');
   const [a, b] = [mailOf(me), mailOf(other)];
   if (a.length >= EMAIL_START && a.slice(0, EMAIL_START) === b.slice(0, EMAIL_START)) why.push('emails start the same');
   return why.length ? { sure: false, why: why.join(', ') } : null;
};

const shownName = (p: HomePerson | undefined) => {
   const names = [...new Set([p?.display_name, p?.facebook_name].map((n) => n?.trim()).filter(Boolean))];
   return names.length ? ` (${names.map((n) => `“${n}”`).join(', Facebook ')})` : '';
};

/**
 * The ⚠️ the team gets instead of a hold: who, what matched, whether it looks like one person, the other account's
 * record, that nothing was stopped, and what to do. Pure.
 */
export const homeWarning = (
   me: HomePerson & { id: string },
   links: Array<HoldLink | NoPapersLink>,
   people: Map<string, HomePerson>,
   home: Household | null
): string => {
   const who = nameOf({ user_id: me.id, username: me.username });
   const reads = links.map((l) => ({ l, same: people.has(l.user_id) ? samePersonWhy(me, people.get(l.user_id) as HomePerson, l.via) : null }));
   const best = reads.some((r) => r.same?.sure) ? 'sure' : reads.some((r) => r.same) ? 'maybe' : 'other';
   const head = {
      sure: `⚠️ Second account? ${who} looks like the same person as another account`,
      maybe: `⚠️ Second account? ${who} may be the same person as another account`,
      other: `⚠️ Same home: ${who} shares a home with another account`
   }[best];
   const known = new Map((home?.links ?? []).map((l) => [l.user_id, l]));
   const blocks = reads.map(({ l, same }) => {
      const full = known.get(l.user_id);
      const record =
         'no_papers' in l
            ? 'turned down for sending no papers'
            : full
              ? householdRecord(full)
              : `${l.funded} loan${l.funded === 1 ? '' : 's'}, ${l.on_time} repaid on time${l.late ? `, ${l.late} late` : ''}${l.overdue ? ', PAST DUE' : ''}`;
      return [
         `Other account: ${nameOf(l)}${shownName(people.get(l.user_id))}`,
         `• Their record: ${record}`,
         `• What matched: ${l.via.join(', ')}`,
         `• Our read: ${
            same
               ? `${same.sure ? 'very likely' : 'maybe'} one person with two accounts (${same.why})`
               : people.has(l.user_id)
                 ? 'names are different, so probably family or a housemate'
                 : 'could not compare the names'
         }`
      ].join('\n');
   });
   return [
      head,
      '',
      `New account: ${who}${shownName(me)}`,
      ...blocks,
      '',
      'Nothing was stopped. They can carry on, and we told them nothing.',
      best === 'other' ? 'Nothing to do unless something looks off.' : 'If it is one person: ask them to use their first account.',
      `Look: https://moodeng.app/admin?user=${me.id}`
   ].join('\n');
};

/** Names and emails for the warning. Any failure: no names, and the warning says so. Never throws. */
const loadHomePeople = async (svc: SupabaseClient, ids: string[]): Promise<Map<string, HomePerson>> => {
   const { data, error } = await svc.from('users').select('id, username, display_name, facebook_name, email').in('id', ids);
   if (error) console.error('linked hold: names not read', error.message);
   return new Map(((data ?? []) as Array<HomePerson & { id: string }>).map((p) => [p.id, p]));
};

const whoOf = (u: { username?: string | null; display_name?: string | null; id: string }) => (u.username ? `@${u.username}` : (u.display_name ?? u.id.slice(0, 8)));

/**
 * Puts them on hold when a linked borrower is still new (see the top of the file). Returns what it did, or
 * null (nothing holds them, skipped, or already done). dry = only say what it would do. Never throws.
 */
export async function holdIfLinkedToNew(svc: SupabaseClient, userId: string, opts: { dry?: boolean } = {}): Promise<HoldResult | null> {
   try {
      const mode = holdModeOf(await setting(svc, 'linked_new_hold'));
      if (mode === 'off' && !opts.dry) return null;
      const [{ data: me }, { count: funded }, { data: mark }] = await Promise.all([
         svc.from('users').select(BORROWER_COLUMNS + ', user_role').eq('id', userId).maybeSingle(),
         svc.from('loans').select('id', { count: 'exact', head: true }).eq('borrower_user_id', userId).not('funded_at', 'is', null),
         svc.from('linked_account_alerts').select('user_id, hold_at, hold_observed_at, team_cleared_at, auto_rejected_at').eq('user_id', userId).maybeSingle()
      ]);
      const u = me as (BorrowerRow & { user_role?: string | null; is_test?: boolean | null }) | null;
      if (!u || u.is_test || u.user_role === 'lender' || funded) return null;
      if (u.loan_access_status === 'approved' || u.loan_access_status === 'rejected') return null;
      const m = mark as { hold_at?: string | null; hold_observed_at?: string | null; team_cleared_at?: string | null; auto_rejected_at?: string | null } | null;
      if (m?.hold_at || m?.team_cleared_at || m?.auto_rejected_at) return null;
      if (mode === 'observe' && m?.hold_observed_at && !opts.dry) return null;
      if (await isIdTrackUser(svc, userId)) return null;

      const links = await loadHoldLinks(svc, userId, strongLoansOf(await setting(svc, 'linked_hold_strong_loans')));
      // These can't be read while a new borrower holds them anyway: hold as always, just without this line.
      const noPapers = await loadNoPapersLinks(svc, userId).catch((err) => {
         if (!links.length) throw err;
         console.error('linked hold: no-papers links not read', userId, err instanceof Error ? err.message : err);
         return [] as NoPapersLink[];
      });
      if (!links.length && !noPapers.length) return null;
      const who = whoOf(u);
      const detail = [...links, ...noPapers];
      const lines = [...links.map(holdLine), ...noPapers.map(noPapersLine)];
      if (opts.dry) return { user: who, links: lines, done: 'would_hold' };

      const chat = await getAdminChatId(svc);
      const now = new Date().toISOString();
      const call = u.video_call_starts_at && Date.parse(u.video_call_starts_at) > Date.now() ? u.video_call_starts_at : null;
      if (mode === 'observe') {
         const [people, home] = await Promise.all([loadHomePeople(svc, [userId, ...detail.map((l) => l.user_id)]), loadHousehold(svc, userId)]);
         const mine = people.get(userId) ?? { username: u.username ?? null, display_name: u.display_name ?? null, facebook_name: null, email: null };
         await svc.from('linked_account_alerts').upsert({ user_id: userId, hold_observed_at: now, hold_detail: detail });
         if (chat)
            await sendTelegramMessage(chat, homeWarning({ ...mine, id: userId }, detail, people, home), { aboutUserIds: [userId] }).catch((err) =>
               console.error('linked hold: telegram failed', err)
            );
         return { user: who, links: lines, done: 'observed' };
      }

      await svc.from('linked_account_alerts').upsert({ user_id: userId, hold_at: now, hold_detail: detail });
      await notifyBorrower(svc, u, links.length ? 'linked_hold' : 'linked_hold_home');
      if (chat)
         await sendTelegramMessage(
            chat,
            [
               ...(links.length
                  ? [
                       `⏸️ On hold: ${who} — linked to someone who is still new:`,
                       ...lines.map((l) => `• ${l}`),
                       `They were told "one borrower per home, we'll message you". ${
                          noPapers.length
                             ? 'It does not lift on its own while someone in their home stays turned down for sending no papers.'
                             : 'Lifted on its own once that borrower has a strong record.'
                       }`
                    ]
                  : [
                       `⏸️ On hold: ${who}. Same home as ${noPapers.map(nameOf).join(', ')}, who ${noPapers.length === 1 ? 'was' : 'were'} turned down for sending no papers.`,
                       ...noPapers.map((a) => `• Linked to ${nameOf(a)}: ${a.via.join(', ')}`),
                       'They were told one borrower per home. This does not lift on its own.'
                    ]),
               ...(call ? [`⚠️ They already have a call booked (${call}) — it was NOT cancelled, your call.`] : []),
               noPapers.length
                  ? `Your call: /reopen @${u.username ?? userId} to let them continue, or reject: https://moodeng.app/admin?user=${userId}`
                  : `Let them go now: /reopen @${u.username ?? userId}`
            ].join('\n')
         ).catch((err) => console.error('linked hold: telegram failed', err));
      return { user: who, links: lines, done: 'held' };
   } catch (err) {
      console.error('linked hold: failed', userId, err instanceof Error ? err.message : err);
      return null;
   }
}

/**
 * People on hold whose linked borrowers are now all strong → let go and told to book their call. A linked
 * borrower who went bad (rejected, overdue 3+ days…) keeps the hold: that's for the team. Never throws.
 */
export async function releaseLinkedHolds(svc: SupabaseClient, opts: { dry?: boolean } = {}) {
   const out: Array<{ user: string; released: boolean; still: string[] }> = [];
   try {
      const { data: rows } = await svc
         .from('linked_account_alerts')
         .select('user_id, hold_detail')
         .not('hold_at', 'is', null)
         .is('hold_released_at', null)
         .limit(200);
      if (!rows?.length) return out;
      const strong = strongLoansOf(await setting(svc, 'linked_hold_strong_loans'));
      // Warning only: a borrower who is still new holds nobody any more. A bad link still does: that one is the team's.
      const holds = holdModeOf(await setting(svc, 'linked_new_hold')) === 'hold';
      const chat = opts.dry ? null : await getAdminChatId(svc);
      for (const { user_id, hold_detail } of rows as Array<{ user_id: string; hold_detail?: unknown }>) {
         const [holding, { data: linked, error: linkedError }, { data: me }] = await Promise.all([
            holds ? loadHoldLinks(svc, user_id, strong) : Promise.resolve([] as HoldLink[]),
            svc.rpc('linked_accounts', { p_user: user_id }),
            svc.from('users').select(BORROWER_COLUMNS).eq('id', user_id).maybeSingle()
         ]);
         // Nobody is let go on a lookup that failed.
         if (linkedError) {
            console.error('linked hold: links not read, still on hold', user_id, linkedError.message);
            continue;
         }
         const badLinks = ((Array.isArray(linked) ? linked : []) as Array<{ bad?: boolean }>).filter((a) => a.bad);
         const u = me as BorrowerRow | null;
         if (!u) continue;
         const who = whoOf(u);
         // Approved or rejected by the team in the meantime: the hold has nothing left to do.
         const decided = u.loan_access_status === 'approved' || u.loan_access_status === 'rejected';
         const free = decided || (!holding.length && !badLinks.length);
         out.push({ user: who, released: free, still: holding.map(holdLine) });
         if (!free || opts.dry) continue;
         await svc.from('linked_account_alerts').update({ hold_released_at: new Date().toISOString() }).eq('user_id', user_id);
         if (decided) continue;
         // Warning only: usually their own second account, so it opens quietly instead of inviting a second application.
         if (holds) await notifyBorrower(svc, u, 'linked_hold_released');
         if (chat)
            await sendTelegramMessage(
               chat,
               holds
                  ? `▶️ Hold lifted on its own: ${who} — ${
                       holdKindOf(hold_detail) === 'home'
                          ? 'nobody they are linked to is turned down for sending no papers any more'
                          : "everyone they're linked to now has a strong record"
                    }. They were told to book their call.`
                  : `▶️ Hold lifted: ${who} — sharing a home is only a warning now. We told them nothing.`
            ).catch(() => undefined);
      }
   } catch (err) {
      console.error('linked hold: release sweep failed', err instanceof Error ? err.message : err);
   }
   return out;
}
