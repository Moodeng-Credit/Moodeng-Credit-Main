// New applicants of one day, in order, with what is good and what to watch for each (George 2026-12-24: "each day we get
// new users, do a ranking of them, notes on why good or bad, so emma can see who the new applicants are").
// Shown on /admin/new-applicants and posted at 09:00 Bangkok (loan-weekly-digest {"event": "new_applicants"}).
//
// - The facts come from public.admin_new_applicants. No AI is asked anything here: the notes are what their papers,
//   their own answers and our checks already say. What an AI saw in a photo or a video starts with "AI: ".
// - The order is how much is PROVEN and how little is open: job, pay seen, a history without betting, money left. It is
//   not a guess about who pays back (none of our scores could tell that so far), so no number is shown, only the place.
// - Nothing here approves, turns down or messages anyone. Pure.
import { type AskLink, askedWhen, isApplicantAsk, linkAnswer, linkAskedAt, linkIsOpen, linkLabels, linkNote } from './applicantAskWords.ts';
import type { GoalCheck, GoalCheckFailed } from './goalCheck.ts';
import { isCheckFlag } from './goalCheck.ts';
import { BANDS, type BandId, type IntakeAnswers, type IntakeRead } from './intakeCards.ts';
import { isMore } from './moreQuestions.ts';
import { type Applicant, countLine, type Group, GROUPS } from './newApplicantsList.ts';
import { preScreenCard, type PreScreenCardRow } from './preScreenCard.ts';
import { dateRange, money, short } from './teamCard.ts';

export type ApplicantScreen = {
   id: string;
   status: string;
   created_at: string;
   sent_at: string | null;
   last_at: string;
   score: number | null;
   questions: PreScreenCardRow['questions'];
   answers: PreScreenCardRow['answers'];
   draft_job: string | null;
   draft_videos: number | null;
   intake: IntakeAnswers | null;
   intake_reads: Partial<Record<string, IntakeRead>> | null;
   intake_result: { holds?: string[]; start?: number | null; leftOverPhp?: number | null; notYetReason?: string | null } | null;
   grade: PreScreenCardRow['grade'];
   auto_flags: string[] | null;
   loop?: { stopped?: string | null; thanked_for?: string | null; evaluated_through?: string | null } | null;
   last_ask: { at?: string | null; read?: string | null } | null;
   asked_at: string | null;
   decision: 'good' | 'not_fit' | null;
   decided_by: string | null;
   reason: string | null;
};
export type ApplicantRow = {
   user_id: string;
   name: string;
   username: string | null;
   facebook_name: string | null;
   signed_up_at: string;
   source: string | null;
   code: string | null;
   messenger: boolean;
   access: 'none' | 'approved' | 'rejected' | string | null;
   access_reason: string | null;
   blocked: boolean | null;
   id_check: boolean | null;
   call_at: string | null;
   borrowed: boolean;
   /** Papers on their account that came outside the pre-screening (a proof link, the app), newest first. */
   papers?: Array<{ type: string | null; at: string; from: string | null; to: string | null; net: number | null; decision: string | null; betting: boolean }>;
   twins: Array<{ user_id: string; username: string | null; created_at: string; access: string | null; applied: boolean }>;
   screen: ApplicantScreen | null;
};
export type ApplicantsDay = { day: string; people: ApplicantRow[]; days: Array<{ day: string; people: number; applied: number }> };

export const MAX_NOTES = 5;
const REASONS: Record<string, string> = {
   gambling: 'gambling',
   missed_calls: 'missed their calls',
   too_many_reschedules: 'moved their call too often',
   linked_account: 'linked to an account we turned down',
   income_costs: 'health costs too high for their income',
   no_papers: 'sent no papers',
   sample_paper: 'sent a made-up paper'
};

const isHistory = (type: string | null | undefined) => /_(history|statement)$/.test(type ?? '');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const stop = (s: string) => s.trim().replace(/[.\s]+$/, '');
const goalsOf = (g: PreScreenCardRow['grade']): GoalCheck['goals'] => {
   const c = (g?.goal_check ?? null) as GoalCheck | GoalCheckFailed | null;
   return c && !('failed' in c) ? (c.goals ?? []) : [];
};
const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3));
/** The same thing said twice in other words: half of the shorter line's words are in the other one. */
const says = (a: string, b: string) => {
   const [x, y] = [words(a), words(b)];
   return x.size > 0 && y.size > 0 && [...x].filter((w) => y.has(w)).length >= Math.min(x.size, y.size) * 0.5;
};
/** The checks are written for the card and for the AI: here in plain words, dates as "Nov 16". */
const plain = (s: string) =>
   s
      .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, (d) => dateRange(d, d) ?? d)
      .replace(/no ask time recorded,?\s*/i, '')
      .replace(/\s*\(big income \/ just testing us\)/i, '')
      .replace(/Two AI reads of this history gave very different totals\..*/, 'Two AI reads of their history gave very different totals: add it up yourself');
const pick = (lines: Array<string | null | undefined | false>): string[] => {
   const out: string[] = [];
   for (const l of lines) if (l && !out.some((o) => says(o, l))) out.push(short(stop(plain(l)), 190));
   return out;
};

/** "gambling", "Income doesn’t match": why they were turned down, in a few words. */
const whyNo = (r: ApplicantRow): string | null => {
   if (r.access_reason) return REASONS[r.access_reason] ?? r.access_reason.replace(/_/g, ' ');
   const own = r.screen?.reason?.trim();
   // "George 2026-12-13: Play Zone in their money history" → without who and when
   return own ? short(own.replace(/^\p{L}+ \d{4}-\d{2}-\d{2}:\s*/u, ''), 110) : null;
};
/** The papers that came later, in one line each. An empty betting flag there is not proof of no betting, so it isn't said. */
const laterPapers = (r: ApplicantRow) => {
   const all = r.papers ?? [];
   const history = all.find((p) => isHistory(p.type)) ?? null;
   const slip = all.find((p) => p.type === 'payslip') ?? null;
   const line = (p: NonNullable<ApplicantRow['papers']>[number] | null, what: string, more = '') => {
      const when = p && dateRange(p.from, p.to);
      return p ? `Sent ${what} on their account${when ? `, ${when}` : ''}${more}${p.decision === 'approved' ? ', approved' : ''}` : null;
   };
   return {
      history: line(history, 'a bank or GCash history'),
      slip: line(slip, 'a payslip', slip?.net ? `, ${money(slip.net)} take-home` : ''),
      betting: all.some((p) => p.betting) ? 'Betting in the papers on their account' : null
   };
};
const isNo = (r: ApplicantRow) => r.access === 'rejected' || r.screen?.decision === 'not_fit' || Boolean(r.blocked);

/** "2 of 3 photos couldn’t be checked for gambling": our check failed, nothing was found. */
const COULD_NOT_CHECK = /n[’']t (?:be )?(?:fully )?(?:checked|read)|not checked/i;

/** Finished, checked, and nobody said yes or no yet: the people on the sorting board. Pure. */
export const isWaiting = (r: ApplicantRow): boolean =>
   Boolean(r.screen?.sent_at) && r.screen?.status !== 'sent' && !r.screen?.decision && !isNo(r) && r.access !== 'approved' && !r.borrowed;

type Notes = { good: string[]; bad: string[]; job: string | null; loanFor: string | null; jobShown: boolean; payShown: boolean; clean: boolean; red: number };

const finishedNotes = (r: ApplicantRow, s: ApplicantScreen): Notes => {
   const g = s.grade ?? null;
   const card = preScreenCard({
      row: { name: r.name, questions: s.questions, answers: s.answers, intake: s.intake, intake_reads: s.intake_reads, grade: g },
      url: '',
      account: null,
      // the health hold has its own line below
      holds: (s.intake_result?.holds ?? []).filter((h) => h !== 'health'),
      buttons: []
   });
   const fact = (label: string) => card.facts.find((f) => f.label === label)?.value ?? null;
   const papers = card.facts.filter((f) => f.label === 'Proof' || f.label === 'Also').map((f) => f.value);
   const goals = goalsOf(g);
   const goal = (id: string) => goals.find((x) => x.goal === id) ?? null;
   const read = g?.income?.read ?? null;
   const reads = s.intake_reads ?? {};

   const slip = papers.find((p) => /^(\d+ payslips|payslip)\b/i.test(p)) ?? null;
   const landed = papers.find((p) => p.startsWith('Pay seen on it')) ?? null;
   const employer = read?.readable && read.doc_type === 'payslip' ? read.employer : null;
   const jobShown = Boolean(employer) || goal('work')?.result === 'proven';
   const payShown = goal('income') ? goal('income')?.result === 'proven' : Boolean(slip || landed);

   const history = [reads.gcash, reads.proof].find((x) => x?.readable && isHistory(x.doc_type) && (x.history?.lines ?? 0) > 0)?.history ?? null;
   const hasHistory = Boolean(history) || Boolean(read?.readable && isHistory(read.doc_type));
   const when = history ? dateRange(history.from, history.to) : read ? dateRange(read.period_start, read.period_end) : null;
   const betFound = Boolean(g?.gambling?.count) || Boolean((history?.bet as { count?: number } | undefined)?.count) || card.checks.some((c) => /gambl|betting/i.test(c) && !COULD_NOT_CHECK.test(c));
   const unread = Boolean(g?.gambling?.error || g?.gambling?.checked?.unread_scans || g?.gambling?.checked?.skipped) || /check for gambling/.test(fact('Not checked') ?? '');
   const clean = hasHistory && !betFound && !unread && Boolean(g?.gambling);

   const m = g?.medical as { loan_for?: string | null; who?: string | null; consistent?: boolean | null } | null | undefined;
   const health = m?.loan_for === 'future' || m?.loan_for === 'ongoing' || (s.intake_result?.holds ?? []).includes('health');
   const left = s.intake_result?.leftOverPhp ?? null;
   const side = s.intake?.side;
   const ownSide = side?.has === 'yes' && (side.from ?? []).some((x) => x !== 'family');
   const start = s.intake?.jobstart;
   // Lines about the same thing are said once: the check's own line first.
   const checks = card.checks.filter((c) => !/^A big or ongoing health cost/.test(c) && !/covers only 0 days/.test(c));
   const otherName = checks.some((c) => /in the name of/.test(c));
   const later = laterPapers(r);
   const flags = (s.auto_flags?.length ? s.auto_flags : (g?.flags ?? [])).filter(
      (f) => !/^\p{Extended_Pictographic}/u.test(f) && !/^medical:/.test(f) && !isCheckFlag(f) && !(betFound && /gambl|casino|bet/i.test(f)) && !/^The proof of income is weak/.test(f) && !/^no (proof|income|job proof)\b/i.test(f) && !(otherName && /\bnames?\b/i.test(f))
   );
   const twin = r.twins.find((t) => t.access === 'rejected') ?? r.twins[0];

   const bad = pick([
      ...checks,
      !betFound && later.betting,
      health && `The loan may go to a health cost${m?.who && m.who !== 'self' ? ` for their ${m.who}` : ''}: a person decides`,
      !slip && !landed && !payShown && !later.slip && (papers[0] === 'None sent' ? 'No proof of pay sent' : /^Sent \d+ file|locked PDF/.test(papers[0] ?? '') ? papers[0] : 'We have not seen their pay yet'),
      !hasHistory && !later.history && 'No bank or GCash history yet, so betting and spending are not checked',
      hasHistory && unread && !betFound && 'Our check could not read the whole history for betting: look yourself',
      start === 'lt4' && 'Says under 4 months in this job',
      left != null && left <= 0 && 'Nothing left each month after rent, bills and debts',
      twin && twinNote(twin),
      codeNote(r.code),
      ...flags.map((f) => cap(f.replace(/^borrowing to repay other loans\s*\((.*)\)$/i, 'Pays other loans: $1'))),
      ...goals.filter((x) => (x.goal === 'who' || x.goal === 'work') && x.result !== 'proven').map((x) => `AI: ${x.because}`)
   ]);
   const good = pick([
      employer ? `Payslip from ${short(employer, 50)}` : goal('work')?.result === 'proven' && `AI: ${goal('work')?.because}`,
      landed ? landed.replace(/^Pay seen on it: /, 'Pay seen arriving: ') : null,
      slip,
      !slip && !landed && payShown && `AI: ${goal('income')?.because}`,
      clean && `No betting in their history${when ? `, ${when}` : ''}`,
      !slip && !landed && later.slip,
      !hasHistory && later.history,
      left != null && left > 0 && `About ${money(left)} left each month after rent, bills and debts`,
      start === 'gt12' && 'Says more than a year in this job',
      start === '4to12' && 'Says 4 to 12 months in this job',
      ownSide && `Has a second income${side?.amount ? `, says about ${money(side.amount)} a month` : ''}`
   ]);
   return { good, bad, job: fact('Job'), loanFor: fact('Loan is for'), jobShown, payShown: Boolean(slip || landed || payShown || later.slip), clean: clean && !later.betting, red: card.tone === 'bad' ? 1 : 0 };
};

const twinNote = (t: ApplicantRow['twins'][number]) =>
   // no "@": telegram.ts would file the whole post under that account
   `Second account of the same person${t.username ? `: ${t.username}` : ''}${t.access === 'rejected' ? ', which we turned down' : t.applied ? ', which already applied' : t.access === 'approved' ? ', which is approved' : ', still empty'}`;
/** People who came with this code were asked by him for their loan money. */
const codeNote = (code: string | null) => (/^mahjid$/i.test(code ?? '') ? 'Came with Mahjid’s code: ask if anyone wanted money from them' : null);

/** Someone who stopped half-way: what they gave us so far. */
const startedNotes = (r: ApplicantRow, s: ApplicantScreen): Pick<Notes, 'good' | 'bad'> => {
   const h = Object.values(s.intake_reads ?? {}).find((x) => x?.readable && isHistory(x.doc_type));
   const bet = h?.history?.bet as { count?: number; days?: number; total?: number; names?: string[] } | undefined;
   const when = dateRange(h?.history?.from, h?.history?.to);
   const slip = Object.values(s.intake_reads ?? {}).find((x) => x?.readable && x.doc_type === 'payslip');
   const twin = r.twins.find((t) => t.access === 'rejected') ?? r.twins[0];
   const later = laterPapers(r);
   return {
      good: pick([
         s.draft_videos ? `Recorded ${s.draft_videos} video${s.draft_videos === 1 ? '' : 's'}` : null,
         slip ? `Sent a payslip${slip.monthly_php ? `: about ${money(slip.monthly_php)} a month` : ''}` : null,
         h ? `Sent a history${when ? `, ${when}` : ''}${bet && !bet.count ? ', no betting seen' : ''}` : null,
         !slip && later.slip,
         !h && later.history
      ]),
      bad: pick([
         bet?.count ? `Betting in their history: ${(bet.names ?? []).slice(0, 3).join(', ')}${bet.total ? `, ${money(bet.total)}` : ''}` : later.betting,
         twin && twinNote(twin),
         codeNote(r.code)
      ])
   };
};

const standingOf = (r: ApplicantRow, group: Group, now: number): Applicant['standing'] => {
   const s = r.screen;
   if (group === 'no') {
      const why = whyNo(r);
      return { tone: 'bad', text: `Turned down${why ? `: ${why}` : ''}` };
   }
   if (r.borrowed) return { tone: 'good', text: 'Has a loan' };
   if (r.access === 'approved') return { tone: 'good', text: 'Approved' };
   if (s?.decision === 'good') return { tone: 'good', text: r.call_at ? 'Good fit, call booked' : 'Good fit' };
   if (group === 'started') return { tone: 'plain', text: 'Not finished' };
   if (group === 'signed_up') return { tone: 'plain', text: 'Signed up' };
   if (s?.status === 'failed') return { tone: 'warn', text: FAILED };
   if (s?.status === 'sent') return { tone: 'plain', text: 'Being checked' };
   // Answered = their reply to this question was read or thanked for, or the questions were stopped (preScreenLoop.ts).
   const asked = s?.asked_at ? Date.parse(s.asked_at) : NaN;
   const answered = Boolean(s?.loop?.stopped) || s?.loop?.thanked_for === s?.asked_at || Date.parse(s?.loop?.evaluated_through ?? '') >= asked || Date.parse(s?.last_ask?.at ?? '') >= asked;
   if (Number.isFinite(asked) && !answered && now - asked < 3 * 86_400_000) return { tone: 'plain', text: 'We asked them, waiting for an answer' };
   return { tone: 'warn', text: WAITS };
};

const WAITS = 'Waiting for your yes or no';
const FAILED = 'Our check failed: look yourself';
/**
 * What we asked them through a link (the board's "Ask them", or the team's own proof link) and what came back, on the
 * people nobody decided yet. Asking never takes someone off the board. Pure.
 */
export const withAsks = (list: Applicant[], links: AskLink[], now: number): Applicant[] => {
   const newest = new Map<string, AskLink>();
   for (const l of links) {
      const other = newest.get(l.user_id);
      if (!other || Date.parse(linkAskedAt(l)) > Date.parse(linkAskedAt(other))) newest.set(l.user_id, l);
   }
   return list.map((a) => {
      const link = newest.get(a.userId);
      if (!link || (a.group !== 'good' && a.group !== 'ask') || (a.standing.text !== WAITS && a.standing.text !== FAILED && !/^We asked them/.test(a.standing.text))) return a;
      const note = linkNote(link);
      const what = [...linkLabels(link.items), ...(note ? [`then: ${note}`] : [])].join('; ');
      const answer = link.submitted_at ? short(linkAnswer(link), 500) || 'Open the person to see it' : null;
      const when = `Asked ${note ? 'again ' : ''}${askedWhen(linkAskedAt(link), now)}`;
      if (linkIsOpen(link, now))
         return { ...a, standing: { tone: 'plain', text: `${when}, no answer yet` }, page: { asked: short(what, 300), answer } };
      const ours = isApplicantAsk(link.items);
      // Ours stays in view after "OK" on the proof page (reviewed): the yes or no is still to come.
      if (link.submitted_at && (link.status === 'submitted' || (ours && link.status === 'reviewed')))
         return {
            ...a,
            // A link of another kind (the papers for a loan request) does not change what we wait for.
            standing: ours ? { tone: 'warn', text: 'They answered: your yes or no' } : a.standing,
            page: { asked: short(what, 300), answer }
         };
      // The link ran out: that they never answered is worth knowing before a yes or no.
      if (link.status === 'open')
         return { ...a, standing: { tone: 'warn', text: `${when}, never answered: your yes or no` }, page: { asked: short(what, 300), answer } };
      return a;
   });
};

/** public.betting_goals: the questions our AI asks on Messenger until all are answered (bettingGoal.ts, moreQuestions.ts). */
export type BettingRow = {
   user_id: string;
   matter: string;
   state: 'open' | 'asked' | 'done' | 'person';
   goals: Array<{ key?: string; label: string; state: string }> | null;
   asked_at: string | null;
   ended_at: string | null;
};
/** Never "your yes or no" alone while a betting question is open. A newer question of the team goes first. Pure. */
export const withBetting = (list: Applicant[], rows: BettingRow[], links: AskLink[], now: number): Applicant[] =>
   list.map((a) => {
      const r = rows.find((x) => x.user_id === a.userId && x.matter !== 'link' && x.matter !== 'none');
      const left = (r?.goals ?? []).filter((g) => g.state === 'open').map((g) => g.label).join(', ');
      if (!r || !left || (a.group !== 'good' && a.group !== 'ask')) return a;
      const last = Date.parse(r.ended_at ?? r.asked_at ?? '') || 0;
      if (r.state !== 'open' && links.some((l) => l.user_id === a.userId && linkIsOpen(l, now) && Date.parse(linkAskedAt(l)) > last)) return a;
      const what = (r.goals ?? []).some((g) => isMore(g.key ?? '')) ? 'Questions' : 'Betting questions';
      const text = {
         open: `${what} still open: ${left}. Our AI asks them on Messenger next`,
         asked: `Asked on Messenger ${r.asked_at ? askedWhen(r.asked_at, now) : ''}, no answer yet. ${what} still open: ${left}`,
         person: `${what} not answered: ${left}. Your yes or no`,
         done: ''
      }[r.state];
      return text ? { ...a, standing: { tone: r.state === 'person' ? ('warn' as const) : ('plain' as const), text } } : a;
   });

const earnsOf = (i: IntakeAnswers | null | undefined) => (i?.band && BANDS[i.band as BandId] ? `says ${BANDS[i.band as BandId].short} a month` : null);

/** Everyone of the day, best first inside each group. Pure. */
export const rankApplicants = (rows: ApplicantRow[], now: number): Applicant[] => {
   const order = GROUPS.map((g) => g.id);
   const list = rows.map((r) => {
      const s = r.screen;
      const finished = Boolean(s?.sent_at);
      const n: Notes = {
         good: pick([laterPapers(r).slip, laterPapers(r).history]),
         bad: pick([laterPapers(r).betting, r.twins[0] && twinNote(r.twins[0]), codeNote(r.code)]),
         job: s?.draft_job ? short(s.draft_job, 80) : null,
         loanFor: null,
         jobShown: false,
         payShown: false,
         clean: false,
         red: 0,
         ...(s ? safely(() => (finished ? finishedNotes(r, s) : startedNotes(r, s)), r.user_id) : {})
      };
      const yes = r.access === 'approved' || s?.decision === 'good' || r.borrowed;
      const proven = n.jobShown && n.payShown && n.clean && !n.bad.length;
      const group: Group = isNo(r) ? 'no' : !s ? 'signed_up' : !finished ? (n.job || n.good.length || n.bad.length || s.intake ? 'started' : 'signed_up') : yes || proven ? 'good' : 'ask';
      const points =
         (n.jobShown ? 3 : 0) + (n.payShown ? 3 : 0) + (n.clean ? 3 : 0) + ((s?.intake_result?.leftOverPhp ?? 0) > 0 ? 1 : 0) - n.red * 5 - n.bad.length + (finished ? 0 : n.good.length + (n.job ? 1 : 0));
      const row: Applicant = {
         userId: r.user_id,
         screenId: s?.id ?? null,
         name: r.name,
         username: r.username,
         group,
         place: null,
         standing: standingOf(r, group, now),
         job: n.job,
         earns: earnsOf(s?.intake),
         loanFor: n.loanFor,
         good: n.good.slice(0, MAX_NOTES),
         bad: n.bad.slice(0, MAX_NOTES),
         asked: s?.last_ask?.read ? (/^no reply$/i.test(s.last_ask.read.trim()) ? 'No reply to our questions' : short(s.last_ask.read, 260)) : null,
         code: r.code,
         messenger: r.messenger,
         signedUpAt: r.signed_up_at,
         appliedAt: s?.sent_at ?? null,
         lastAt: s?.last_at ?? r.signed_up_at
      };
      return { row, points, score: s?.score ?? 0 };
   });
   list.sort((a, b) => order.indexOf(a.row.group) - order.indexOf(b.row.group) || b.points - a.points || b.score - a.score || a.row.lastAt.localeCompare(b.row.lastAt));
   let place = 0;
   return list.map(({ row }) => ({ ...row, place: row.group === 'good' || row.group === 'ask' ? ++place : null }));
};

/** Odd saved data never takes the whole list down: that person is shown without notes. */
const safely = <T extends object>(build: () => T, id: string): T | { bad: string[] } => {
   try {
      return build();
   } catch (err) {
      console.error('new applicants: notes failed for', id, err instanceof Error ? err.message : err);
      return { bad: ['Their notes could not be written here: open them'] };
   }
};

export const APPLICANTS_URL = 'https://moodeng.app/admin/new-applicants';
export const SORT_URL = `${APPLICANTS_URL}?view=sort`;
const POST_NOTES = 3;
const dayWords = (day: string) => new Date(`${day}T12:00:00+07:00`).toLocaleDateString('en-GB', { timeZone: 'Asia/Bangkok', weekday: 'long', day: 'numeric', month: 'long' });

/** The Telegram post for one day; null = nobody new. Pure. */
export const applicantsText = (list: Applicant[], day: string): string | null => {
   if (!list.length) return null;
   const of = (g: Group) => list.filter((a) => a.group === g);
   const about = (a: Applicant) => [a.job, a.earns].filter(Boolean).join(', ');
   const person = (a: Applicant) =>
      [
         `${a.place}. ${a.name} (${a.standing.text})`,
         about(a) ? `   ${short(about(a), 110)}` : null,
         ...a.good.slice(0, POST_NOTES).map((x) => `   👍 ${short(x, 120)}`),
         ...a.bad.slice(0, POST_NOTES).map((x) => `   👀 ${short(x, 120)}`)
      ]
         .filter(Boolean)
         .join('\n');
   const names = (l: Applicant[], max = 12) => `${l.slice(0, max).map((a) => a.name).join(', ')}${l.length > max ? ` and ${l.length - max} more` : ''}`;
   const ranked = [...of('good'), ...of('ask')];
   return [
      `🆕 New applicants, ${dayWords(day)}\n${countLine(list)}`,
      ranked.length ? ranked.map(person).join('\n\n') : 'Nobody finished the questions.',
      of('no').length ? `❌ Turned down\n${of('no').map((a) => `• ${a.name}${a.standing.text === 'Turned down' ? '' : a.standing.text.replace(/^Turned down/, '')}`).join('\n')}` : null,
      of('started').length ? `✏️ Started, not finished\n${of('started').map((a) => `• ${a.name}${about(a) ? `: ${short(about(a), 80)}` : ''}`).join('\n')}` : null,
      of('signed_up').length ? `👋 Only signed up (${of('signed_up').length}): ${names(of('signed_up'))}` : null
   ]
      .filter(Boolean)
      .join('\n\n');
};

/** Buttons that open the ranked people's answers, two on a row. Pure. */
export const applicantButtons = (list: Applicant[], max = 8): Array<Array<{ text: string; url: string }>> => {
   const all = list
      .filter((a) => a.place && a.screenId)
      .slice(0, max)
      .map((a) => ({ text: `${a.place}. ${short(a.name, 28)}`, url: `https://moodeng.app/admin/pre-screening?screen=${a.screenId}` }));
   return all.flatMap((_, i) => (i % 2 ? [] : [all.slice(i, i + 2)]));
};

/** Telegram takes 4096 letters: split between people, never inside one. Pure. */
export const postParts = (text: string, max = 3900): string[] => {
   const out: string[] = [];
   for (const block of text.split('\n\n').flatMap((b) => (b.length <= max ? [b] : (b.match(new RegExp(`[\\s\\S]{1,${max}}`, 'g')) ?? [])))) {
      const last = out[out.length - 1];
      if (last != null && last.length + block.length + 2 <= max) out[out.length - 1] = `${last}\n\n${block}`;
      else out.push(block);
   }
   return out;
};
