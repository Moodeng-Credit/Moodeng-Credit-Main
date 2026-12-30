// One short card for the team's posts, shown the same way in Discord and Telegram (Emma 2026-12-16: the posts were
// unreadable, not clickable, and "look like AI hallucinations"). The rules:
//   - what to look at first, a few labelled facts, then buttons. No paragraphs.
//   - facts come from the paper, their own answers or a check in code. An AI's opinion is never written as a fact:
//     it goes under its own "may be wrong" heading, or stays on the admin page.
// Everything else (every answer, the AI's notes, the score's parts) is one tap away on the admin page. Pure.
import { type DiscordEmbed, type DiscordPayload, linkButtonRow } from './discord.ts';

export type TeamCard = {
   title: string;
   /** The admin page: the title opens it on Discord. */
   url: string;
   tone: 'good' | 'check' | 'bad' | 'plain';
   facts: Array<{ label: string; value: string }>;
   checks: string[];
   /** What an AI thought it noticed, kept apart from the checks. */
   aiNotes?: string[];
   footer?: string | null;
   buttons: Array<{ text: string; url: string }>;
};

export const CHECK_HEADING = '👀 Look at this first';
export const AI_HEADING = '🤖 The AI also noticed (it can be wrong)';

const COLOR: Record<TeamCard['tone'], number> = { good: 0x57f287, check: 0xf39c12, bad: 0xe74c3c, plain: 0x6b55f7 };

/** One line, cut at a word. Pure. */
export const short = (text: string | null | undefined, max: number): string => {
   const t = (text ?? '').replace(/\s+/g, ' ').trim();
   if (t.length <= max) return t;
   const head = t.slice(0, max - 1);
   const at = head.lastIndexOf(' ');
   return `${(at > max * 0.6 ? head.slice(0, at) : head).replace(/[\s,;:.(·-]+$/, '')}…`;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ISO = /^\d{4}-\d{2}-\d{2}/;
const dayOf = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
/** "Nov 28 to Dec 7" (with the years when they differ), or null without two dates. Pure. */
export const dateRange = (from: string | null | undefined, to: string | null | undefined): string | null => {
   if (!from || !to || !ISO.test(from) || !ISO.test(to)) return null;
   const years = from.slice(0, 4) !== to.slice(0, 4);
   return from.slice(0, 10) === to.slice(0, 10)
      ? dayOf(from)
      : `${dayOf(from)}${years ? ` ${from.slice(0, 4)}` : ''} to ${dayOf(to)}${years ? ` ${to.slice(0, 4)}` : ''}`;
};

/** In the paper's own currency: "₱3,250", "QAR 1,200". Pure. */
export const money = (n: number, currency?: string | null): string => {
   const c = (currency ?? 'PHP').trim().toUpperCase() || 'PHP';
   return `${c === 'PHP' ? '₱' : `${c} `}${Math.round(n).toLocaleString('en-US')}`;
};

/** Typed text can't turn into bold, a hidden link or a heading on Discord. Pure. */
export const plainForDiscord = (text: string) => text.replace(/([\\*_~`|[\]<>])/g, '\\$1');

const body = (card: TeamCard, esc: (s: string) => string, bold: (s: string) => string, facts = card.facts) =>
   [
      card.checks.length ? [bold(CHECK_HEADING), ...card.checks.map((c) => `• ${esc(c)}`)].join('\n') : '',
      facts.map((f) => `${bold(`${f.label}:`)} ${esc(f.value)}`).join('\n'),
      card.aiNotes?.length ? [bold(AI_HEADING), ...card.aiNotes.map((c) => `• ${esc(c)}`)].join('\n') : ''
   ].filter(Boolean);

/** A card that can't be built (odd saved data) still goes out, with its name and buttons: never no post at all. */
export const safeCard = (build: () => TeamCard, plain: Pick<TeamCard, 'title' | 'url' | 'buttons'>): TeamCard => {
   try {
      return build();
   } catch (err) {
      console.error('team card could not be built', err instanceof Error ? err.message : err);
      return { ...plain, tone: 'check', facts: [{ label: 'Details', value: 'could not be shown here. Open it with the button.' }], checks: [] };
   }
};

const MAX_FIELDS = 9;
// Up to this long, facts stand next to each other (three in a row); a longer one gets its own line.
const INLINE_VALUE = 40;
// Discord refuses an embed over 6,000 characters in all. The rest is left for the outcome stamped on it later.
const EMBED_ROOM = 4600;

/** The facts as Discord fields. Pure. */
export const factFields = (facts: TeamCard['facts']): NonNullable<DiscordEmbed['fields']> => {
   const values = facts.slice(0, MAX_FIELDS).map((f) => plainForDiscord(f.value).trim() || '—');
   const max = values.reduce((sum, v) => sum + Math.min(v.length, 1024), 0) > 2700 ? 300 : 1024;
   return values.map((value, i) => ({
      name: short(facts[i].label, 100) || '—',
      value: value.length > max ? `${value.slice(0, max - 1)}…` : value,
      inline: facts[i].value.length <= INLINE_VALUE
   }));
};

/** What to look at first on top, the facts as fields under it. A tenth fact and on stay in the text. */
export const toDiscord = (card: TeamCard): DiscordPayload => {
   const title = short(card.title, 200);
   const footer = card.footer ? short(card.footer, 300) : '';
   const fields = factFields(card.facts);
   const used = title.length + footer.length + fields.reduce((sum, f) => sum + f.name.length + f.value.length, 0);
   const description = body(card, plainForDiscord, (s) => `**${s}**`, card.facts.slice(MAX_FIELDS))
      .join('\n\n')
      .slice(0, Math.min(4000, EMBED_ROOM - used));
   return {
      embeds: [
         {
            title,
            url: card.url,
            ...(description ? { description } : {}),
            color: COLOR[card.tone],
            ...(fields.length ? { fields } : {}),
            ...(footer ? { footer: { text: footer } } : {})
         }
      ],
      components: linkButtonRow(card.buttons)
   };
};

/** Plain text (the team's Telegram posts have no formatting); the buttons are the caller's keyboard. */
export const toTelegram = (card: TeamCard): string =>
   [card.title, ...body(card, (s) => s, (s) => s), card.footer ?? ''].filter(Boolean).join('\n\n');
