// Every team Telegram post that names a borrower also shows their Facebook name (George 2026-11-21,
// after a "Couldn't reach" alert for someone whose Facebook name was nothing like their real name),
// so the team can find the chat: search that name in the Page inbox. Done once, inside
// callTelegramApi, so every team alert gets it without each sender remembering: the borrower is
// found by the @username or email already in the text (exactly one account, or nothing), or passed
// explicitly as aboutUserIds when the text has neither.
//
// The line used to end with a link to the person's chat in SendPulse. SendPulse's Messenger bot was
// removed on 2026-12-29, so that link is dead, and the Page inbox has no address for one person's
// chat that can be built from what we store. Tried in the inbox that day: with the id our Page knows
// the person by, selected_item_id answers "Something went wrong"; the inbox's own address carries
// another, shorter id of the person, which Meta never gives our app. So: the name, and the words to
// search it.
//
// Only team chats (telegram_bot_settings *_chat_id, minus the lender group) — never a borrower's own
// chat or the lender group. Never blocks a post: any failure sends the text unchanged.

export type FacebookPerson = {
   id: string;
   username?: string | null;
   telegram_username?: string | null;
   email?: string | null;
   facebook_name?: string | null;
   facebook_profile_url?: string | null;
   /** Set once they linked Messenger. Only says "there is a chat": it is not an id the Page inbox opens. */
   messenger_psid?: string | null;
};

const MAX_TEXT = 4096;
const MARK = '👤 Facebook';
const MAX_MENTIONS = 10;

/** Their own Facebook profile, when someone saved it (rare). Never a chat link: see the top of this file. Pure. */
export const facebookLink = (p: FacebookPerson): string | null => p.facebook_profile_url?.trim() || null;

/**
 * "👤 Facebook: <name> — search this name in the Page inbox", labelled with @username when the post
 * names several people. The profile link stands in for the words when we have one. Pure.
 */
export const facebookLine = (p: FacebookPerson, labelled = false): string | null => {
   const name = p.facebook_name?.trim() || null;
   const profile = facebookLink(p);
   const linked = Boolean(p.messenger_psid?.trim());
   if (!name && !profile && !linked) return null;
   const who = labelled && p.username ? ` (@${p.username})` : '';
   const how =
      profile ??
      (!linked ? 'no Messenger chat yet' : name ? 'search this name in the Page inbox' : 'find them in the Page inbox by their own name');
   return `${MARK}${who}: ${name ?? 'name not saved'} — ${how}`;
};

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// A username as the app makes it: letters, digits, _ . + and -. Sign-up builds "<start of the
// email>-<6 characters>" (deriveUsername in authSlice.ts), a phone sign-up "moodeng-<6 characters>".
// Telegram's own are letters, digits and _. Up to 64: the longest on live is 46.
const HANDLE = /(?<![\w.@])@([A-Za-z0-9_][A-Za-z0-9_.+-]{2,63})/g;
// A full stop, dash or plus at the very end closes the sentence, it is not part of the name.
const TAIL = /[.+-]+$/;

/**
 * @handles not glued to a word and emails, lowercased, in order of appearance. An email is never a
 * handle (emails are taken out first, so "ana-@example.com" does not leave "@example.com"). Pure.
 */
export const mentionsIn = (text: string) => {
   const emails = [...new Set([...text.matchAll(EMAIL)].map((m) => m[0].toLowerCase()))];
   const handles = [
      ...new Set(
         [...text.replace(EMAIL, ' ').matchAll(HANDLE)].map((m) => m[1].replace(TAIL, '').toLowerCase()).filter((h) => h.length >= 3)
      )
   ];
   return { handles, emails };
};

/**
 * A handle, then what is left when a "-word" or "+word" glued to its end is cut off, longest first:
 * "ana-4f9a2c-paid" → ana-4f9a2c-paid, ana-4f9a2c, ana. The accounts decide which one was meant
 * (pickPeople), so "@ana-paid" still finds ana and "@ana-4f9a2c" is never read as ana. Pure.
 */
export const handleForms = (handle: string): string[] => {
   const forms = [handle];
   for (let cut = handle.length - 1; cut >= 3 && forms.length < 3; cut -= 1) {
      if (handle[cut] !== '-' && handle[cut] !== '+') continue;
      const form = handle.slice(0, cut).replace(TAIL, '');
      if (form.length >= 3 && !forms.includes(form)) forms.push(form);
   }
   return forms;
};

/** What a text is looked up by: its first handles and emails (the same ones for the lookup and the pick). Pure. */
const firstMentions = (text: string) => {
   const { handles, emails } = mentionsIn(text);
   return { handles: handles.slice(0, MAX_MENTIONS), emails: emails.slice(0, MAX_MENTIONS) };
};

const norm = (v: string | null | undefined) => (v ?? '').trim().replace(/^@/, '').toLowerCase();

/**
 * Which accounts the text is about: explicit ids first, then each handle/email that fits exactly one
 * account. A handle is tried whole first; only when no account has it, without its glued tail. Two
 * accounts with the same handle → nobody (a wrong Facebook is worse than none). Pure.
 */
export const pickPeople = (text: string, people: FacebookPerson[], aboutUserIds: string[] = []): FacebookPerson[] => {
   const { handles, emails } = firstMentions(text);
   const out: FacebookPerson[] = [];
   const add = (p?: FacebookPerson) => p && !out.some((o) => o.id === p.id) && out.push(p);
   for (const id of aboutUserIds) add(people.find((p) => p.id === id));
   for (const h of handles) {
      for (const form of handleForms(h)) {
         const hits = people.filter((p) => norm(p.username) === form || norm(p.telegram_username) === form);
         if (hits.length === 1) add(hits[0]);
         if (hits.length) break;
      }
   }
   for (const e of emails) {
      const hits = people.filter((p) => norm(p.email) === e);
      if (hits.length === 1) add(hits[0]);
   }
   return out;
};

/** The text with a Facebook line per person (skipping anyone whose line or profile link is already in it), kept under Telegram's limit. Pure. */
export const addFacebookLines = (text: string, people: FacebookPerson[]): string => {
   const labelled = people.length > 1;
   const lines: string[] = [];
   for (const p of people) {
      const link = facebookLink(p);
      if (link && text.includes(link)) continue;
      const line = facebookLine(p, labelled);
      if (line && !text.includes(line)) lines.push(line);
   }
   while (lines.length && text.length + 2 + lines.join('\n').length > MAX_TEXT) lines.pop();
   return lines.length ? `${text}\n\n${lines.join('\n')}` : text;
};

// ---- Lookups (REST, so telegram.ts stays free of supabase-js) -------------------------------------

const rest = async <T>(path: string): Promise<T | null> => {
   const url = Deno.env.get('SUPABASE_URL');
   const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
   if (!url || !key) return null;
   const res = await fetch(`${url}/rest/v1/${path}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(3000)
   });
   return res.ok ? ((await res.json()) as T) : null;
};

const NOT_TEAM = new Set(['lender_group_chat_id']);
let teamChats: { ids: Set<string>; at: number } | null = null;

const teamChatIds = async (): Promise<Set<string>> => {
   if (teamChats && Date.now() - teamChats.at < 5 * 60_000) return teamChats.ids;
   const rows = (await rest<Array<{ key: string; value: unknown }>>('telegram_bot_settings?select=key,value&key=like.*_chat_id')) ?? [];
   const ids = new Set<string>();
   for (const r of rows) if (!NOT_TEAM.has(r.key) && r.value != null) ids.add(String(r.value).replace(/"/g, '').trim());
   for (const env of ['TEAM_TELEGRAM_CHAT_ID', 'TELEGRAM_TEAM_GROUP_CHAT_ID', 'FRAUD_ALERT_TELEGRAM_CHAT_ID']) {
      const v = Deno.env.get(env)?.trim();
      if (v) ids.add(v);
   }
   ids.delete('');
   teamChats = { ids, at: Date.now() };
   return ids;
};

/** One of the team's own groups? Throws when the list can not be read and was never read before. */
export const isTeamChat = async (chatId: unknown): Promise<boolean> => (await teamChatIds()).has(String(chatId).trim());

const quote = (v: string) => `"${v.replace(/["\\]/g, '')}"`;

const lookUpPeople = async (handles: string[], emails: string[], ids: string[]): Promise<FacebookPerson[]> => {
   const ors = [
      // ilike so case doesn't matter; pickPeople re-checks exact equality (ilike treats _ as a wildcard).
      ...handles.flatMap((h) => [
         `username.ilike.${quote(h)}`,
         `telegram_username.ilike.${quote(h)}`,
         `telegram_username.ilike.${quote('@' + h)}`
      ]),
      ...emails.map((e) => `email.ilike.${quote(e)}`),
      ...(ids.length ? [`id.in.(${ids.map(quote).join(',')})`] : [])
   ];
   if (!ors.length) return [];
   const params = new URLSearchParams({
      select: 'id,username,telegram_username,email,facebook_name,facebook_profile_url,messenger_psid',
      or: `(${ors.join(',')})`,
      limit: '50'
   });
   return (await rest<FacebookPerson[]>(`users?${params}`)) ?? [];
};

/**
 * A team post as it will go out: the text (with Facebook lines) and who it's about, for the post log.
 * `about` = ids the sender passed; `mentioned` = people found by @username/email in the text (may
 * include team members — log_team_post drops those). Never throws; `team` false outside team chats.
 */
export type TeamPost = { text: string; team: boolean; about: string[]; mentioned: string[] };

export const teamPost = async (
   chatId: unknown,
   text: string,
   aboutUserIds: string[] = [],
   // ownNames: the post shows the Facebook names itself, so no lines are added.
   opts: { ownNames?: boolean } = {}
): Promise<TeamPost> => {
   const plain: TeamPost = { text, team: false, about: [], mentioned: [] };
   try {
      if (chatId == null || !text) return plain;
      if (!(await teamChatIds()).has(String(chatId).trim())) return plain;
      const { handles, emails } = firstMentions(text);
      if (!handles.length && !emails.length && !aboutUserIds.length) return { ...plain, team: true };
      const people = await lookUpPeople(handles.flatMap(handleForms), emails, aboutUserIds.slice(0, MAX_MENTIONS));
      const picked = pickPeople(text, people, aboutUserIds);
      return {
         text: opts.ownNames ? text : addFacebookLines(text, picked),
         team: true,
         about: aboutUserIds.filter((id) => picked.some((p) => p.id === id)),
         mentioned: picked.map((p) => p.id).filter((id) => !aboutUserIds.includes(id))
      };
   } catch (err) {
      console.warn('teamFacebook: skipped', err instanceof Error ? err.message : err);
      return plain;
   }
};

/** For callTelegramApi: the text to post in this chat. Never throws; unchanged outside team chats. */
export const withTeamFacebook = async (chatId: unknown, text: string, aboutUserIds: string[] = []): Promise<string> =>
   (await teamPost(chatId, text, aboutUserIds)).text;

/**
 * Saves a sent team post on the person's Admin page (public.log_team_post decides what's kept,
 * folded or skipped — see migration 20261125090000_team_post_log.sql). Never throws, never slows a
 * post by more than ~2.5s, and does nothing if the database function isn't there.
 */
export const logTeamPost = async (post: TeamPost, chatId: unknown, messageId: unknown, isEdit: boolean): Promise<void> => {
   try {
      if (!post.team || (!post.about.length && !post.mentioned.length)) return;
      const url = Deno.env.get('SUPABASE_URL');
      const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if (!url || !key) return;
      const res = await fetch(`${url}/rest/v1/rpc/log_team_post`, {
         method: 'POST',
         headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
         body: JSON.stringify({
            p_chat_id: String(chatId),
            p_message_id: typeof messageId === 'number' ? messageId : null,
            p_text: post.text,
            p_about: post.about,
            p_mentioned: post.mentioned,
            p_is_edit: isEdit
         }),
         signal: AbortSignal.timeout(2500)
      });
      if (!res.ok) console.warn('teamPostLog: not saved', res.status);
   } catch (err) {
      console.warn('teamPostLog: skipped', err instanceof Error ? err.message : err);
   }
};
