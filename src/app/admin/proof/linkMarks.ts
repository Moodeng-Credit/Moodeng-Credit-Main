import type { BentoTone } from '@/app/admin/bento/Bento';

// The one rule for "whose move is this proof link". The app closes a link where every paper is right, and asks again
// for something missing, both by itself; everything else is for a person. The Proof requests page draws by it and Home
// counts by it. What the app will do comes from the database (public.admin_link_marks), never from the read's marks
// alone: our own look at the files can still say no. No answer from the database = the team's, with its buttons.

export interface PaperMark {
   item: string;
   mark: 'ok' | 'missing' | 'problem' | 'unseen';
   why?: string;
   need?: string;
}

/** One link in the answer of public.admin_link_marks. */
export interface LinkAnswer {
   id: string;
   mark: 'clean' | 'missing' | 'problem' | 'person' | 'wait' | null;
   why: string | null;
   code: string | null;
   /** Next to a paper the app asks for: what they say they can't get. A person decides that one. */
   also?: string | null;
   app_asks: number;
   /** The app may still ask them again by itself. */
   asks: boolean;
   /** The app closes it by itself. */
   closes: boolean;
}
/** By link id. null = the database did not answer. */
export type LinkAnswers = ReadonlyMap<string, LinkAnswer> | null;

/** What the rule needs of a link. */
export interface MarkedLink {
   id: string;
   status: string;
   submitted_at: string | null;
   /** claude: the paper is in Claude's waiting line, no person has to look (app_private.papers_items). */
   items?: ReadonlyArray<{ id: string; label?: string; claude?: boolean }> | null;
   ai_read?: { at?: string; marks?: PaperMark[] } | null;
   ai_ask?: { done_at?: string } | null;
}

export interface PaperState {
   tone: BentoTone;
   words: string;
   why?: string;
}
const NOT_READ: PaperState = { tone: 'plain', words: 'Not read yet' };

/** One paper's state, in words. Pure. */
export function paperState(mark: PaperMark | undefined): PaperState {
   const why = mark?.why?.trim() || undefined;
   if (mark?.mark === 'ok') return { tone: 'good', words: 'Filled out correctly' };
   if (mark?.mark === 'missing') return { tone: 'warn', words: 'Something missing', why };
   if (mark?.mark === 'problem') return { tone: 'bad', words: 'Problem found', why };
   return NOT_READ;
}

/** The read is older than what they sent, or than their answers to our questions: it is being read again. */
function readIsOld(link: MarkedLink): boolean {
   const at = Date.parse(link.ai_read?.at ?? '');
   if (Number.isNaN(at)) return true;
   return [link.submitted_at, link.ai_ask?.done_at].some((newer) => Date.parse(newer ?? '') > at);
}

/** The state of each asked paper, by item id. Empty where there is nothing to say: never sent, or done without marks. Pure. */
export function paperStates(link: MarkedLink): ReadonlyMap<string, PaperState> {
   const waits = link.status === 'submitted';
   const marks = waits && readIsOld(link) ? [] : (link.ai_read?.marks ?? []);
   if (!waits && !marks.length) return new Map();
   return new Map((link.items ?? []).map((item) => [item.id, paperState(marks.find((mark) => mark.item === item.id))]));
}

const HOUR_MS = 3_600_000;
/** The read comes some minutes after they send. Not read after this long: a person looks. */
const READ_WITHIN_MS = HOUR_MS;
/** The app closes a clean link within minutes, or the next morning. After this long it did not work. */
const APP_WITHIN_MS = 24 * HOUR_MS;
/** Before it asks again it gives them a day to answer our AI's own questions, and it does not write at night. */
const ASK_WITHIN_MS = 48 * HOUR_MS;

/** Agents and betting: a person decides, whatever the papers look like. */
const aboutBetting = (link: MarkedLink) => (link.items ?? []).some((item) => /^(bet|agent)_/.test(item.id));

/** The papers rule filed it for papers they sent with their loan request, and Claude has not read one of them yet. Pure. */
const allWithClaude = (link: MarkedLink) => Boolean(link.items?.length) && link.items!.every((item) => item.claude === true);

export interface LinkMove {
   whose: 'app' | 'team';
   /** What the app does with it, when it is the app's. */
   does?: 'closes' | 'asks' | 'reads';
   /** The app had a day and did not do it. */
   late?: boolean;
}

/** Whose move a sent-in link is. Pure. */
export function linkMove(link: MarkedLink, answer: LinkAnswer | null | undefined, now: number = Date.now()): LinkMove {
   if (allWithClaude(link)) return { whose: 'app', does: 'reads' };
   if (!answer || aboutBetting(link)) return { whose: 'team' };
   const sent = Date.parse(link.submitted_at ?? '');
   const age = Number.isNaN(sent) ? Infinity : now - sent;
   if (answer.mark === 'wait') return age < READ_WITHIN_MS ? { whose: 'app', does: 'reads' } : { whose: 'team' };
   const does = answer.closes ? 'closes' : answer.asks ? 'asks' : undefined;
   if (!does) return { whose: 'team' };
   return age > (does === 'asks' ? ASK_WITHIN_MS : APP_WITHIN_MS) ? { whose: 'team', late: true } : { whose: 'app', does };
}

/** The database's words, without the part our own line already says, and without the last full stop. */
const plain = (why: string | null) =>
   (why ?? '')
      .replace(/^(something missing|nothing sent|problem found): /, '')
      .replace(/: a person decides$/, '')
      .replace(/[\s.]+$/, '');

/** The one line on top of a sent-in link: what happens next. null = nothing sure to say (no answer from the database). Pure. */
export function linkLine(link: MarkedLink, answer: LinkAnswer | null | undefined, now: number = Date.now()): string | null {
   if (link.status !== 'submitted') return null;
   if (allWithClaude(link)) return 'Claude reads it at the next batch. Nothing to do.';
   if (aboutBetting(link)) return 'One of you decides: about betting.';
   if (!answer?.mark) return null;
   const { whose, late } = linkMove(link, answer, now);
   const why = plain(answer.why);
   const tooLate = 'The app did not get to it.';
   if (answer.mark === 'clean') {
      if (whose === 'app') return 'All filled out correctly. The app closes this by itself. Nothing to do.';
      return `All filled out correctly. ${late ? tooLate : 'One of you decides.'}`;
   }
   if (answer.mark === 'missing') {
      const missing = `Something missing: ${why || 'a paper'}.`;
      // The app asks for one paper, and they say they can't get another: that one is still a person's call.
      const also = plain(answer.also ?? null);
      const rest = also ? `Also: ${also}. One of you decides that.` : 'Nothing to do.';
      if (whose === 'app') return `${missing} The app asks them again by itself, between 8 AM and 9 PM Philippine time. ${rest}`;
      if (late) return `${missing} ${tooLate}`;
      if (answer.app_asks >= 2) return `${missing} The app asked 2 times. Now one of you asks.`;
      return `${missing} One of you decides.`;
   }
   if (answer.mark === 'problem') return `Problem found: ${why || 'see below'}. One of you decides.`;
   if (answer.mark === 'wait' && whose === 'app') return 'Not read yet. Our AI reads it by itself.';
   return `One of you decides: ${why || 'not sure'}.`;
}

export interface AppLinks {
   total: number;
   asks: number;
   closes: number;
}
/** How many the app is on, and what it does with them. Pure. */
export function countAppLinks(moves: readonly LinkMove[]): AppLinks {
   const count = (does: LinkMove['does']) => moves.filter((move) => move.whose === 'app' && move.does === does).length;
   return { total: moves.filter((move) => move.whose === 'app').length, asks: count('asks'), closes: count('closes') };
}
