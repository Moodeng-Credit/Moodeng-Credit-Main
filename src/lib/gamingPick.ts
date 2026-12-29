// Sign-up question "Do you play games, bet, or work as an agent for a betting site?" (George, 2026-12-26: ask gaming,
// gambling and being an agent apart, and if they are an agent, ask what kind). Tapped, not typed: somebody who earns
// from a betting site only told us because one question happened to mention games.
//
// The taps become one plain English answer, as for the health question (medicalPick.ts). The server reads the same
// sentences back (supabase/functions/_shared/gamingAnswer.ts): change a sentence here = change it there, and
// src/test/gamingPick.test.ts checks the two together. Pure.

/** The question's id in prescreen_config.v2_questions. A page from before this shows it as a box to type in. */
export const GAMING_ID = 'gaming';

export type GamingChoice = 'games' | 'bets' | 'agent' | 'other' | 'none';
export const GAMING_CHOICES: ReadonlyArray<{ id: GamingChoice; label: string; hint: string }> = [
   { id: 'games', label: 'I play games for fun', hint: 'Like Mobile Legends or Roblox' },
   { id: 'bets', label: 'I bet or play casino games', hint: 'Like scatter, sabong or lotto' },
   { id: 'agent', label: 'I am an agent for a betting or casino site', hint: 'I invite players, load their accounts or cash out for them' },
   { id: 'other', label: 'I earn extra from something else', hint: 'Like TikTok, selling or coaching' },
   { id: 'none', label: 'None of these', hint: '' }
];

export const BET_MONTH = ['Under ₱500', '₱500–1,000', '₱1,000–5,000', 'Over ₱5,000'];
/** [what they tap, what the answer says] */
export const AGENT_JOBS: ReadonlyArray<[string, string]> = [
   ['Friends sign up with my link', 'friends sign up with my link'],
   ['I load accounts for players', 'I load accounts for players'],
   ['I cash out for players', 'I cash out for players'],
   ['I help run the site', 'I help run the site'],
   ['Another job there', 'another job there']
];
export const PLAYER_MONEY: ReadonlyArray<[string, string]> = [
   ['Through my GCash or bank', 'through my GCash or bank'],
   ['Through another account', 'through another account'],
   ['I never hold their money', 'I never hold it']
];
// "No, never", not "Never": in Filipino the word alone is an order.
export const OWN_BETS: ReadonlyArray<[string, string]> = [
   ['No, never', 'never'],
   ['Sometimes', 'sometimes'],
   ['Often', 'often']
];

export type GamingPick = {
   picks: GamingChoice[];
   betMonth: string | null;
   jobs: string[];
   site: string;
   earns: string;
   playerMoney: string | null;
   ownBets: string | null;
   other: string;
};
export const EMPTY_GAMING: GamingPick = {
   picks: [],
   betMonth: null,
   jobs: [],
   site: '',
   earns: '',
   playerMoney: null,
   ownBets: null,
   other: ''
};

/** One tap on the list: "None of these" stands alone. Pure. */
export const toggleGaming = (m: GamingPick, id: GamingChoice): GamingPick => {
   if (id === 'none') return { ...EMPTY_GAMING, picks: m.picks.includes('none') ? [] : ['none'] };
   const without = m.picks.filter((p) => p !== 'none');
   return { ...m, picks: without.includes(id) ? without.filter((p) => p !== id) : [...without, id] };
};

const oneLine = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max);
/** Pesos typed as "3,000", "₱3000" or "3k". Null = no number in it. Pure. */
export const pesosOf = (s: string): number | null => {
   const m = /(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/i.exec(s.replace(/₱|php/gi, ''));
   const n = m ? Math.round(Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1)) : NaN;
   return Number.isFinite(n) && n <= 10_000_000 ? n : null;
};

/** Everything asked for what they tapped is there. Pure. */
export const gamingReady = (m: GamingPick): boolean =>
   m.picks.length > 0 &&
   (!m.picks.includes('bets') || !!m.betMonth) &&
   (!m.picks.includes('agent') ||
      (m.jobs.length > 0 && oneLine(m.site, 60).length >= 2 && pesosOf(m.earns) != null && !!m.playerMoney && !!m.ownBets)) &&
   (!m.picks.includes('other') || oneLine(m.other, 200).length >= 2);

/** The answer the server reads. '' until it is complete (so Next stays off). Pure. */
export const gamingAnswerText = (m: GamingPick): string => {
   if (!gamingReady(m)) return '';
   if (m.picks.includes('none')) return 'No';
   const has = (id: GamingChoice) => m.picks.includes(id);
   const say = (list: ReadonlyArray<[string, string]>, label: string) => list.find(([l]) => l === label)?.[1] ?? label;
   return [
      has('games') ? 'I play games for fun.' : null,
      has('bets') ? `I bet or play casino games, ${m.betMonth!.toLowerCase()} a month.` : null,
      has('agent')
         ? `I am an agent for a betting or casino site. What I do: ${AGENT_JOBS.filter(([l]) => m.jobs.includes(l))
              .map(([, s]) => s)
              .join(
                 ', '
              )}. Site: ${oneLine(m.site, 60)}. I earn about ₱${pesosOf(m.earns)!.toLocaleString('en-US')} a month. Players’ money: ${say(PLAYER_MONEY, m.playerMoney!)}. I bet there myself: ${say(OWN_BETS, m.ownBets!)}.`
         : null,
      has('other') ? `I earn extra from something else: ${oneLine(m.other, 200)}` : null
   ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 600);
};

// ---- "Does money for other people pass through your GCash or bank?" ---------------------------------
// In its place since 2026-12-27 (George: "if we keep telling them upfront users will find ways to hiding it"). Same id. It asks
// about the money and names no reason, and it finds more than the old one did: whoever works for a betting site moves other
// people's money, and so does whoever cashes in or sells load for the neighbours. Both are honest answers and neither is a no.

/** The question from before. A sign-up that started with it keeps it, taps and all. */
export const OLD_GAMING_TEXT = 'Do you play games, bet, or work as an agent for a betting site?';
/** The page shows the new taps, unless this sign-up started with the old question. Pure. */
export const asksMoney = (question: { id: string; text: string }): boolean => question.id === GAMING_ID && question.text !== OLD_GAMING_TEXT;

export type PassChoice = 'own' | 'load' | 'cash' | 'app' | 'other';
export const PASS_CHOICES: ReadonlyArray<{ id: PassChoice; label: string }> = [
   { id: 'own', label: 'No, only my own money' },
   { id: 'load', label: 'Yes, I sell load or pay bills for people' },
   { id: 'cash', label: 'Yes, I cash in or cash out for people' },
   { id: 'app', label: 'Yes, for an app or site I work with' },
   { id: 'other', label: 'Yes, something else' }
];
/** [what they tap, what the answer says] */
export const PASS_JOBS: ReadonlyArray<[string, string]> = [
   ['People sign up with my link', 'people sign up with my link'],
   ['I load accounts for people', 'I load accounts for people'],
   ['I cash out for people', 'I cash out for people'],
   ['Another job there', 'another job there']
];
export const PASS_ACCOUNT: ReadonlyArray<[string, string]> = [
   ['My own', 'my own'],
   ['Another account', 'another account'],
   ['Both', 'both']
];
const PASS_SAYS: Record<Exclude<PassChoice, 'own'>, string> = {
   load: 'I sell load or pay bills for people',
   cash: 'I cash in or cash out for people',
   app: 'I work with an app or site',
   other: 'something else'
};

export type PassPick = { picks: PassChoice[]; jobs: string[]; name: string; earns: string; account: string | null };
export const EMPTY_PASS: PassPick = { picks: [], jobs: [], name: '', earns: '', account: null };

/** One tap on the list: "No, only my own money" stands alone. Pure. */
export const togglePass = (m: PassPick, id: PassChoice): PassPick => {
   if (id === 'own') return { ...EMPTY_PASS, picks: m.picks.includes('own') ? [] : ['own'] };
   const without = m.picks.filter((p) => p !== 'own');
   return { ...m, picks: without.includes(id) ? without.filter((p) => p !== id) : [...without, id] };
};
/** They said yes to something: the few questions after it are asked. Pure. */
export const passesMoney = (m: PassPick): boolean => m.picks.some((p) => p !== 'own');

/** Everything asked for what they tapped is there. Pure. */
export const passReady = (m: PassPick): boolean =>
   m.picks.length > 0 &&
   (!passesMoney(m) ||
      ((!m.picks.includes('app') || m.jobs.length > 0) && oneLine(m.name, 80).length >= 2 && pesosOf(m.earns) != null && !!m.account));

/** The answer the server reads. '' until it is complete (so Next stays off). Pure. */
export const passAnswerText = (m: PassPick): string => {
   if (!passReady(m)) return '';
   if (!passesMoney(m)) return 'No, only my own money.';
   const kinds = PASS_CHOICES.flatMap((c) => (c.id !== 'own' && m.picks.includes(c.id) ? [PASS_SAYS[c.id]] : []));
   const jobs = m.picks.includes('app') ? PASS_JOBS.filter(([l]) => m.jobs.includes(l)).map(([, s]) => s) : [];
   const account = PASS_ACCOUNT.find(([l]) => l === m.account)?.[1] ?? m.account;
   return [
      `Yes, money for other people passes through: ${kinds.join(', ')}.`,
      ...(jobs.length ? [`What I do there: ${jobs.join(', ')}.`] : []),
      `App, site or business: ${oneLine(m.name, 80)}.`,
      `I earn about ₱${pesosOf(m.earns)!.toLocaleString('en-US')} a month.`,
      `Whose account: ${account}.`
   ].join(' ');
};
