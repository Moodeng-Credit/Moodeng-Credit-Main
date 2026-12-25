// "Who is this?" (switch money_goes_ask, off by default): the dashboard card that asks an approved borrower who a
// big recipient on their own money history is. One question at a time, the real amount, name and count filled in,
// one tap to answer. The server (public.money_goes_asks) lists the questions; the team's scorecard worked them out.
//
// The answer is what they SAID: the team sees it, and nothing reads it for a decision. No meter, count or bar here
// (owner decision 2026-12-07 for the dashboard's evidence cards).
//
// Pure: no I/O, no clock, no browser.

export type WhoLanguage = 'en' | 'fil';
type Text = { en: string; fil: string };
const t = (en: string, fil: string): Text => ({ en, fil });

export const WHO_ANSWERS = ['own', 'family', 'partner', 'rent', 'loan', 'business', 'other'] as const;
export type WhoAnswer = (typeof WHO_ANSWERS)[number];
export type WhoKind = 'person' | 'account';

export type WhoAsk = { key: string; kind: WhoKind; label: string; php: number; times: number };
export type WhoFacts = { on: boolean; asks: WhoAsk[] };
export const WHO_OFF: WhoFacts = Object.freeze({ on: false, asks: [] }) as WhoFacts;

/** The server's answer → facts. Anything unexpected = off (nothing shown); a malformed ask is dropped. */
export function parseWhoFacts(raw: unknown): WhoFacts {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return WHO_OFF;
   const r = raw as Record<string, unknown>;
   if (r.on !== true) return WHO_OFF;
   const asks: WhoAsk[] = [];
   for (const item of Array.isArray(r.asks) ? r.asks : []) {
      const a = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const php = typeof a.php === 'number' ? a.php : Number(a.php);
      const times = typeof a.times === 'number' ? a.times : Number(a.times);
      if (typeof a.key !== 'string' || !a.key || typeof a.label !== 'string' || !a.label.trim()) continue;
      if (a.kind !== 'person' && a.kind !== 'account') continue;
      if (!Number.isFinite(php) || php <= 0) continue;
      asks.push({
         key: a.key,
         kind: a.kind,
         label: a.label.trim(),
         php,
         times: Number.isFinite(times) && times >= 1 ? Math.round(times) : 1
      });
   }
   return { on: true, asks: asks.slice(0, 3) };
}

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-PH')}`;

// FIL: native check (every Filipino line in this file)
export const WHO_COPY = {
   section: t('One quick question', 'Isang mabilis na tanong'),
   lock: t('Only our team sees your answer.', 'Ang team lang namin ang makakakita ng sagot mo.'),
   notNow: t('Not now', 'Hindi muna'),
   thanks: t('Thank you!', 'Salamat!'),
   why: t(
      'Your history shows money going out. Only you know who it goes to.',
      'Makikita sa history mo ang perang lumalabas. Ikaw lang ang nakakaalam kung kanino ito napupunta.'
   )
} as const;

/** "You sent **₱6,500** to **0918 ••• 4444** in 4 payments. Who is this?" (the starred words are shown bold). */
export function whoQuestion(a: WhoAsk, lang: WhoLanguage): string {
   const amount = peso(a.php);
   const many = a.times > 1;
   if (lang === 'fil') {
      const count = many ? ` sa ${a.times} bayad` : '';
      return a.kind === 'account'
         ? `Nagpadala ka ng **${amount}** sa isang **${a.label}**${count}. Kanino ang account na ito?`
         : `Nagpadala ka ng **${amount}** kay **${a.label}**${count}. Sino ito?`;
   }
   const count = many ? ` in ${a.times} payments` : '';
   return a.kind === 'account'
      ? `You sent **${amount}** to a **${a.label}**${count}. Whose account is it?`
      : `You sent **${amount}** to **${a.label}**${count}. Who is this?`;
}

const OPTION: Record<WhoAnswer, { person: Text; account: Text }> = {
   own: { person: t('Me (my other number)', 'Ako (iba kong number)'), account: t('Mine', 'Sa akin') },
   family: { person: t('Family', 'Pamilya'), account: t('Family', 'Pamilya') },
   partner: { person: t('My partner', 'Partner ko'), account: t('My partner', 'Partner ko') },
   rent: { person: t('Rent or landlord', 'Upa o landlord'), account: t('Rent or landlord', 'Upa o landlord') },
   loan: { person: t('Paying a loan', 'Bayad sa utang'), account: t('Paying a loan', 'Bayad sa utang') },
   business: { person: t('Work or business', 'Trabaho o negosyo'), account: t('Work or business', 'Trabaho o negosyo') },
   other: { person: t('Someone else', 'Ibang tao'), account: t('Someone else', 'Ibang tao') }
};

/** The taps for one question, in a fixed order. */
export const whoOptions = (kind: WhoKind, lang: WhoLanguage): Array<{ id: WhoAnswer; label: string }> =>
   WHO_ANSWERS.map((id) => ({ id, label: OPTION[id][kind][lang] }));

/** The team's word for an answer (the scorecard). */
export const WHO_SAID: Record<WhoAnswer, string> = {
   own: 'their own',
   family: 'family',
   partner: 'their partner',
   rent: 'rent or landlord',
   loan: 'paying a loan',
   business: 'work or business',
   other: 'someone else'
};
export const isWhoAnswer = (v: unknown): v is WhoAnswer => typeof v === 'string' && (WHO_ANSWERS as readonly string[]).includes(v);

/** The question on screen: the first ask not answered or put off in this visit; null = nothing to ask. */
export const nextAsk = (facts: WhoFacts, gone: readonly string[]): WhoAsk | null =>
   facts.on ? (facts.asks.find((a) => !gone.includes(a.key)) ?? null) : null;
