// Admin → Home, "Who is close to a loan" (George, 2026-12-27: "it needs to be 10x simpler … see the AI will do it and be
// like okay that is being done"). One card per person: what is left, who does the next thing, and when. The list is worked
// out every 6 hours and whenever somebody presses "Check now". Pure, no imports: the browser uses this file too.

/** ai = we do it by ourselves, at `at`. you = one of the team has to. them = asked, and no more reminders are coming. */
export type Doer = 'ai' | 'you' | 'them';

/**
 * The place in the triage. now = one push from done, on top and biggest. new = signed up yesterday or today (George, 2026-12-27:
 * "quite a lot of new people from today and yesterday not there"). soon = on the way. later = barely started, or quiet.
 */
export type Lane = 'now' | 'new' | 'soon' | 'later';

/** yes = gets the message. lately = heard from us a moment ago. card = only from their own card: paused, said later, or Messenger is closed. */
export type ForAll = 'yes' | 'lately' | 'card';

export type ClosePerson = {
   userId: string;
   name: string;
   first: string;
   /** "Cashier", "Nurse at a clinic". null = not told yet. */
   job: string | null;
   /** "$15". null = nothing asked for yet. */
   wants: string | null;
   lane: Lane;
   /** Set when they signed up yesterday or today (Bangkok), in any lane. */
   joined: string | null;
   /** Steps finished, out of the ones this person needs. */
   done: number;
   total: number;
   /** What is left for THEM to do, in plain names, next one first: ["GCash history", "Electric bill"]. */
   left: string[];
   /** "Only the GCash history is left". */
   leftLine: string;
   /** "4 days" they have stood here. '' = not known. */
   waiting: string;
   /** What moved since the last 6-hour look: "Sent the payslip". null = nothing. */
   news: string | null;
   plan: {
      doer: Doer;
      /** One sentence: "The AI reminds Jonast about the GCash history." */
      line: string;
      /** When the AI does it. null for you and them. */
      at: string | null;
   };
   /** Somebody pressed "Let the AI do it". */
   follow: { by: string | null; since: string; sent: number; max: number } | null;
   /** The words the AI would send, and how. null = nothing to send, or no way to reach them. */
   message: {
      text: string;
      button: string | null;
      ways: string[];
      /** Reminders follow by themselves after it. */
      goesOn: boolean;
      /** What "Write to everyone" does with them. Missing = a look from before that button: not in it. */
      all?: ForAll;
   } | null;
   /** Our move: where to press. "Say yes or no", "Look at the bill". */
   todo: { label: string; to: string } | null;
};

export type CloseBoard = {
   /** When it was worked out, and when it will be again. */
   readAt: string;
   nextAt: string;
   /** Signed up yesterday or today and not on the list: we said no, they look like a no, or nothing is left to do. */
   newOthers: number;
   people: ClosePerson[];
};

export type AskTurn = { who: 'us' | 'ai'; text: string };
/** `draft` = a message to the borrower the AI wrote because we asked for one. Nothing is sent before somebody presses it. */
export type AskAnswer = { text: string; draft: string | null };
