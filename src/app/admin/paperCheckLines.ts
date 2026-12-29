// What the paper checks found (supabase/functions/_shared/paperChecks.ts), in the team's words, for Admin → Requests.
// Facts: public.admin_paper_checks (migration 20261218120000). Pure.
//
// And what NOBODY checked (migrations 20261225216000 and 20261225221000, George 2026-12-25): history
// photos not read for betting, a name a late read left on a photo, a paper our AI could not read. The card with the
// Approve button did not say so before. These lines come first, and the
// Approve step says them again (approveWarnings). The words are here and nowhere else: the Requests list and the request
// card on a person's page both read checkLines.
import { holdWords, loanWords, looksUnreal, type PaperChecks } from '../../../supabase/functions/_shared/paperChecks';
import { bettingView } from '../../../supabase/functions/_shared/photoGambling';
import { statementApp } from '../../../supabase/functions/_shared/statementWords';

/** One paper from the last 90 days with a failed check, or with loans on it. settled = the team already looked at it. */
export type PaperCheck = { type: string | null; sent_at: string; doc: string | null; settled: boolean | null; checks: PaperChecks };

/** One paper from the last 90 days that nobody fully checked (app_private.paper_not_checked). */
export type NotChecked = {
   /** statement = a money history from the statement step; income = a proof of income; link = a history on a proof link;
    * interview = history photos from the sign-up interview that are in no statement. */
   paper: 'statement' | 'income' | 'link' | 'interview';
   sent_at: string;
   /** A statement's app ("maya"). */
   app?: string | null;
   /** A proof of income's kind ("gcash_history"); none when it was never read. */
   type?: string | null;
   doc?: string | null;
   /** History photos, counted in SQL as app_private.statement_facts counts them: photoGambling.bettingView reads these. */
   gambling_photos?: number | null;
   gambling_unchecked?: number | null;
   /** Names a read saw that may be betting: the team looks. */
   gambling_ai?: string[] | null;
   /** A proof of income: the read's own flags (incomeDocPhotos.ts), in its words. */
   notes?: Array<{ code: string; detail: string }> | null;
   /** A PDF: not every page was read (mostly a long one), and its text was not searched for betting names. */
   pages_unread?: boolean | null;
   /** Our AI could not read the paper at all (unreadPapers.ts), or has not yet: `state`. */
   unread?: boolean | null;
   /** reading = just sent; stopped = the read never finished. None = it failed. */
   state?: 'reading' | 'stopped' | null;
   /** The interview: how many photos, and whether the first read compared the rows with our betting list. */
   photos?: number | null;
   rows_checked?: boolean | null;
   /** It is tried again by itself: photos by the late read (statementPhotoRecheck.ts), a paper by paperRetry.ts. */
   auto?: boolean | null;
   /** A history they have not sent yet: the late read starts once they do. */
   unsent?: boolean | null;
   /** A proof link: what we asked for there, in the words they saw. */
   asked?: string | null;
   /** A proof link nobody read for betting: how many history files. */
   history_files?: number | null;
   /** A proof link read in part: what could not be checked (proofBets.ts). */
   part?: string | null;
};

/** The parts of a person's facts the lines are made from (PipelineFacts and UnsentWhy both carry them). */
export type PaperFacts = {
   checks?: PaperCheck[];
   not_checked?: NotChecked[];
   /** public.admin_paper_checks could not be read: nothing here is an all-clear. */
   checks_failed?: boolean;
};

/** What one read of public.admin_paper_checks gave, for everyone asked about. */
export type PaperChecksLoad = {
   people: Record<string, PaperCheck[]>;
   not_checked: Record<string, NotChecked[]>;
   failed?: boolean;
   /** The database's time of this read: sent back with an approval. */
   at?: string | null;
};

/** One person's part of that read, put on their facts. Pure. */
export const withPaperChecks = <T extends object>(facts: T, userId: string, load: PaperChecksLoad): T & PaperFacts => ({
   ...facts,
   ...(load.people[userId] ? { checks: load.people[userId] } : {}),
   ...(load.not_checked[userId] ? { not_checked: load.not_checked[userId] } : {}),
   ...(load.failed ? { checks_failed: true } : {})
});

export type CheckLine = {
   label: string;
   words: string;
   tone: 'wait' | 'info';
   /** Nobody checked it: the fact in a few words, for the Approve step to say again. */
   open?: string;
   /** The paper may not be real at all (paperChecks.looksUnreal, George 2026-12-29): red, first, and said again at Approve. */
   red?: true;
};

const TYPE: Record<string, string> = {
   payslip: 'Payslip',
   coe: 'Work certificate',
   contract: 'Contract',
   salary_notice: 'Salary notice',
   gcash_history: 'GCash history',
   maya_history: 'Maya history',
   bank_statement: 'Bank statement',
   gig_earnings: 'Rider earnings',
   seller_payout: 'Seller earnings',
   freelance_earnings: 'Online work earnings',
   remittance: 'Money sent to them',
   business_permit: 'Business permit',
   sss_contributions: 'SSS contributions'
};
const typeWord = (t: string | null) => TYPE[t ?? ''] ?? 'Bill or other paper';
const HISTORY = new Set(['gcash_history', 'maya_history', 'bank_statement']);
/** The paper on the loan form a kind of document is for. */
const rowOf = (t: string | null): string[] =>
   HISTORY.has(t ?? '') ? ['papers_history'] : t === 'other' || !t ? ['papers_bill', 'papers_electric'] : ['papers_payslips'];

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric' });
const failed = (c: PaperCheck) => Boolean(c.checks?.hold?.length) && !c.settled;

/** Why a paper waits for us: the checks that failed on the papers of that kind. Same words once. Pure. */
export const failedOn = (paperId: string, checks: readonly PaperCheck[] | null | undefined): string[] => [
   ...new Set((checks ?? []).filter((c) => failed(c) && rowOf(c.type).includes(paperId)).flatMap((c) => holdWords(c.checks)))
];

// ── What nobody checked ────────────────────────────────────────────────────────────────────────────────
/** While the late read still tries the photos (after 0, 2, 8 and 24 hours), before it may start, and once it will not. */
const PHOTOS_WAIT = 'Open the photos and look, or wait: our reader tries them again by itself, which can take up to a day.';
const PHOTOS_UNSENT = 'They have not sent this history yet: our reader tries the photos after they do. Open the photos and look.';
const PHOTOS_LOOK = 'Our reader will not read them by itself. Open the photos and look.';
const LINK_LOOK = 'Open the files on the proof link and look.';
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A flag's words without the sign in front ("🎰 May be betting…"). */
const plain = (s: string) => s.replace(/^[^\p{L}\p{N}“"(]+/u, '').trim();

/** Never a name left out without saying so. */
const maybeWords = (names: readonly string[]) =>
   `may be betting, please look: ${names.slice(0, 8).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}`;

/** One paper nobody fully checked, in words: what is open, and what to do about it. Pure. */
const openLines = (o: NotChecked): CheckLine[] => {
   const line = (label: string, open: string, words: string): CheckLine => ({ label, words, tone: 'wait', open });
   if (o.paper === 'statement') {
      const label = `${statementApp(o.app)} history, ${day(o.sent_at)}`;
      // The same counting as every other screen (photoGambling.ts), on the numbers SQL counted.
      const v = bettingView(o);
      const out: CheckLine[] = [];
      if (v.unchecked) {
         const fact = `${v.photos > 1 ? `${v.unchecked} of ${v.photos} photos` : '1 photo'} not checked for betting${o.auto || o.unsent ? ' yet' : ''}`;
         out.push(line(label, fact, `${fact}. ${o.auto ? PHOTOS_WAIT : o.unsent ? PHOTOS_UNSENT : PHOTOS_LOOK}`));
      }
      if (v.maybe.length) {
         const fact = maybeWords(v.maybe);
         out.push(line(label, fact, capital(fact)));
      }
      if (o.pages_unread) {
         const fact = 'some pages of the PDF were not checked for betting';
         out.push(line(label, fact, `${capital(fact)}: our reader did not get to them. Open it and look.`));
      }
      return out;
   }
   if (o.paper === 'interview') {
      const fact = `${o.photos === 1 ? '1 photo' : `${o.photos ?? 0} photos`} not checked ${o.rows_checked ? 'line by line ' : ''}for betting`;
      const more = o.rows_checked ? ' Our first read only looked for the names on our list.' : '';
      return [line(`Money history from the sign-up interview, ${day(o.sent_at)}`, fact, `${fact}.${more} Open the photos and look.`)];
   }
   if (o.paper === 'link') {
      const label = `${o.asked?.trim() || 'Money history'} (proof link), ${day(o.sent_at)}`;
      const out: CheckLine[] = [];
      if (o.history_files) {
         const fact = `${o.history_files} ${o.history_files === 1 ? 'file' : 'files'} not checked for betting`;
         out.push(line(label, fact, `${fact}. ${LINK_LOOK}`));
      }
      if (o.part)
         out.push(line(label, 'not everything was checked for betting', `Not everything was checked for betting: ${o.part}. ${LINK_LOOK}`));
      if (o.gambling_ai?.length) {
         const fact = maybeWords(o.gambling_ai);
         out.push(line(label, fact, capital(fact)));
      }
      return out;
   }
   const label = `${o.type ? typeWord(o.type) : 'Proof of income'}, ${day(o.sent_at)}`;
   if (o.unread) {
      if (o.state === 'reading')
         return [line(label, 'not read yet', 'Our AI is reading it now. Load the page again in a few minutes, or open it and look.')];
      if (o.state === 'stopped' && !o.auto)
         return [
            line(label, 'nobody has read it yet', 'Nobody has read it yet, and our AI will not try again by itself. Open it and look.')
         ];
      return [
         o.auto
            ? line(label, 'not read yet', 'Not read yet: our AI will try again by itself. Open it and look, or wait.')
            : line(label, 'our AI could not read it', 'Our AI could not read it. Open it and look.')
      ];
   }
   // Photos not read come before a name that may be betting. The words are the read's own (incomeDocPhotos.ts).
   const notes = [...(o.notes ?? [])].sort((a, b) => Number(a.code !== 'gambling_not_checked') - Number(b.code !== 'gambling_not_checked'));
   return notes.flatMap((n) => {
      const words = plain(n.detail ?? '');
      return words
         ? [line(label, n.code === 'gambling_not_checked' ? 'not checked for betting' : 'may be betting, please look', words)]
         : [];
   });
};

/** When the checks themselves could not be read: an empty list would look like "nothing found". */
const NOT_LOADED: CheckLine = {
   label: 'Our checks',
   words: 'Could not be loaded just now. Load the page again before you approve.',
   tone: 'wait',
   open: 'could not be loaded'
};

/**
 * A paper that may not be real comes first, in red. Then what nobody checked (amber, with what to do), then every failed
 * check and every payslip's loans, newest first, the same line once. Pure.
 */
export const checkLines = (f: PaperFacts | null | undefined): CheckLine[] => {
   const out = new Map<string, CheckLine>();
   const put = (l: CheckLine) => {
      if (!out.has(`${l.label}|${l.words}`)) out.set(`${l.label}|${l.words}`, l);
   };
   if (f?.checks_failed) put(NOT_LOADED);
   // Papers of one day with the same words are one line that says how many, or whoever decides opens one and stops there.
   const open = (f?.not_checked ?? []).flatMap(openLines);
   const same = (l: CheckLine) => open.filter((x) => x.label === l.label && x.words === l.words).length;
   for (const l of open) put(same(l) > 1 ? { ...l, label: `${l.label} (${same(l)} papers)` } : l);
   for (const c of f?.checks ?? []) {
      const label = `${typeWord(c.type)}, ${day(c.sent_at)}`;
      if (failed(c))
         put({ label, words: holdWords(c.checks).join('; '), tone: 'wait', ...(looksUnreal(c.checks) ? { red: true as const } : {}) });
      const loans = c.checks?.loans ? loanWords(c.checks) : null;
      if (loans) put({ label, words: loans, tone: 'info' });
   }
   const lines = [...out.values()];
   return [...lines.filter((l) => l.red), ...lines.filter((l) => !l.red)];
};

/** The question under them. Approving stays possible: the team decides. */
export const APPROVE_ANYWAY = 'Approve anyway?';
/** What the Approve step says again before the yes: a paper that may not be real, and each one nobody checked. [] = nothing. Pure. */
export const approveWarnings = (lines: readonly CheckLine[]): string[] =>
   lines.flatMap((l) => (l.red ? [`🔴 ${l.label}: ${l.words}`] : l.open ? [`${l.label}: ${l.open}`] : []));
