// How far a person has come, as a line of dots (George, 2026-12-27: "a line with dots on it, and each dot's a different
// color, and each dot is labeled"). One rule for Admin → Stuck people, its box on Home, the person page and the update we
// send. Facts: public.admin_people_paths (migration 20261227100000). Pure, no imports: the browser uses this file too.

export const PATH_KEYS = ['signup', 'messenger', 'interview', 'payslip', 'history', 'bills', 'yes', 'call', 'id', 'request', 'funded'] as const;
export type PathKey = (typeof PATH_KEYS)[number];

/**
 * done = finished · missing = they still have to do it · checking = with our system, or on its way · person = somebody on
 * the team has to look · later = not asked yet · none = not needed for them
 */
export type PathState = 'done' | 'missing' | 'checking' | 'person' | 'later' | 'none';
export type PathDot = {
   key: PathKey;
   /** Under the dot. */
   label: string;
   /** In full, for the opened row and for a screen reader. */
   name: string;
   state: PathState;
   /** The dot they stand on. */
   here: boolean;
   /** What there is to say about it, in a few words. '' = nothing. */
   words: string;
};
export type PersonPath = {
   dots: PathDot[];
   here: PathKey | null;
   done: number;
   /** Dots that are not done and not "not needed". */
   left: number;
   total: number;
};

type Paper = { id: string; tone: string; name?: string | null; words?: string | null; asked?: boolean };
/** One person, as public.admin_people_paths returns them. */
export type PathFacts = {
   user_id: string;
   stage: string;
   blocker?: string | null;
   whose?: string | null;
   contact?: string | null;
   interview_sent?: boolean;
   interview_graded?: boolean;
   answered?: number | null;
   total?: number | null;
   papers_known?: boolean;
   papers_pass?: boolean;
   papers?: Paper[] | null;
   yes?: boolean;
   call_at?: string | null;
   call_outcome?: string | null;
   id_ok?: boolean;
   request?: boolean;
   had_loan?: boolean;
   wrote_at?: string | null;
   update?: { at: string; by?: string | null; ways?: string[] | null } | null;
};

const NAMES: Record<PathKey, [label: string, name: string]> = {
   signup: ['Signed up', 'Signed up, first questions'],
   messenger: ['Messenger', 'Messenger connected'],
   interview: ['Interview', 'Interview'],
   payslip: ['Payslip', 'Payslip (income proof)'],
   history: ['GCash or bank', 'GCash or bank statement'],
   bills: ['Bills', 'Bills and other papers'],
   yes: ['Our yes', 'Our yes'],
   call: ['Call', 'Video call'],
   id: ['ID', 'ID check'],
   request: ['Request', 'Loan request sent'],
   funded: ['Funded', 'Loan funded']
};
export const pathLabel = (key: PathKey): string => NAMES[key][0];
export const isPathKey = (key: string | null | undefined): key is PathKey => (PATH_KEYS as readonly string[]).includes(key ?? '');

// The steps of app_private.person_stage, in the order a person moves.
const ORDER = ['signup', 'contact', 'interview_start', 'interview_open', 'grading', 'decision', 'asked', 'book_call', 'call', 'form', 'papers', 'team_check', 'board', 'active'];
const at = (stage: string) => ORDER.indexOf(stage);

const GROUP: Record<string, PathKey> = { papers_history: 'history', papers_payslips: 'payslip', papers_pay_lands: 'payslip' };
const groupOf = (paper: Paper): PathKey => GROUP[paper.id] ?? 'bills';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric' });
type Said = { state: PathState; words: string };
const said = (state: PathState, words = ''): Said => ({ state, words });

/** Payslip, GCash or bank, bills: what is missing first, then what waits for us, then what is being read. */
function paperDot(f: PathFacts, key: PathKey, step: number): Said {
   if (f.papers_pass) return said('none', 'let go on without it');
   const mine = (f.papers ?? []).filter((p) => groupOf(p) === key);
   const early = step >= 0 && step < at('grading');
   if (!mine.length) {
      if (f.papers_known === false) return said('none', 'not asked for');
      // The loan form asks for the electric bill on every request.
      return step < at('papers') && key === 'bills' ? said('later', 'the loan form asks for it') : said('none', 'not asked for');
   }
   const line = (list: Paper[]) => list.map((p) => [p.name, p.words].filter(Boolean).join(': ')).join('; ');
   const theirs = mine.filter((p) => p.tone === 'theirs');
   const ours = mine.filter((p) => p.tone === 'ours');
   const reading = mine.filter((p) => p.tone === 'reading');
   // The interview asks for the papers at its end: before that nobody is behind with them.
   if (theirs.length && early && !theirs.some((p) => p.asked)) return said('later', 'the interview asks for it');
   if (theirs.length) return said('missing', line([...theirs, ...ours, ...reading]));
   if (ours.length) return early ? said('checking', 'sent, we look after the interview') : said('person', line([...ours, ...reading]));
   if (reading.length) return said('checking', line(reading));
   return said('done', line(mine));
}

function callDot(f: PathFacts, step: number, now: number): Said {
   if (f.stage === 'call' || f.stage === 'book_call') {
      switch (f.blocker) {
         case 'call_booked':
            return said('checking', f.call_at ? `booked for ${day(f.call_at)}` : 'booked');
         case 'call_missed':
            return said('missing', 'they missed it');
         case 'call_no_outcome':
            return said('person', 'the time passed, nobody marked how it went');
         case 'call_done_no_decision':
            return said('person', 'done, waiting for your yes or no');
         case 'call_slot_released':
            return said('missing', 'their time was given up, no new one booked');
         default:
            return said('missing', 'not booked');
      }
   }
   if (f.call_outcome === 'attended') return said('done', f.call_at ? day(f.call_at) : '');
   if (f.call_at && Date.parse(f.call_at) > now) return said('checking', `booked for ${day(f.call_at)}`);
   return step >= at('form') ? said('none', 'went on without one') : said('later');
}

/** Every dot of one person. A step this file does not know: the facts still show, and no dot is marked "here". Pure. */
export function personPath(f: PathFacts, now: number): PersonPath {
   const step = at(f.stage);
   const known = step >= 0;
   const past = (stage: string) => known && step > at(stage);
   const active = f.stage === 'active';
   const dots = {} as Record<PathKey, Said>;

   dots.signup = f.stage === 'signup' ? said('missing', 'first questions not finished') : said('done');
   dots.messenger =
      f.contact === 'messenger'
         ? said('done')
         : f.contact === 'whatsapp'
           ? said('done', 'by WhatsApp')
           : f.stage === 'contact'
             ? said('missing', 'not connected')
             : f.stage === 'signup'
               ? said('later')
               : said('none', 'went on without it');
   if (f.stage === 'interview_start') dots.interview = said('missing', 'never opened');
   else if (f.stage === 'interview_open') {
      const count = typeof f.answered === 'number' && typeof f.total === 'number' && f.answered > 0 && f.answered < f.total;
      dots.interview = said('missing', f.blocker === 'nothing_answered' ? 'opened, nothing answered' : count ? `${f.answered} of ${f.total} answered` : 'started, not sent');
   } else if (f.stage === 'signup' || f.stage === 'contact') dots.interview = said('later');
   else if (f.stage === 'grading') dots.interview = f.whose === 'us' ? said('person', 'sent, our AI could not grade it') : said('checking', 'sent, our AI is reading it');
   else dots.interview = f.interview_sent ? said('done') : said('none', 'joined before there was one');

   for (const key of ['payslip', 'history', 'bills'] as const) dots[key] = paperDot(f, key, step);

   if (f.stage === 'decision' && f.blocker === 'answer_not_read') dots.yes = said('person', 'they answered, nobody has looked');
   else if (f.yes || active) dots.yes = said('done');
   else if (f.stage === 'decision') dots.yes = said('person', 'waiting for your yes or no');
   else if (f.stage === 'asked') {
      const papersFirst = (['payslip', 'history', 'bills'] as const).some((k) => dots[k].state === 'missing');
      dots.yes = f.whose === 'us' ? said('person', 'they can’t get what we asked') : papersFirst ? said('later', 'after their papers') : said('missing', 'we asked, no answer yet');
   }
   else dots.yes = past('call') ? said('person', 'no yes on record') : said('later');

   dots.call = active ? (f.call_outcome === 'attended' ? said('done') : said('none', 'went on without one')) : callDot(f, step, now);
   dots.id = f.id_ok ? said('done') : active ? said('none') : step >= at('form') ? said('missing', 'the loan form asks for it') : said('later', 'the loan form asks for it');

   if (active) dots.request = said('done');
   else if (f.stage === 'form') dots.request = said('missing', f.blocker === 'request_expired' ? 'the last one ran out after 7 days' : 'not sent');
   else if (f.stage === 'team_check') dots.request = f.whose === 'us' ? said('person', 'sent, held for our check') : said('checking', 'sent, being checked');
   else if (f.request) dots.request = said('done', f.stage === 'board' ? 'on the board' : 'sent');
   else dots.request = f.stage === 'papers' ? said('missing', 'not sent') : said('later');
   dots.funded = active ? said('done') : f.stage === 'board' ? said('checking', 'on the board, no lender yet') : said('later', f.had_loan ? 'had a loan before' : '');

   const here = hereOf(f, dots);
   const list = PATH_KEYS.map((key): PathDot => ({ key, label: NAMES[key][0], name: NAMES[key][1], ...dots[key], here: key === here }));
   const total = list.filter((d) => d.state !== 'none').length;
   const done = list.filter((d) => d.state === 'done').length;
   return { dots: list, here, done, left: total - done, total };
}

/** The dot they stand on, from the step of person_stage. */
function hereOf(f: PathFacts, dots: Record<PathKey, Said>): PathKey | null {
   const paper = (states: PathState[]) => states.flatMap((s) => (['payslip', 'history', 'bills'] as const).filter((k) => dots[k].state === s))[0];
   switch (f.stage) {
      case 'signup':
         return 'signup';
      case 'contact':
         return 'messenger';
      case 'interview_start':
      case 'interview_open':
      case 'grading':
         return 'interview';
      case 'decision':
         return 'yes';
      case 'asked':
         return paper(['missing']) ?? 'yes';
      case 'book_call':
      case 'call':
         return 'call';
      case 'form':
         return 'request';
      case 'papers':
         return paper(['missing', 'checking', 'person']) ?? 'request';
      case 'team_check':
         return 'request';
      case 'board':
         return 'funded';
      default:
         return null;
   }
}
