// Gambler or agent of a betting site? (George, 2026-12-27: "reject people who are gambling unless it looks like they are a
// gambling agent" … "larger volume, stuff going into it, not back to the user, money coming from one place to them")
//
// ₱1,000 or more of betting is a no again, by itself (incomeDocGambling.ts), except for somebody who looks like an agent.
// Looking like one is never a yes: they are held, asked what they do and for their agent page and receipts, and a person decides.
//
//   volume     a lot of money from other people comes in: ₱20,000 a month or more, in an account with 30 or more lines a month
//   one way    money goes to the sites and hardly any comes back to this account
//   one place  at least half of the money that comes in is from one and the same person, again and again
//   players    bets right after about the same amount came in, from several different people
//
//   they say they are an agent (sign-up or chat)  → one of these is enough
//   they say they work with an app or site, or    → the same: together with the betting we found, that is saying so
//   cash in and out for people
//   they say they sell load or pay bills, or      → volume, one place or players. One way alone is what every loser's
//   another reason money passes through             account looks like, so it is not enough
//   they say nothing about it                     → volume, and also one way or one place
//   they say they bet themselves                  → not an agent
//   at least half of what they bet came back      → it is their own play, unless they say they are an agent
//
// No betting payment to see in what we could read = can't tell: held and asked too. A no needs something to look at.
// The amounts are our own starting points, tried on the 28 histories with betting we had on 2026-12-27: the people who work for
// a site stood out, none of the players did. No proven agent yet, so look at the first real cases.
//
// The look is pure: no AI, no database. agentLookFor() loads what it needs.
import type { HistoryDoc } from './agentProof.ts';
import { betFacts, type Says, type Whose, type WhoseRow, whoseRows } from './betWhose.ts';
import { agentSaidIn, passSaidIn } from './freetimeGambling.ts';
import { AGENT_LINES, AGENT_MONEY_IN, agentMoneyShows, type MoneySeen, moneySeen } from './gamingAnswer.ts';
import { nameLevel } from './nameLevel.ts';

/** Fewer bets than this say nothing about where the money goes. */
export const LOOK_BETS = 5;
/** Hardly anything comes back: at most this share of what went to the sites. */
export const ONE_WAY = 0.1;
/** This much came back: somebody plays on this account. */
export const PLAYS = 0.5;
export const ONE_PLACE = 0.5;
export const ONE_PLACE_TIMES = 5;
const PLAYERS = 3;

export type AgentSign = 'volume' | 'one_way' | 'one_place' | 'players';
export type AgentLook = {
   /** cant_tell = no betting payment to see in what we could read. */
   look: 'agent' | 'plays' | 'cant_tell';
   signs: AgentSign[];
   /** For the team: what speaks for it, or why not. */
   why: string;
};

const DAY = 86_400_000;
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
const percent = (n: number) => `${Math.round(100 * n)}%`;
const AGENT_SAYS: readonly Says[] = ['agent', 'agent_bets', 'family_agent'];

/**
 * Pure. `says` = what they told us (betWhose.ts), `stated` = agent in their sign-up answers, `moves` = they said there that money
 * for other people passes through, for another reason.
 */
export const agentLook = (
   rows: readonly WhoseRow[],
   o: { says?: Says | null; stated?: boolean; moves?: boolean; money?: MoneySeen | null } = {}
): AgentLook => {
   const f = betFacts(rows);
   const { n, php } = f.bets;
   if (o.says === 'me') return { look: 'plays', signs: [], why: 'they told us they bet themselves' };
   if (!n) return { look: 'cant_tell', signs: [], why: 'none of the payments to the sites can be read well enough' };

   const days = f.from && f.to ? (Date.parse(f.to) - Date.parse(f.from)) / DAY + 1 : 1;
   // A few days are never blown up to a month.
   const month = 30 / Math.max(28, days);
   const comes = rows.filter((r) => r.way === 'in' && !r.site && r.side !== 'own');
   const all = comes.reduce((s, r) => s + r.php, 0);
   const by = new Map<string, { n: number; php: number }>();
   for (const r of comes) {
      if (r.side !== 'person' || !r.who) continue;
      const b = by.get(r.who) ?? { n: 0, php: 0 };
      by.set(r.who, { n: b.n + 1, php: b.php + r.php });
   }
   // Only money from people: pay comes in from a company or a bank, and must never look like players.
   const fromPeople = [...by.values()].reduce((s, b) => s + b.php, 0) * month;
   const top = [...by.values()].filter((b) => b.n >= ONE_PLACE_TIMES).sort((a, b) => b.php - a.php)[0];
   const share = top && all > 0 ? top.php / all : 0;
   const back = php > 0 ? f.back.php / php : 0;

   const signs: AgentSign[] = [];
   const words: string[] = [];
   const add = (sign: AgentSign, text: string) => {
      signs.push(sign);
      words.push(text);
   };
   if (fromPeople >= AGENT_MONEY_IN && f.lines * month >= AGENT_LINES) add('volume', `about ${peso(fromPeople)} a month comes in from other people`);
   else if (agentMoneyShows(o.money ?? null)) add('volume', 'a lot of money that is not their pay comes in');
   if (n >= LOOK_BETS && back <= ONE_WAY)
      add('one_way', f.back.php ? `only ${peso(f.back.php)} came back from the sites, of ${peso(php)}` : `${peso(php)} went to the sites and nothing came back`);
   if (share >= ONE_PLACE) add('one_place', `${percent(share)} of the money that comes in is from one person`);
   if (f.fed.n >= LOOK_BETS && f.fed.people >= PLAYERS) add('players', `${f.fed.n} bets came right after money from ${f.fed.people} different people`);

   const has = (s: AgentSign) => signs.includes(s);
   const says = !!o.stated || (!!o.says && AGENT_SAYS.includes(o.says));
   const moves = !says && !!o.moves;
   const agent = says
      ? signs.length > 0
      : back < PLAYS && (moves ? signs.some((s) => s !== 'one_way') : has('volume') && (has('one_way') || has('one_place')));
   if (agent)
      return {
         look: 'agent',
         signs,
         why: [...(says ? ['they told us about it'] : moves ? ['they told us that they pay for other people'] : []), ...words].join('; ')
      };
   return {
      look: 'plays',
      signs,
      why: says
         ? 'they say they are an agent, but nothing in the payments shows it'
         : f.back.php > 0
           ? `${peso(f.back.php)} came back to them from the sites, after ${peso(php)} of bets`
           : 'the payments do not show players’ money'
   };
};

type Loaded = { merchants?: string[]; name?: string | null; before?: { whose?: Whose | null } | null; docs?: Array<HistoryDoc & { holder?: string | null }> };
type SignUp = { answers?: Parameters<typeof agentSaidIn>[0]; intake_reads?: unknown } | null;
// deno-lint-ignore no-explicit-any
type Svc = any;

/** Everything they sent, also the paper that was just read (public.document_scans). Never throws: unread = can't tell. */
export const agentLookFor = async (svc: Svc, userId: string): Promise<AgentLook> => {
   try {
      const [loaded, signUp] = await Promise.all([
         svc.rpc('bet_whose_load', { p_user: userId }),
         svc
            .from('pre_screenings')
            .select('answers, intake_reads')
            .eq('user_id', userId)
            .not('sent_at', 'is', null)
            .order('sent_at', { ascending: false })
            .limit(1)
            .maybeSingle()
      ]);
      if (loaded.error) throw new Error(loaded.error.message);
      if (signUp.error) throw new Error(signUp.error.message);
      const got = (loaded.data ?? {}) as Loaded;
      const row = signUp.data as SignUp;
      const own = got.name ?? null;
      // Betting in a history that carries another person's name is not on this account.
      const docs = (Array.isArray(got.docs) ? got.docs : []).filter((d) => !d.holder || !own || nameLevel(d.holder, own) !== 'different');
      return agentLook(whoseRows(docs, got.merchants ?? [], own ? [own] : []), {
         says: got.before?.whose?.says ?? null,
         // Asked only when betting was found.
         stated: !!agentSaidIn(row?.answers as Parameters<typeof agentSaidIn>[0], true),
         moves: !!passSaidIn(row?.answers as Parameters<typeof agentSaidIn>[0]),
         money: moneySeen(row?.intake_reads)
      });
   } catch (err) {
      console.error('agent look: not read', userId, err instanceof Error ? err.message : err);
      return { look: 'cant_tell', signs: [], why: 'their payments could not be loaded' };
   }
};
