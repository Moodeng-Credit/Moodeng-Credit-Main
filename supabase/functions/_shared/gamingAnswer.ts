// "Do you play games, bet, or work as an agent for a betting site?" (George, 2026-12-26: "are you involved in gaming,
// gambling, or are you an AGENT for gambling websites. If yes, check if there is a lot of ins and outs, then ask what kind
// of agent"). Reads what they answered, holds it against the money in their history, and says what is still to ask.
//
//   plays games        → nothing. Gaming is not gambling.
//   bets               → the 🎰 line, as before (freetimeGambling.ts).
//   agent for a site   → a person decides, never a yes or a no by itself. Gray: they can still borrow when they don't bet
//                        themselves and their own pay covers the loan. What they did not say yet is asked first.
//   said no, but a lot → when the AI already holds them for money that does not fit, the question names this work too.
//
// The page builds the sentences below from taps (src/lib/gamingPick.ts; src/test/gamingPick.test.ts checks both).
// An answer typed in their own words is read by its words. Pure: no AI, no database.
import { BIG_MONEY_IN } from './moneyReason.ts';

export const GAMING_ID = 'gaming';

export type AgentSaid = {
   jobs: string[];
   site: string | null;
   earnsPhp: number | null;
   /** Where the players' money goes, in their words. */
   money: string | null;
   ownBets: 'never' | 'sometimes' | 'often' | null;
};
export type GamingSaid = { bets: string | null; agent: AgentSaid | null; other: string | null };

const AGENT =
   /I am an agent for a betting or casino site\. What I do: (.+?)\. Site: (.+?)\. I earn about ₱([\d,]+) a month\. Players[’'] money: (.+?)\. I bet there myself: (never|sometimes|often)\./;
const BETS = /I bet or play casino games, (.+?) a month\./;
const OTHER = /I earn extra from something else: (.+)$/s;
const TAPPED =
   /^(?:No$|I play games for fun\.|I bet or play casino games, |I am an agent for a betting or casino site\. What I do: |I earn extra from something else: )/;

/** An answer the page built from taps. Null = they typed it themselves. Pure. */
export const tappedGaming = (text: string | null | undefined): GamingSaid | null => {
   const t = (text ?? '').trim();
   if (!TAPPED.test(t)) return null;
   const a = AGENT.exec(t);
   return {
      bets: BETS.exec(t)?.[1] ?? null,
      agent: a
         ? {
              jobs: a[1].split(', '),
              site: a[2],
              earnsPhp: Number(a[3].replace(/,/g, '')),
              money: a[4],
              ownBets: a[5] as AgentSaid['ownBets']
           }
         : null,
      other: OTHER.exec(t)?.[1].trim() ?? null
   };
};

/** "Friends sign up using my link", "I invite players", "I load accounts": work for the site, not playing on it. */
const LINK =
   /\b(?:sign(?:ed|s|ing)?[\s-]?up|regist\w+|join\w*|daftar|mag-?sign)\b.{0,40}\b(?:link|code)\b|\b(?:my|referral|affiliate|invite|invitation)\s+(?:link|code)s?\b|\binvit(?:e|es|ing)\b.{0,30}\b(?:friends?|players?|people)\b|\breferrals?\b|\baffiliate\b|\b(?:link|code)\s+ko\b/i;
const LOADS =
   /\b(?:load(?:s|ing|er)?|top[\s-]?up|nagl?o-?load|cash(?:es|ing)?[\s-]?(?:in|out))\b.{0,40}\b(?:players?|customers?|accounts?|others?|bettors?)\b/i;
const AGENT_WORD = /\b(?:agent|ahente|agen|sub-?agent|master ?agent|kubrador)\b/i;
const NOT_THAT_AGENT =
   /\b(?:call ?cent(?:er|re)|customer|support|csr|bpo|real estate|insurance|travel|sales|booking|ticket(?:ing)?|field|service)\s+(?:\w+\s+)?agent\b/i;

/**
 * An agent in their own words. `betting` / `games` = the answer names one and does not deny it (freetimeGambling.ts):
 * a link or loading for players of a game that pays is this work too; the word "agent" alone needs betting next to it. Pure.
 */
export const typedAgent = (text: string, betting: boolean, games: boolean): AgentSaid | null => {
   const link = LINK.test(text);
   const loads = LOADS.test(text);
   const agent = AGENT_WORD.test(text) && !NOT_THAT_AGENT.test(text);
   if (!(betting ? link || loads || agent : games && (link || loads))) return null;
   return {
      jobs: [...(link ? ['friends sign up with their link'] : []), ...(loads ? ['loads or cashes out for players'] : [])],
      site: null,
      earnsPhp: null,
      money: null,
      ownBets: null
   };
};

// ---- The money in their history -------------------------------------------------------------------

/** What the history they sent shows (pre_screenings.intake_reads.gcash). `payPhp` = the money marked as pay. */
export type MoneySeen = { inPhp: number; payPhp: number; days: number; lines: number };
export const moneySeen = (reads: unknown): MoneySeen | null => {
   const g = ((reads as { gcash?: unknown } | null | undefined)?.gcash ?? null) as {
      currency?: unknown;
      history?: { money_in?: unknown; span_days?: unknown; lines?: unknown } | null;
      pay_rows?: unknown;
   } | null;
   const h = g?.history;
   const inPhp = Number(h?.money_in);
   if (!h || !(inPhp > 0) || (typeof g?.currency === 'string' && g.currency.toUpperCase() !== 'PHP')) return null;
   const rows = (Array.isArray(g?.pay_rows) ? g!.pay_rows : []) as Array<{ php?: unknown; n?: unknown }>;
   const pay = rows.reduce((s, r) => s + (r?.n === 1 ? Number(r.php) || 0 : 0), 0);
   return { inPhp, payPhp: Math.min(inPhp, pay), days: Math.max(1, Number(h.span_days) || 1), lines: Number(h.lines) || 0 };
};
// A few days are never blown up to a month.
const aMonth = (n: number, days: number) => (n * 30) / Math.max(28, days);
const notPay = (m: MoneySeen) => m.inPhp - m.payPhp;

/** Our own starting points, tried on the 37 histories we had on 2026-12-26. */
export const AGENT_MONEY_IN = 20_000;
export const AGENT_LINES = 30;
export const BUSY_LINES = 60;
/** Somebody who says they are an agent: is there other people's money going through this account? Pure. */
export const agentMoneyShows = (m: MoneySeen | null): boolean =>
   !!m && aMonth(notPay(m), m.days) >= AGENT_MONEY_IN && aMonth(m.lines, m.days) >= AGENT_LINES;
/** Somebody who said no: this much money in and out is not one person's pay. Pure. */
export const busyMoney = (m: MoneySeen | null): m is MoneySeen =>
   !!m && aMonth(notPay(m), m.days) >= BIG_MONEY_IN && aMonth(m.lines, m.days) >= BUSY_LINES;

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;

// ---- The team's line ------------------------------------------------------------------------------

/** What the team reads first. The part after it is on the card, in the held note and on the person's page. */
export const ANSWERS_FLAG = '🎰 Betting / game money in their answers: ';
const AGENT_START = `${ANSWERS_FLAG}agent for a betting site, they say so`;
const NOT_SAID = 'Not said yet: ';
const ANSWERED = 'They answered our questions about it: read them.';

/** What they did not say, in the team's words. Pure. */
export const agentMissing = (a: AgentSaid): string[] => [
   ...(a.jobs.length ? [] : ['what they do there']),
   ...(a.site ? [] : ['which site']),
   ...(a.earnsPhp == null ? ['how much they earn'] : []),
   ...(a.money ? [] : ['where the players’ money goes']),
   ...(a.ownBets ? [] : ['if they bet there themselves'])
];

export const agentFlag = (a: AgentSaid, m: MoneySeen | null): string => {
   const bits = [
      a.jobs.join(', '),
      a.site ? `site ${a.site}` : '',
      a.earnsPhp != null ? `earns about ${peso(a.earnsPhp)} a month` : '',
      a.money ? `players’ money: ${a.money}` : '',
      a.ownBets === 'never' ? 'says they never bet there' : a.ownBets ? `bets there themselves: ${a.ownBets}` : ''
   ].filter(Boolean);
   const seen = !m
      ? 'No history read to check it against.'
      : `History: ${peso(m.inPhp)} in over ${m.days} day${m.days === 1 ? '' : 's'}, ${peso(m.payPhp)} of it marked as pay, ${m.lines} lines. ${
           agentMoneyShows(m) ? 'That looks like an agent’s account.' : 'No players’ money to see there.'
        }`;
   const missing = agentMissing(a);
   const next = missing.length
      ? `${NOT_SAID}${missing.join(', ')}.`
      : a.ownBets === 'never'
        ? 'You decide: OK only if their own pay covers the loan without this money. Keep the first loan to $15.'
        : 'You decide: they bet there too, so look at it as betting.';
   return `${AGENT_START}${bits.length ? ` (${bits.join('; ')})` : ''}. ${seen} ${next}`;
};

export const isAgentFlag = (flag: string): boolean => flag.startsWith(AGENT_START);
/** They are an agent, and we have not asked everything yet: asked first, then a person decides (heldAsk.ts). Pure. */
export const isAgentOpen = (flag: string): boolean => isAgentFlag(flag) && flag.includes(NOT_SAID);
/** The same line once they answered: there is nothing left to ask, a person reads it. Pure. */
export const agentAnswered = (flag: string): string => (isAgentOpen(flag) ? `${flag.slice(0, flag.indexOf(NOT_SAID))}${ANSWERED}` : flag);

// ---- The questions --------------------------------------------------------------------------------

export type GamingAsk = { team: string; en: string; local: string };
const byMarket = (market: string | null | undefined, fil: string, id: string) => (market === 'ID' ? id : fil);

/** What is still to ask an agent, at most three questions. Nothing when they said it all. Pure. */
export const agentAsks = (a: AgentSaid, market?: string | null): GamingAsk[] => {
   const missing = agentMissing(a);
   const out: GamingAsk[] = [];
   // FIL + ID: native check
   if (!a.jobs.length || !a.site)
      out.push({
         team: '🎰 Agent: what kind, and which site',
         en: 'You told us you earn from a gaming or betting site. What do you do there: do friends sign up with your link, do you load accounts for players, or do you cash out for them? Please also write the name of the site.',
         local: byMarket(
            market,
            'Sabi mo kumikita ka sa isang gaming o betting site. Ano ang ginagawa mo roon: nagsa-sign up ba ang mga kaibigan mo gamit ang link mo, naglo-load ka ba ng account ng mga player, o nagka-cash out ka para sa kanila? Pakisulat din ang pangalan ng site.',
            'Kamu bilang dapat uang dari situs game atau taruhan. Apa yang kamu lakukan di sana: teman daftar lewat link kamu, kamu isi saldo akun pemain, atau kamu tarik uang untuk mereka? Tulis juga nama situsnya.'
         )
      });
   if (missing.some((x) => x.startsWith('how much') || x.startsWith('where')))
      out.push({
         team: '🎰 Agent: how much, and whose account the money goes through',
         en: 'About how much do you earn from it in a month, and which account does the money go through, yours or another one?',
         local: byMarket(
            market,
            'Mga magkano ang kinikita mo roon kada buwan, at saang account dumadaan ang pera, sa iyo ba o sa iba?',
            'Kira-kira berapa yang kamu dapat dari sana per bulan, dan lewat rekening mana uangnya, punyamu atau yang lain?'
         )
      });
   if (!a.ownBets)
      out.push({
         team: '🎰 Agent: do they bet there themselves',
         en: 'Do you also bet or play there yourself, and about how much in a month?',
         local: byMarket(
            market,
            'Tumataya o naglalaro ka rin ba mismo roon, at mga magkano kada buwan?',
            'Apakah kamu juga ikut bertaruh atau main di sana, dan kira-kira berapa per bulan?'
         )
      });
   return out;
};

/** "About ₱207,000 that is not marked as pay…": rounded, so it reads as something we saw and not as an accusation. */
const about = (n: number) => peso(n >= 10_000 ? Math.round(n / 1000) * 1000 : Math.round(n / 100) * 100);
/** They said no, their account is far busier than one person's pay, and they are held for it anyway. Pure. */
export const busyAsk = (m: MoneySeen, market?: string | null): GamingAsk => {
   const [php, days] = [about(notPay(m)), m.days];
   return {
      team: `🎰 ${peso(notPay(m))} in over ${m.days} days that is not pay: asked what it is, and if it is work for a gaming or betting site`,
      en: `About ${php} came into your account in ${days} days that is not marked as pay. What is this money? If it is from work for a gaming or betting site, like loading accounts or cashing out for players, please tell us what you do there and which site.`,
      local: byMarket(
         market,
         `Mga ${php} ang pumasok sa account mo sa loob ng ${days} araw na hindi nakamarkang sahod. Ano ang perang ito? Kung galing ito sa trabaho para sa gaming o betting site, gaya ng pag-load ng account o pag-cash out para sa mga player, pakisabi kung ano ang ginagawa mo roon at kung anong site.`,
         `Sekitar ${php} masuk ke rekening kamu dalam ${days} hari dan tidak ditandai sebagai gaji. Uang apa ini? Kalau dari kerja untuk situs game atau taruhan, seperti isi saldo akun atau tarik uang untuk pemain, tolong ceritakan apa yang kamu lakukan di sana dan situs apa.`
      )
   };
};
