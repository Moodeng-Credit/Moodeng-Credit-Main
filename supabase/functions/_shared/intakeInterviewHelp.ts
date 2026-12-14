// Income interview: "help rounds" (docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md 3.12 addendum).
// The bar is not a one-shot gate. When someone is below their band's pass mark and the gap is FIXABLE,
// the interviewer asks for the ONE thing that would help most, offers an alternative when they cannot give
// it, and the caller re-reads and re-scores. Up to 3 rounds of at most 2 asks each, on the same day or
// later. Never for major flags. Never shows a score or a bar. After the rounds, still below → "not now",
// with what would change it and when they can try again (30 days).
// Pure: no clock (the caller passes today's date). The server keeps an identical copy
// (supabase/functions/_shared/intakeInterviewHelp.ts); src/test/interviewSync.test.ts checks the text.
import { type Evidence, FACT_COPY, FACT_OPTIONS, type FactId, FACTS, type ILang } from './intakeInterview.ts';
import { type Decision } from './intakeInterviewDecide.ts';

type T = Record<ILang, string>;
export const HELP_ROUNDS = 3;
export const HELP_ASKS_PER_ROUND = 2;
export const RETRY_DAYS = 30;

export type HelpItem = 'proof' | 'history' | 'bill' | 'late_bill' | 'lending_app' | `fact:${FactId}`;
/**
 * THE ALTERNATIVES TABLE: what is asked for, and what is taken instead when they cannot give it.
 * An accepted alternative counts as that evidence (the reader still has to read it).
 */
export const HELP_ITEMS: Record<
   Exclude<HelpItem, `fact:${string}`>,
   { label: string; ask: T; alt: { id: string; label: string; ask: T } }
> = {
   proof: {
      label: 'income proof',
      ask: {
         en: 'Almost there. One more thing would help: a photo of your payslip, or of money coming in from your work.',
         fil: 'Malapit na. Isa pang makakatulong: photo ng payslip mo, o ng perang pumapasok galing sa trabaho mo.'
      },
      alt: {
         id: 'employer_chat_deposits',
         label: 'employer chat + deposit history',
         ask: {
            en: 'No payslip? That’s okay. Send a screenshot of your chat with your employer about your pay, and your deposit history.',
            fil: 'Walang payslip? Okay lang. Mag-send ng screenshot ng chat ninyo ng employer mo tungkol sa sweldo, at ng deposit history mo.'
         }
      }
   },
   history: {
      label: '30-day e-wallet / bank history',
      ask: {
         en: 'One more thing would help: screenshots of your GCash history for the whole last month (scroll down and send every screen, not just 1 or 2).',
         fil: 'Isa pang makakatulong: screenshots ng GCash history mo para sa buong nakaraang buwan (i-scroll pababa at i-send lahat ng screen, hindi lang 1 o 2).'
      },
      alt: {
         id: 'passbook',
         label: 'bank passbook photo',
         ask: {
            en: 'No e-wallet history? That’s okay. Send a photo of your bank passbook pages for this month.',
            fil: 'Walang e-wallet history? Okay lang. Mag-send ng photo ng mga page ng bank passbook mo ngayong buwan.'
         }
      }
   },
   bill: {
      label: 'one bill',
      ask: {
         en: 'This helps us say yes: a photo of one bill at home, like electricity or water.',
         fil: 'Makakatulong ito para maka-oo kami: photo ng isang bill sa bahay, tulad ng kuryente o tubig.'
      },
      alt: {
         id: 'landlord_or_barangay',
         label: 'landlord chat or barangay certificate',
         ask: {
            en: 'No bill in your name? That’s okay. Send your chat with your landlord, or a photo of a barangay certificate.',
            fil: 'Walang bill sa pangalan mo? Okay lang. I-send ang chat ninyo ng landlord mo, o photo ng barangay certificate.'
         }
      }
   },
   late_bill: {
      label: 'the late bill is being paid',
      ask: {
         en: 'This helps us say yes: a photo that shows your late bill is now paid.',
         fil: 'Makakatulong ito para maka-oo kami: photo na nagpapakitang bayad na ang late mong bill.'
      },
      alt: {
         id: 'payment_plan',
         label: 'payment plan or part payment',
         ask: {
            en: 'Not paid in full yet? That’s okay. Send a screenshot of your part payment or payment plan.',
            fil: 'Hindi pa bayad nang buo? Okay lang. Mag-send ng screenshot ng hulog mo o ng payment plan.'
         }
      }
   },
   lending_app: {
      label: 'lending app payments are on time',
      ask: {
         en: 'One more thing would help: a screenshot of your lending app that shows your payments are on time.',
         fil: 'Isa pang makakatulong: screenshot ng lending app mo na nagpapakitang on time ang bayad mo.'
      },
      alt: {
         id: 'last_payment',
         label: 'last payment receipt',
         ask: {
            en: 'Can’t open it? That’s okay. Send the receipt of your last payment to them.',
            fil: 'Hindi mabuksan? Okay lang. I-send ang resibo ng huli mong bayad sa kanila.'
         }
      }
   }
};
export const HELP_COPY = {
   factLead: { en: 'Almost there. One quick question: ', fil: 'Malapit na. Isang mabilis na tanong: ' },
   add: { en: 'Add a photo', fil: 'Maglagay ng photo' },
   cant: { en: 'I can’t send that', fil: 'Hindi ko iyan maipapadala' },
   later: { en: 'I’ll send it later', fil: 'Ipapadala ko mamaya' },
   // Always true, even when a second help round follows (never "one more thing and we're done").
   // Taglish from the approved cards (al_q_*): needs a native check.
   nudge: { en: 'One more thing would help.', fil: 'Isa pang makakatulong.' },
   passed: { en: 'Thank you. That’s all we need for now.', fil: 'Salamat. Iyan lang ang kailangan namin sa ngayon.' },
   notNow: {
      en: 'Thank you for trying. It’s a “not now” for this time. What would help next time: {what}. You can try again from {date}.',
      fil: 'Salamat sa pagsubok. “Hindi muna” sa ngayon. Ang makakatulong sa susunod: {what}. Puwede kang sumubok ulit simula {date}.'
   }
} as const;
const WHAT: Record<string, T> = {
   proof: { en: 'a payslip or proof of pay', fil: 'payslip o proof ng sweldo' },
   history: { en: 'your e-wallet or bank history for a full month', fil: 'e-wallet o bank history mo ng isang buong buwan' },
   bill: { en: 'one bill at home', fil: 'isang bill sa bahay' },
   late_bill: { en: 'your late bill paid', fil: 'bayad na ang late mong bill' },
   lending_app: { en: 'your other loan payments on time', fil: 'on time ang bayad mo sa ibang utang' },
   fact: { en: 'answers to all the questions', fil: 'sagot sa lahat ng tanong' }
};

export type HelpLog = {
   round: number;
   item: HelpItem;
   alt: string | null;
   result: 'given' | 'cant' | 'later' | 'answered';
   scoreBefore: number;
   scoreAfter: number | null;
   lifted: boolean;
   /** An explainable minor flag: how they explained it (only a picture or a video clears it; typed is kept for the team). */
   via?: ExplainVia;
};
/**
 * RULE (George, 2026-11-30): an explained minor flag (late bill, one lending app) stops counting against the bar
 * only with a picture (receipt / payment plan / last payment) or a short video. A typed explanation is saved and
 * shown to the team, but the flag still counts (so it can still be the band's "one minor flag allowed").
 */
export type ExplainVia = 'picture' | 'video' | 'typed';
export const EXPLAIN_CLEARS: Record<ExplainVia, boolean> = { picture: true, video: true, typed: false };
/** The explainable flags cleared for scoring (a picture or a video given for them). Pure. */
export const clearedFlags = (h: HelpState): HelpItem[] => [
   ...new Set(h.log.filter((l) => l.result === 'given' && l.via && EXPLAIN_CLEARS[l.via]).map((l) => l.item))
];
export type HelpState = {
   /** Asks made so far (2 per round, 6 in all). */
   asks: number;
   /** Items they could not give (so the alternative is offered), and alternatives they could not give either. */
   cant: HelpItem[];
   cantAlt: HelpItem[];
   /** Items given through an alternative (team sees which). */
   viaAlt: Record<string, string>;
   /** One Messenger nudge per round: the rounds already nudged. */
   nudged: number[];
   log: HelpLog[];
   closed: null | 'passed' | 'not_now' | 'major' | 'nothing_fixable';
};
export const emptyHelp = (): HelpState => ({ asks: 0, cant: [], cantAlt: [], viaAlt: {}, nudged: [], log: [], closed: null });
export const helpRound = (h: HelpState) => Math.floor(h.asks / HELP_ASKS_PER_ROUND) + 1;

/**
 * "What would help": every fixable item for this decision, the one that helps most first.
 * ORDER: (1) income proof — nothing passes without a proven figure (+25 points); (2) a proof the band
 * requires (30-day history, then one bill; +5 each); (3) a minor flag over the band's allowance, with
 * something that explains it; (4) facts not given, most important first (+6 each); (5) history / bill
 * the band does not require (+5 each). Major flags: nothing is offered.
 */
export const whatWouldHelp = (
   d: Decision,
   ev: Evidence,
   h: HelpState = emptyHelp()
): Array<{ item: HelpItem; gain: number; required: boolean }> => {
   if (d.majorFlags.length || d.bar.passes) return [];
   const out: Array<{ item: HelpItem; gain: number; required: boolean }> = [];
   // Not asked again: what they could not give (nor its alternative), and a flag they already explained.
   const explained = new Set(h.log.filter((l) => l.result === 'given' && l.via).map((l) => l.item));
   const open = (i: HelpItem) => !h.cantAlt.includes(i) && !explained.has(i);
   if (d.provenPhp == null && open('proof')) out.push({ item: 'proof', gain: 25, required: true });
   if (!ev.hasHistory && !ev.historyOnFile && !ev.historyToPerson && d.bar.allProofs && open('history'))
      out.push({ item: 'history', gain: 5, required: true });
   if (!ev.hasBill && d.bar.allProofs && open('bill')) out.push({ item: 'bill', gain: 5, required: true });
   const over = d.bar.minorAllowed != null && d.minorFlags.length > d.bar.minorAllowed;
   if (over && ev.lateBill === 'under2' && open('late_bill')) out.push({ item: 'late_bill', gain: 0, required: true });
   if (over && ev.desperation.lendingApps === 1 && open('lending_app')) out.push({ item: 'lending_app', gain: 0, required: true });
   for (const f of FACTS) {
      if (f === 'gap' || f === 'kept' || d.facts[f].status !== 'not_given') continue;
      if (f === 'proof_own' && !ev.hasProof) continue;
      const item = `fact:${f}` as HelpItem;
      if (open(item)) out.push({ item, gain: 6, required: false });
   }
   if (!ev.hasHistory && !ev.historyOnFile && !ev.historyToPerson && !d.bar.allProofs && open('history'))
      out.push({ item: 'history', gain: 5, required: false });
   if (!ev.hasBill && !d.bar.allProofs && open('bill')) out.push({ item: 'bill', gain: 5, required: false });
   return out;
};

export type HelpAsk =
   | {
        done: false;
        item: HelpItem;
        alt: string | null;
        round: number;
        kind: 'photo' | 'fact';
        fact: FactId | null;
        text: string;
        options: Array<{ id: string; label: string }>;
        allowPhoto: boolean;
        allowType: boolean;
     }
   | {
        done: true;
        outcome: 'passed' | 'not_now' | 'major' | 'nothing_fixable';
        text: string | null;
        wouldChange: string[];
        retryOn: string | null;
     };

const addDays = (ymd: string, days: number) => {
   const t = Date.parse(`${ymd}T00:00:00Z`);
   return Number.isFinite(t) ? new Date(t + days * 86_400_000).toISOString().slice(0, 10) : ymd;
};
const whatLabel = (item: HelpItem) => (item.startsWith('fact:') ? 'fact' : item);

/**
 * The next help ask, or how it ends. `today` (YYYY-MM-DD) only dates the "try again" line.
 * Shows the same ask again after a silence (nothing here changes the state).
 */
export const helpNext = (d: Decision, ev: Evidence, h: HelpState, lang: ILang, today: string): HelpAsk => {
   if (d.bar.passes) return { done: true, outcome: 'passed', text: HELP_COPY.passed[lang], wouldChange: [], retryOn: null };
   // Major flags go to a person: no help rounds, and nothing is said about why.
   if (d.majorFlags.length) return { done: true, outcome: 'major', text: null, wouldChange: [], retryOn: null };
   const list = whatWouldHelp(d, ev, h);
   const retryOn = addDays(today, RETRY_DAYS);
   const would = [...new Set(whatWouldHelp(d, ev, emptyHelp()).map((x) => whatLabel(x.item)))];
   const notNow = (): HelpAsk => ({
      done: true,
      outcome: 'not_now',
      text: HELP_COPY.notNow[lang]
         .replace('{what}', would.map((w) => WHAT[w][lang]).join(', ') || WHAT.fact[lang])
         .replace('{date}', retryOn),
      wouldChange: would.map((w) => WHAT[w].en),
      retryOn
   });
   if (h.asks >= HELP_ROUNDS * HELP_ASKS_PER_ROUND) return notNow();
   if (!list.length) return h.asks > 0 ? notNow() : { done: true, outcome: 'nothing_fixable', text: null, wouldChange: [], retryOn: null };
   const { item } = list[0];
   const round = helpRound(h);
   if (item.startsWith('fact:')) {
      const f = item.slice(5) as Exclude<FactId, 'gap'>;
      return {
         done: false,
         item,
         alt: null,
         round,
         kind: 'fact',
         fact: f,
         text: `${HELP_COPY.factLead[lang]}${FACT_COPY[f][1][lang]}`,
         options: FACT_OPTIONS[f].map((x) => ({ id: x.id, label: x.label[lang] })),
         allowPhoto: false,
         allowType: true
      };
   }
   const def = HELP_ITEMS[item as keyof typeof HELP_ITEMS];
   const useAlt = h.cant.includes(item);
   return {
      done: false,
      item,
      alt: useAlt ? def.alt.id : null,
      round,
      kind: 'photo',
      fact: null,
      text: (useAlt ? def.alt.ask : def.ask)[lang],
      options: [
         { id: 'add', label: HELP_COPY.add[lang] },
         { id: 'cant', label: HELP_COPY.cant[lang] },
         { id: 'later', label: HELP_COPY.later[lang] }
      ],
      allowPhoto: true,
      allowType: false
   };
};

/**
 * Records one help ask's result. `after` = the decision re-worked AFTER the new item was read (null when
 * nothing new came). "later" does not use up the ask: they come back to the same one.
 */
export const helpApply = (
   h: HelpState,
   ask: Extract<HelpAsk, { done: false }>,
   result: 'given' | 'cant' | 'later' | 'answered',
   before: Decision,
   after: Decision | null,
   via?: ExplainVia
): HelpState => {
   const n: HelpState = JSON.parse(JSON.stringify(h)) as HelpState;
   if (result === 'later') return n;
   n.asks += 1;
   if (result === 'cant') {
      if (ask.alt || ask.kind === 'fact') n.cantAlt.push(ask.item);
      else n.cant.push(ask.item);
   }
   if (result === 'given' && ask.alt) n.viaAlt[ask.item] = ask.alt;
   const lifted = Boolean(after && !before.bar.passes && after.bar.passes);
   n.log.push({
      round: ask.round,
      item: ask.item,
      alt: ask.alt,
      result,
      scoreBefore: before.interviewScore,
      scoreAfter: after?.interviewScore ?? null,
      lifted,
      ...(result === 'given' && via ? { via } : {})
   });
   if (after?.bar.passes) n.closed = 'passed';
   else if (after?.majorFlags.length) n.closed = 'major';
   return n;
};
/** One kind Messenger nudge per round, and only while their 24-hour window is open (the caller checks the window). */
export const helpNudgeDue = (h: HelpState, windowOpen: boolean): boolean =>
   windowOpen && !h.closed && h.asks < HELP_ROUNDS * HELP_ASKS_PER_ROUND && !h.nudged.includes(helpRound(h));
export const helpNudged = (h: HelpState): HelpState => ({ ...h, nudged: [...h.nudged, helpRound(h)] });

/** The team's lines about the help rounds (which asks lifted them over; what "not now" would need). */
export const helpTeamLines = (h: HelpState, end: Extract<HelpAsk, { done: true }> | null): string[] => {
   if (!h.log.length && !end) return [];
   const asks = h.log.map(
      (l) =>
         `${l.item.startsWith('fact:') ? `asked ${l.item.slice(5)}` : (HELP_ITEMS[l.item as keyof typeof HELP_ITEMS]?.label ?? l.item)}${l.alt ? ` (alternative: ${HELP_ITEMS[l.item as keyof typeof HELP_ITEMS]?.alt.label})` : ''} → ${l.result}${l.via ? (EXPLAIN_CLEARS[l.via] ? ` (${l.via})` : ' (typed explanation: read it; the flag still counts)') : ''}${l.lifted ? ' ✔ lifted over the bar' : ''}`
   );
   return [
      ...(asks.length
         ? [`🤝 Help rounds (${Math.min(HELP_ROUNDS, Math.ceil(h.log.length / HELP_ASKS_PER_ROUND))}): ${asks.join(' · ')}`.slice(0, 600)]
         : []),
      ...(end?.outcome === 'not_now'
         ? [`🕓 Not now — would change it: ${end.wouldChange.join(', ') || 'nothing more to add'} · can try again ${end.retryOn}`]
         : [])
   ];
};
/** Every string an applicant can be shown by the help rounds (for the banned-words test). */
export const helpStrings = (): string[] => [
   ...Object.values(HELP_ITEMS).flatMap((i) => [i.ask.en, i.ask.fil, i.alt.ask.en, i.alt.ask.fil]),
   ...Object.values(HELP_COPY).flatMap((t) => [t.en, t.fil]),
   ...Object.values(WHAT).flatMap((t) => [t.en, t.fil])
];
