// Best-effort Discord webhook posting for team / admin alerts (bookings, loan requests, KYC).
//
// Routing: resolveDiscordWebhook tries the caller's preferred env keys first (e.g.
// DISCORD_BOOKINGS_WEBHOOK_URL, DISCORD_KYC_WEBHOOK_URL) and then falls back to the shared
// DISCORD_TEAM_WEBHOOK_URL. That means a single secret — DISCORD_TEAM_WEBHOOK_URL — makes every
// team alert appear in one channel out of the box, while a per-feed secret can still peel any one
// of them off into its own channel later without a code change.
//
// Every send is fire-and-forget and never throws: a failed ping must not break the flow that
// triggered it (a booking, a loan request, a KYC outcome all persist first).
//
// Posts about something whose state changes later (a loan request, a KYC review, a voucher claim)
// pass `ref`: the post is sent with ?wait=true and its message id saved in admin_message_refs, so
// stampDecisionCards (adminCards.ts) can edit it to show the outcome.
//
// Two things happen to every new post here, so no caller has to think about them:
//   - public.team_post_plan (the rules in public.team_post_rules, the same for Telegram) says if it rings, goes out
//     without a sound, or is not posted. No answer = posted as always.
//   - plain text (no embed, not remembered) becomes a card: title, colour, and its links as buttons (autoCard).

// The site's type check reads this file too, and it does not know Deno.
declare const Deno: { env: { get(name: string): string | undefined } };

// #logins is reserved for the login feed (record-session-ip posts there directly). A webhook is
// identified by its numeric id, so discord.com vs discordapp.com spellings compare equal.
const webhookId = (url: string | undefined | null): string | null =>
   url?.match(/\/webhooks\/(\d+)\//)?.[1] ?? null;

export type ResolvedDiscordWebhook = { key: string; url: string };

export const resolveDiscordWebhookWithKey = (...preferKeys: string[]): ResolvedDiscordWebhook | null => {
   const loginId = webhookId(Deno.env.get('DISCORD_LOGIN_WEBHOOK_URL'));
   for (const key of [...preferKeys, 'DISCORD_TEAM_WEBHOOK_URL']) {
      const val = Deno.env.get(key)?.trim();
      if (!val) continue;
      // Never let a team alert land in #logins, even if a secret was pasted with the wrong URL.
      if (loginId && webhookId(val) === loginId) continue;
      return { key, url: val };
   }
   return null;
};

export const resolveDiscordWebhook = (...preferKeys: string[]): string | null =>
   resolveDiscordWebhookWithKey(...preferKeys)?.url ?? null;

export type DiscordEmbed = {
   title?: string;
   description?: string;
   url?: string;
   color?: number;
   fields?: Array<{ name: string; value: string; inline?: boolean }>;
   timestamp?: string;
   footer?: { text: string };
};

// Link buttons under a post (a webhook can't have buttons that do something, only ones that open a page).
export type DiscordLinkButton = { text: string; url: string };
type DiscordButtonRow = { type: 1; components: Array<{ type: 2; style: 5; label: string; url: string }> };

export type DiscordPayload = { content?: string; embeds?: DiscordEmbed[]; components?: DiscordButtonRow[]; flags?: number };

/** Up to 5 link buttons as one row. Pure. */
export const linkButtonRow = (buttons: DiscordLinkButton[]): DiscordButtonRow[] =>
   buttons.length
      ? [{ type: 1, components: buttons.slice(0, 5).map((b) => ({ type: 2 as const, style: 5 as const, label: b.text.slice(0, 80), url: b.url })) }]
      : [];

/**
 * The same post without buttons: the links as a clickable line at the end of the first embed. Used when Discord
 * refuses or leaves out the buttons, so a post is never without its links. Pure.
 */
export const buttonsAsLinks = (payload: DiscordPayload): DiscordPayload => {
   const { components, ...rest } = payload;
   const links = (components ?? []).flatMap((row) => row.components.map((b) => `**[${b.label}](${b.url})**`)).join('  ·  ');
   if (!links) return rest;
   if (!rest.embeds?.length) return { ...rest, content: [rest.content, links].filter(Boolean).join('\n\n') };
   const [first, ...others] = rest.embeds;
   // A long text gives way to the links: over the limit Discord would refuse the whole post.
   const text = cut(first.description ?? '', Math.max(0, EMBED_DESCRIPTION_LIMIT - links.length - 2));
   return { ...rest, embeds: [{ ...first, description: [text, links].filter(Boolean).join('\n\n') }, ...others] };
};

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

// Where to remember a post: same kind / ref ids as the Telegram admin cards (adminCards.ts).
export type DiscordRef = { svc: SupabaseClient; kind: string; refId: string };

// `<webhook>/messages/<id>` and/or `?wait=true`, keeping any query the secret carries (thread_id).
export const discordWebhookUrl = (webhookUrl: string, opts: { messageId?: string; wait?: boolean; components?: boolean } = {}) => {
   const url = new URL(webhookUrl);
   if (opts.messageId) url.pathname = `${url.pathname.replace(/\/$/, '')}/messages/${opts.messageId}`;
   if (opts.wait) url.searchParams.set('wait', 'true');
   // Without this Discord silently leaves out a webhook's buttons.
   if (opts.components) url.searchParams.set('with_components', 'true');
   return url.toString();
};

// Alerts often quote user-typed text (a borrower's reason, a name). Never let that text ping
// anyone — "@everyone" in a loan reason must stay inert.
const NO_MENTIONS = { allowed_mentions: { parse: [] as string[] } };

// ---- Loud, silent or not at all ----------------------------------------------------------------

/** Discord's message flag for "no notification": the post is there, nobody's phone rings. */
export const SILENT_FLAG = 4096;

/** The flags with "no notification" added, keeping the ones already set. Pure. */
export const withSilentFlag = (flags?: number): number => (flags ?? 0) | SILENT_FLAG;

/** 'DISCORD_KYC_WEBHOOK_URL' → 'KYC': the channel's name in team_post_rules ('discord:KYC'). Pure. */
export const discordKeyName = (key: string): string => key.match(/^DISCORD_(.+)_WEBHOOK_URL$/)?.[1] ?? key;

/** What the rules look at: the first embed's title, else the first line of the text. Pure. */
export const discordHeadline = (payload: DiscordPayload): string =>
   payload.embeds?.[0]?.title?.trim() || (payload.content ?? '').trim().split('\n')[0].trim();

/** Something to press that is not just a link, or a post that is edited later. Pure. */
export const needsToExist = (payload: DiscordPayload, remembered: boolean): boolean =>
   remembered || (payload.components ?? []).some((row) => row.components.some((b) => (b.style as number) !== 5));

export type PostPlan = { send: boolean; silent: boolean };
const AS_ALWAYS: PostPlan = { send: true, silent: false };

/** team_post_plan's answer; anything but a clear "on" = post as always. Pure. */
export const readPostPlan = (data: unknown): PostPlan => {
   const plan = data as { on?: unknown; send?: unknown; silent?: unknown } | null;
   return plan?.on === true ? { send: plan.send !== false, silent: plan.silent === true } : AS_ALWAYS;
};

// Never throws and never waits longer than 2 seconds: a post must not depend on this.
const planPost = async (webhookKey: string, payload: DiscordPayload, remembered: boolean): Promise<PostPlan> => {
   const url = Deno.env.get('SUPABASE_URL')?.trim();
   const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
   const headline = discordHeadline(payload);
   if (!url || !serviceKey || !headline) return AS_ALWAYS;
   try {
      const res = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/team_post_plan`, {
         method: 'POST',
         headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
         body: JSON.stringify({
            p_chat_id: `discord:${discordKeyName(webhookKey)}`,
            p_text: headline,
            p_has_action_buttons: needsToExist(payload, remembered)
         }),
         signal: AbortSignal.timeout(2000)
      });
      return res.ok ? readPostPlan(await res.json()) : AS_ALWAYS;
   } catch {
      return AS_ALWAYS;
   }
};

// ---- Plain text as a card ----------------------------------------------------------------------

const AUTO_TITLE_LIMIT = 200;
const AUTO_DESCRIPTION_LIMIT = 4000;
const BUTTON_URL_LIMIT = 512;
const MAX_BUTTONS = 5;

const LABELLED_LINK = /^((?:\p{Extended_Pictographic}\uFE0F?\s*)?(Open in admin|Call sheet|Join|Zoom)):\s*<?(https?:\/\/[^\s<>]+)>?$/iu;
const BARE_LINK = /^<?(https?:\/\/[^\s<>]+)>?$/i;
const CALL_HOSTS = /(^|\.)(zoom\.us|meet\.google\.com|cal\.com)$/;

const parseUrl = (url: string): URL | null => {
   try {
      return new URL(url);
   } catch {
      return null;
   }
};
const isOurs = (url: URL) => url.protocol === 'https:' && /(^|\.)moodeng\.app$/.test(url.hostname);
const isAdminPage = (url: URL) => isOurs(url) && /^\/admin(\/|$)/.test(url.pathname);

/**
 * A line that is only a link → its button, else null. People's own words are in these posts too, so "Open in admin" and
 * "Call sheet" only count on our own site, and a button to a site we don't know says which one. Pure.
 */
export const linkLineButton = (line: string): DiscordLinkButton | null => {
   const text = line.trim();
   const labelled = text.match(LABELLED_LINK);
   const raw = labelled?.[3] ?? text.match(BARE_LINK)?.[1];
   const url = raw && raw.length <= BUTTON_URL_LIMIT ? parseUrl(raw) : null;
   if (!raw || !url) return null;
   if (!labelled) return { text: isAdminPage(url) ? '👤 Open in admin' : isOurs(url) ? 'Open in Moodeng' : `Open ${url.hostname}`, url: raw };
   if (/^(join|zoom)$/i.test(labelled[2])) {
      return { text: isOurs(url) || CALL_HOSTS.test(url.hostname) ? labelled[1] : `${labelled[1]} (${url.hostname})`, url: raw };
   }
   return isOurs(url) ? { text: labelled[1], url: raw } : null;
};

/**
 * A plain text post as a card: the first line is the title (coloured by its icon), the rest the description, and lines
 * that are only a link become buttons. Nothing is lost: what doesn't fit in the title goes on in the description, and a
 * link in the first line is repeated there (a title can't be tapped in parts). Posts with an embed stay as they are.
 * The content goes away: these posts never ping anyone (NO_MENTIONS), so there is no mention to keep. Pure.
 */
export const autoCard = (payload: DiscordPayload): DiscordPayload => {
   const content = payload.content?.trim();
   if (!content || payload.embeds?.length || payload.components?.length) return payload;
   const [head, ...rest] = content.split('\n');
   const first = head.trim();

   const buttons: DiscordLinkButton[] = [];
   const kept = rest.filter((line) => {
      const button = buttons.length < MAX_BUTTONS ? linkLineButton(line) : null;
      if (button) buttons.push(button);
      return !button;
   });

   let title = first;
   let more = /https?:\/\//i.test(first) ? first : '';
   if (first.length > AUTO_TITLE_LIMIT) {
      const room = first.slice(0, AUTO_TITLE_LIMIT - 1);
      const space = room.lastIndexOf(' ');
      // Not in the middle of a word, nor of an emoji.
      const at = space > AUTO_TITLE_LIMIT / 2 ? space : /[\uD800-\uDBFF]$/.test(room) ? room.length - 1 : room.length;
      title = `${first.slice(0, at)}…`;
      more ||= `…${first.slice(at).trim()}`;
   }
   const description = cut([more, kept.join('\n').trim()].filter(Boolean).join('\n'), AUTO_DESCRIPTION_LIMIT);
   const admin = [...content.matchAll(/https:\/\/[^\s<>()]+/gi)]
      .map((m) => m[0].replace(/[.,;:!?]+$/, ''))
      .find((link) => {
         const url = parseUrl(link);
         return url !== null && isAdminPage(url);
      });
   return {
      ...(payload.flags ? { flags: payload.flags } : {}),
      embeds: [{ title, ...(description ? { description } : {}), ...(admin ? { url: admin } : {}), color: stampColor(first) }],
      ...(buttons.length ? { components: linkButtonRow(buttons) } : {})
   };
};

/** True = posted, or a rule says this kind is not posted (callers that try again on false must not). False = no webhook or a failed post. */
export const postDiscord = async (payload: DiscordPayload, opts: { prefer?: string[]; ref?: DiscordRef } = {}): Promise<boolean> => {
   const hook = resolveDiscordWebhookWithKey(...(opts.prefer ?? []));
   if (!hook) return false;
   const plan = await planPost(hook.key, payload, Boolean(opts.ref));
   // A remembered post is edited later, so it always goes out.
   if (!plan.send && !opts.ref) return true;
   const silent = plan.silent ? { flags: withSilentFlag(payload.flags) } : {};
   // A remembered one keeps its form: the saved copy is what gets stamped later (renderDiscordStamped).
   if (!opts.ref) payload = autoCard(payload);
   const send = (body: DiscordPayload, buttons: boolean) =>
      fetch(opts.ref || buttons ? discordWebhookUrl(hook.url, { wait: true, components: buttons }) : hook.url, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ ...body, ...silent, ...NO_MENTIONS })
      });
   try {
      const withButtons = Boolean(payload.components?.length);
      let res = await send(payload, withButtons);
      if (withButtons) {
         // 400 = it refused the buttons: post again with the links in the text. Any other error is not about them.
         if (res.status === 400) {
            console.error('[discord] buttons refused, posting links instead', (await res.text().catch(() => '')).slice(0, 200));
            payload = buttonsAsLinks(payload);
            res = await send(payload, false);
         } else if (res.ok) {
            const message = (await res.clone().json().catch(() => null)) as { id?: string; components?: unknown[] } | null;
            // Posted, but the buttons were left out: put the links in the text.
            if (message?.id && !message.components?.length) {
               payload = buttonsAsLinks(payload);
               await editDiscordMessage(hook.key, String(message.id), payload);
            }
         }
      }
      if (!res.ok) {
         console.error(`[discord] webhook responded ${res.status}`);
         return false;
      }
      if (opts.ref) await rememberDiscordMessage(opts.ref, hook.key, payload, res);
      return true;
   } catch (err) {
      console.error('[discord] webhook post failed:', err instanceof Error ? err.message : err);
      return false;
   }
};

const rememberDiscordMessage = async (ref: DiscordRef, webhookKey: string, payload: DiscordPayload, res: Response) => {
   try {
      const message = (await res.json().catch(() => null)) as { id?: string } | null;
      if (!message?.id) {
         console.error('[discord] wait=true returned no message id — not remembered', ref.kind, ref.refId);
         return;
      }
      // Only the env key name is stored; the webhook URL (a secret) is resolved again when editing.
      const { error } = await ref.svc.from('admin_message_refs').insert({
         kind: ref.kind,
         ref_id: ref.refId,
         channel: 'discord',
         webhook_key: webhookKey,
         message_id: String(message.id),
         original_text: payload.content ?? null,
         original_payload: payload
      });
      if (error) console.error('[discord] remembering message failed', ref.kind, ref.refId, error.message);
   } catch (err) {
      console.error('[discord] remembering message failed', err instanceof Error ? err.message : err);
   }
};

/** Replace a remembered webhook message (PATCH /messages/<id>). Never throws. */
export const editDiscordMessage = async (webhookKey: string, messageId: string, payload: DiscordPayload): Promise<boolean> => {
   const url = Deno.env.get(webhookKey)?.trim();
   if (!url) {
      console.error('[discord] edit skipped: webhook env missing', webhookKey);
      return false;
   }
   try {
      const buttons = Boolean(payload.components?.length);
      const res = await fetch(discordWebhookUrl(url, { messageId, components: buttons }), {
         method: 'PATCH',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ content: payload.content ?? null, embeds: payload.embeds ?? [], ...(buttons ? { components: payload.components } : {}), ...NO_MENTIONS })
      });
      if (!res.ok) console.error(`[discord] edit responded ${res.status}`);
      return res.ok;
   } catch (err) {
      console.error('[discord] edit failed:', err instanceof Error ? err.message : err);
      return false;
   }
};

// ---- After-state rendering -------------------------------------------------------------------

export const DISCORD_CONTENT_LIMIT = 2000;
const EMBED_DESCRIPTION_LIMIT = 4096;
const TITLE_LIMIT = 256;
const FIELD_VALUE_LIMIT = 1024;

const cut = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1)}…`);

// Embed colour for a header or a plain post's first line, from its leading emoji: good news green, needs
// attention orange, bad red, closed / neutral grey, anything else purple.
export const stampColor = (header: string): number => {
   const h = header.trim();
   if (/^(✅|🟢|💸|💰|💵)/u.test(h)) return 0x57f287;
   if (/^(⚠|🟡|⏰|🔎|⏳)/u.test(h)) return 0xf39c12;
   if (/^(❌|🚫|🚨|🛑|🔴|🗑|⛔)/u.test(h)) return 0xe74c3c;
   if (/^(↩|⌛|ℹ)/u.test(h)) return 0x95a5a6;
   return 0x5865f2;
};

export type DiscordStamp = { header: string; detail?: string | null; footer: string };

/**
 * The edited message, always rendered from the ORIGINAL payload plus the latest stamp — so a loan
 * that goes funded → overdue → repaid shows one header, never a stack of them.
 * Embeds: the first embed's title gets the header as a prefix, its colour follows the header, and a
 * "Status" field carries "Decided by … · time" (the detail goes in a "Details" field).
 * Plain content: header (and detail) in bold on top, the footer line at the bottom, within 2000 chars.
 */
export const renderDiscordStamped = (original: DiscordPayload, stamp: DiscordStamp): DiscordPayload => {
   const header = stamp.header.trim();
   const detail = stamp.detail?.trim() || null;
   if (original.embeds?.length) {
      const [first, ...rest] = original.embeds;
      const fields = [...(first.fields ?? [])];
      if (detail) fields.push({ name: 'Details', value: cut(detail, FIELD_VALUE_LIMIT) });
      fields.push({ name: 'Status', value: cut(stamp.footer, FIELD_VALUE_LIMIT) });
      return {
         ...(original.content ? { content: original.content } : {}),
         ...(original.components?.length ? { components: original.components } : {}),
         embeds: [
            {
               ...first,
               title: cut(first.title ? `${header} · ${first.title}` : header, TITLE_LIMIT),
               color: stampColor(header),
               fields: fields.slice(-25)
            },
            ...rest
         ]
      };
   }
   const head = `**${[header, detail].filter(Boolean).join('\n')}**`;
   const foot = `_${stamp.footer}_`;
   const room = DISCORD_CONTENT_LIMIT - head.length - foot.length - 4;
   const body = room > 0 ? cut((original.content ?? '').trim(), room) : '';
   return { content: cut([head, body, foot].filter(Boolean).join('\n\n'), DISCORD_CONTENT_LIMIT) };
};

// ---- Mirroring a Telegram post -----------------------------------------------------------------

type MirrorButton = { text: string; url?: string; callback_data?: string; copy_text?: { text: string } };

/**
 * A Telegram message + its inline keyboard as Discord markdown: one line per button row, link
 * buttons as [label](<url>) (angle brackets stop link previews), copy buttons as the text itself,
 * callback buttons (✅ Send code …) left out — those only work in Telegram.
 */
export const telegramToDiscordContent = (text: string, keyboard: MirrorButton[][] = []) => {
   const rows = keyboard
      .map((row) =>
         row
            .map((button) => {
               if (button.url) return `[${button.text}](<${button.url}>)`;
               if (button.copy_text) return `📋 “${button.copy_text.text}”`;
               return null;
            })
            .filter(Boolean)
            .join(' · ')
      )
      .filter(Boolean);
   return rows.length ? `${text}\n\n${rows.join('\n')}` : text;
};

/** Split into ≤2000-character messages at line breaks (a single over-long line is cut). */
export const splitDiscordContent = (content: string, limit = DISCORD_CONTENT_LIMIT): string[] => {
   const chunks: string[] = [];
   let current = '';
   for (const line of content.split('\n')) {
      const piece = line.length > limit ? cut(line, limit) : line;
      if (current && current.length + 1 + piece.length > limit) {
         chunks.push(current);
         current = piece;
      } else {
         current = current ? `${current}\n${piece}` : piece;
      }
   }
   if (current) chunks.push(current);
   return chunks;
};

/** Post a Telegram message (and keyboard) to a Discord webhook. Never throws. */
export const mirrorToDiscord = async (webhookUrl: string | null | undefined, text: string, keyboard?: MirrorButton[][]): Promise<boolean> => {
   if (!webhookUrl) return false;
   try {
      for (const content of splitDiscordContent(telegramToDiscordContent(text, keyboard))) {
         const res = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            // flags 4 = no link previews.
            body: JSON.stringify({ content, flags: 4, ...NO_MENTIONS })
         });
         if (!res.ok) {
            console.error(`[discord] mirror responded ${res.status}`);
            return false;
         }
      }
      return true;
   } catch (err) {
      console.error('[discord] mirror failed', err instanceof Error ? err.message : err);
      return false;
   }
};
