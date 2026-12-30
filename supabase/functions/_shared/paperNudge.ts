// Papers people were asked for and never sent, where nobody reminds them (migration 20261225222000_paper_nudges).
// Two groups the proof guard does not cover, because no loan request is held for them:
//   link   an open proof link (moodeng.app/proof/<token>) the team or our system sent
//   draft  a loan form left at "Before you send" with a paper still missing
// public.paper_nudge_sweep() decides who is due (one a day and 3 in 7 days over every system that asks for papers, 08:00-21:00
// in Manila and where they are, never while a paper of theirs waits for us, never a closed account or one that cannot ask for
// a loan) and writes each reminder down before it goes out. This file only writes the words and sends them:
//   1st reminder   the first way that takes it: push → Messenger (only inside its 24 hours) → Telegram → email
//   2nd and 3rd    every way they have, because the first one did not work
// No SMS: our texts carry no link, and are only used for calls and sign-in codes. Nothing is removed, held, approved or
// turned down here, and the team gets no post: public.paper_nudges is the record (ways = '{}' means nobody was reached).
// Whoever has none of these ways is not picked at all; the dry look names them ("unreachable") for a person to write to.
// Rides on the proof guard's run: kyc-cross-check {"proof_guard": true} every 15 min. Dry look, sends and writes nothing,
// works with the switch off: {"paper_nudge": true} (dry unless "dry": false).
// SWITCH: telegram_bot_settings 'paper_nudge' = {"on": true}. No row = off.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { isPlaceholderEmail } from './placeholderEmail.ts';
import { emailHtml, senders, type Senders } from './proofGuard.ts';

export type NudgePaper = { label?: string | null; code?: string | null };
export type NudgeItem = {
   /** The row in paper_nudges. Null in a dry look. */
   id: string | null;
   user_id: string;
   kind: 'link' | 'draft';
   proof_id: string | null;
   token: string | null;
   /** 1, 2 or 3. */
   step: number;
   papers: NudgePaper[] | null;
   asked_at: string;
   opened: boolean;
   /** A link: when it closes. */
   until: string | null;
   reach?: { push?: boolean; messenger_open?: boolean; telegram?: boolean; email?: boolean } | null;
};

/** Due, but with no push, open Messenger, Telegram or real email. Only in a dry look. */
export type Unreachable = Pick<NudgeItem, 'user_id' | 'kind' | 'step' | 'papers' | 'asked_at' | 'opened'>;

export const LAST_STEP = 3;
const LINES = 4;
/** Back into the request they left, filled in from the server's copy (RequestBoard: ?continue=1, as the home card does). */
const FORM_URL = 'https://moodeng.app/request-board?continue=1';

/** Why a paper they sent did not count, in a few words. Codes with no entry (odd print, money) get no reason here: the app says it. */
const WHY: Record<string, string> = {
   short_history: 'we need the whole month',
   old_history: 'we need last month',
   half_month: 'we need both halves of the month',
   unreadable: 'the photo was not clear',
   cut_off: 'part of it was cut off',
   wrong_paper: 'what you sent was a different paper',
   locked_pdf: 'the PDF needs its password'
};

/** "• Payslips for the whole month (what you sent was a different paper)". Pure. */
export const paperLines = (papers: NudgePaper[] | null | undefined): string[] => {
   const named = (Array.isArray(papers) ? papers : [])
      .map((p) => ({ label: (p?.label ?? '').trim().replace(/[.]$/, ''), why: WHY[p?.code ?? ''] }))
      .filter((p) => p.label);
   const lines = named.slice(0, LINES).map((p) => `• ${p.label}${p.why ? ` (${p.why})` : ''}`);
   const more = named.length - lines.length;
   return more > 0 ? [...lines, `• and ${more} more`] : lines;
};

/** "Mar 15" in Manila. The date comes from the clock, never typed by hand. */
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });

/** What they are told. Null = nothing to name, so nothing goes out. Pure. */
export const nudgeText = (item: NudgeItem): { title: string; body: string; button: string; url: string } | null => {
   const lines = paperLines(item.papers);
   if (!lines.length) return null;
   const last = item.step >= LAST_STEP ? 'This is our last reminder.' : '';
   if (item.kind === 'draft') {
      return {
         title: 'Your request is not sent yet 📎',
         body: ['It is saved. Before it can go out we still need:', ...lines, 'Tap the button to add them.', last].filter(Boolean).join('\n'),
         button: 'Finish my request',
         url: FORM_URL
      };
   }
   if (!item.token) return null;
   const open = last && item.until ? `Your page stays open until ${day(item.until)}.` : '';
   return {
      title: item.opened ? 'We are still waiting for this 📎' : lines.length > 1 ? 'We need a few things from you 📎' : 'We need one thing from you 📎',
      body: ['We asked you for:', ...lines, 'Tap the button to send it. It takes about 2 minutes, no sign-in needed.', [last, open].filter(Boolean).join(' ')]
         .filter(Boolean)
         .join('\n'),
      button: 'Send my info',
      url: `https://moodeng.app/proof/${item.token}`
   };
};

type Person = {
   id: string;
   email: string | null;
   email_unsubscribed_at: string | null;
   chat_id: string | number | null;
   messenger_psid: string | null;
   notif_account_activity: boolean | null;
};

const emailOf = (p: Person | null): string | null => {
   const email = p?.email?.trim() ?? '';
   return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !isPlaceholderEmail(email) && !p?.email_unsubscribed_at ? email : null;
};

/** Sends one reminder. Returns the ways that took it. */
export const tellPerson = async (supabase: SupabaseClient, item: NudgeItem, person: Person | null, out: Senders): Promise<string[]> => {
   const msg = nudgeText(item);
   if (!msg) return [];
   const everyWay = item.step > 1;
   const ways: string[] = [];
   const attempt = async (name: string, run: () => Promise<boolean>) => {
      if (ways.length && !everyWay) return;
      try {
         if (await run()) ways.push(name);
      } catch (err) {
         console.error(`paper nudge ${name} failed`, err instanceof Error ? err.message : err);
      }
   };
   await attempt('push', async () => {
      const r = await out.push(supabase, item.user_id, () => ({ type: 'proof_request', title: msg.title, body: msg.body, url: msg.url, tag: `paper-nudge-${item.user_id}` }), {
         urgency: 'normal'
      });
      return r.sent > 0;
   });
   if (person?.messenger_psid) {
      // sendMessengerMessage sends nothing once their 24 hours are over
      await attempt('Messenger', async () => {
         const r = await out.messenger(person.messenger_psid, { text: `${msg.title}\n\n${msg.body}`, card: { title: msg.title, button: { title: msg.button, url: msg.url } }, label: 'paper_nudge' });
         return r.ok;
      });
   }
   if (person?.chat_id && person.notif_account_activity !== false) {
      await attempt('Telegram', async () => {
         await out.telegram(person.chat_id as string | number, `${msg.title}\n\n${msg.body}`, { inlineKeyboard: [[{ text: msg.button, url: msg.url }]] });
         return true;
      });
   }
   const email = emailOf(person);
   if (email) {
      await attempt('email', async () => {
         await out.email(email, msg.title, `${msg.body}\n\n${msg.button}: ${msg.url}\n\nThe Moodeng Credit team`, emailHtml(msg.title, msg.body, msg.url, msg.button));
         return true;
      });
   }
   return ways;
};

export const runPaperNudge = async (supabase: SupabaseClient, opts: { dry?: boolean } = {}, out: Senders = senders) => {
   const dry = opts.dry !== false;
   const { data, error } = await supabase.rpc('paper_nudge_sweep', { p_dry: dry });
   if (error) {
      console.error('paper nudge sweep failed', error.message);
      return { ok: false, error: error.message };
   }
   const res = (data ?? {}) as { on?: boolean; busy?: boolean; as_of?: string; items?: NudgeItem[]; unreachable?: Unreachable[] };
   const items = res.items ?? [];
   if (dry) {
      return {
         ok: true,
         dry: true,
         on: res.on === true,
         as_of: res.as_of ?? null,
         would: items.map((i) => ({ kind: i.kind, step: i.step, user: i.user_id, asked_at: i.asked_at, opened: i.opened, reach: i.reach ?? null, text: nudgeText(i) })),
         unreachable: (res.unreachable ?? []).map((i) => ({ kind: i.kind, step: i.step, user: i.user_id, asked_at: i.asked_at, opened: i.opened, papers: paperLines(i.papers) }))
      };
   }
   const done: Array<{ kind: string; step: number; user: string; ways: string[] }> = [];
   for (const item of items) {
      const { data: person } = await supabase
         .from('users')
         .select('id, email, email_unsubscribed_at, chat_id, messenger_psid, notif_account_activity')
         .eq('id', item.user_id)
         .maybeSingle();
      const ways = await tellPerson(supabase, item, person as Person | null, out);
      if (item.id) {
         const { error: saveError } = await supabase.from('paper_nudges').update({ ways }).eq('id', item.id);
         if (saveError) console.error('paper nudge: ways not saved', saveError.message);
      }
      console.log(`[paperNudge] ${item.kind} step ${item.step} → ${ways.join(', ') || 'nobody reached'}`);
      done.push({ kind: item.kind, step: item.step, user: item.user_id, ways });
   }
   return { ok: true, on: res.on === true, done };
};
