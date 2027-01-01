// What one person sent, the rules it set off, and how that ended, from what is saved on them. Pure.
// Only marks that were really saved are shown: a rule without a mark is "no mark", never "passed".
import type { PipelineFacts } from '@/app/admin/requestPipeline';
import { type Effect, OTHER, type Rule, ruleForLine, RULES } from '@/app/admin/rulesMap/rulesCatalog';
import { paperLine } from '@/app/admin/unsentWhy';

export type SentItem = { id: string; name: string; /** What it is and what the AI read on it. */ lines: string[] };
/** One rule that went off: the line it left, and what they sent that set it off. */
export type Hit = { rule: Rule; from: string; lines: string[] };
export type Outcome = {
   words: string;
   detail: string;
   tone: 'good' | 'bad' | 'wait';
   /** Who had the last word. 'rule' only when the saved reason says a rule did it. */
   by: 'rule' | 'ai' | 'person' | 'nobody';
   ruleIds: string[];
};
export type PersonMap = { name: string; sent: SentItem[]; hits: Hit[]; outcome: Outcome };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strings = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string' && x.trim() !== '');
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const peso = (v: unknown) => (typeof v === 'number' ? `₱${Math.round(v).toLocaleString('en-US')}` : null);

const BY_ID = new Map([...RULES, OTHER.new, OTHER.loan].map((r) => [r.id, r]));

/** Collects hits: the same rule from the same thing is one node, with every line it left. */
const collector = () => {
   const hits: Hit[] = [];
   return {
      hits,
      add(ruleId: string, from: string, line: string) {
         const rule = BY_ID.get(ruleId);
         if (!rule) return;
         const same = hits.find((h) => h.rule.id === ruleId && h.from === from);
         if (!same) hits.push({ rule, from, lines: line ? [line] : [] });
         else if (line && !same.lines.includes(line)) same.lines.push(line);
      }
   };
};

const FROM_GROUP: Record<string, string> = {
   video: 'video',
   answers: 'answers',
   photos: 'photos',
   proof: 'proof',
   money: 'proof',
   gambling: 'proof',
   goals: 'answers',
   income: 'income',
   links: 'account',
   time: 'answers',
   score: 'answers'
};
const HOLD_RULE: Record<string, string> = {
   health: 'q_health',
   unsure: 'q_unsure',
   remit: 'q_family',
   famirreg: 'q_family',
   relatives: 'q_family',
   loanloan: 'q_late',
   late: 'q_late',
   debtlate: 'q_late',
   costs: 'q_costs',
   bet: 'q_bet',
   betmiss: 'q_bet',
   unproven: 'q_unproven',
   no_read: 'q_no_read',
   incomplete: 'q_no_read',
   no_history: 'q_no_read',
   tier1_not_now: 'q_tier1',
   tier1_pass: 'q_tier1'
};
const HOLD_WORDS: Record<string, string> = {
   health: 'Loan for a family member’s health',
   unsure: 'Not sure how they will pay it back',
   remit: 'Money from family',
   famirreg: 'Family money is not regular',
   relatives: 'Money from other relatives',
   loanloan: 'Loan to pay a lending app they are late with',
   late: 'A bill is more than 2 months late',
   debtlate: 'A bill and a debt payment are late',
   costs: 'Nothing left after rent, bills and debts',
   bet: 'Betting above a fifth of their income',
   betmiss: 'Betting made them miss a bill',
   unproven: 'Said at least twice what the proof shows',
   no_read: 'Proof could not be read',
   incomplete: 'Some answers are missing',
   no_history: 'No 30-day history',
   tier1_not_now: 'The strict check says not now',
   tier1_pass: 'The strict check passed, a person looks'
};
const GOAL_WORDS: Record<string, string> = { contradicted: 'Does not fit', unclear: 'Not clear', missing: 'Not shown' };

/** What the map reads of a row in public.pre_screenings. */
export type SignupRow = {
   name: string;
   score: number | null;
   questions?: Array<{ id: string; text: string; kind?: string }> | null;
   answers?: Array<{ q: string; photo?: string | null; video?: string | null; text?: string | null; doc?: string | null }> | null;
   income_files?: Array<{ name?: string }> | null;
   grade: unknown;
   auto_check?: unknown;
   intake_result?: unknown;
   intake_reads?: unknown;
   followup_answers?: Array<{ text?: string | null }> | null;
   team_decision: 'good' | 'not_fit' | null;
   team_decided_by: string | null;
   team_reason: string | null;
};

/** Which of the rules the saved reason names. */
const RULE_OF_REASON: Array<[RegExp, string]> = [
   [/gambling/i, 'bet'],
   [/same person as a rejected|linked to a bad/i, 'badlink'],
   [/costs too high/i, 'health'],
   [/not yet/i, 'notyet'],
   [/no papers/i, 'nopapers'],
   [/missed \d+ calls|rescheduled/i, 'calls'],
   [/asked \d+|rounds of questions/i, 'rounds'],
   [/ai-made|ai tool/i, 'aimade']
];
const outcomeOfSignup = (row: SignupRow, bar: number | null, held: number): Outcome => {
   const by = row.team_decided_by ?? '';
   const why = row.team_reason ?? '';
   const auto = /^(auto|ai)\b/i.test(by);
   if (row.team_decision === 'good')
      return auto
         ? { words: 'Yes, by the AI', detail: `${by}.`, tone: 'good', by: 'ai', ruleIds: [] }
         : {
              words: 'Yes, by a person',
              detail: `${by || 'The team'} said yes${held ? ` after looking at ${held === 1 ? 'one warning' : `${held} warnings`}` : ''}.`,
              tone: 'good',
              by: 'person',
              ruleIds: []
           };
   if (row.team_decision === 'not_fit') {
      if (!auto)
         return {
            words: 'No, by a person',
            detail: `${by || 'The team'}${why ? `: “${why}”` : ', no reason written'}.`,
            tone: 'bad',
            by: 'person',
            ruleIds: []
         };
      const id = RULE_OF_REASON.find(([re]) => re.test(`${by} ${why}`))?.[1];
      return { words: 'No, by a rule', detail: `${why || by}.`, tone: 'bad', by: 'rule', ruleIds: id ? [id] : [] };
   }
   return {
      words: 'Waiting for a person',
      detail: `${row.score === null ? 'Not scored yet' : `${row.score} of 100${bar ? `, automatic yes from ${bar}` : ''}`}${held ? `, ${held} ${held === 1 ? 'warning' : 'warnings'}` : ''}.`,
      tone: 'wait',
      by: 'nobody',
      ruleIds: []
   };
};

export function signupMap(row: SignupRow): PersonMap {
   const g = obj(row.grade);
   const auto = obj(row.auto_check);
   const intake = obj(row.intake_result);
   const { hits, add } = collector();
   const questions = new Map((row.questions ?? []).map((q) => [q.id, q.text]));
   const answers = row.answers ?? [];
   const graded = arr(g.answers).map(obj);
   const scoreLine = (a: Json) => {
      const q = text(a.q);
      return `${questions.get(q) ?? q}: ${typeof a.score === 'number' ? `${a.score} of 10` : 'no score'}${text(a.note) ? `. ${text(a.note)}` : ''}`;
   };
   const isPhoto = (q: string) => answers.some((a) => a.q === q && a.photo) || /photo/.test(q);
   const isVideo = (q: string) => answers.some((a) => a.q === q && a.video);
   const income = obj(g.income);
   const read = obj(income.read);
   const files = row.income_files ?? [];

   const sent: SentItem[] = [];
   const push = (id: string, name: string, lines: string[], there: boolean) => there && sent.push({ id, name, lines });
   const videos = answers.filter((a) => a.video).length;
   const photos = answers.filter((a) => a.photo).length;
   const followups = (row.followup_answers ?? []).filter((a) => a?.text).length;
   push('video', videos === 1 ? 'Video' : `${videos} videos`, graded.filter((a) => isVideo(text(a.q))).map(scoreLine), videos > 0);
   push(
      'answers',
      'Typed answers',
      [
         ...graded.filter((a) => !isVideo(text(a.q)) && !isPhoto(text(a.q))).map(scoreLine),
         ...(followups ? [`${followups} answer${followups === 1 ? '' : 's'} on Messenger`] : [])
      ],
      answers.some((a) => a.text) || followups > 0
   );
   push(
      'photos',
      photos === 1 ? 'Job photo' : `${photos} job photos`,
      graded.filter((a) => isPhoto(text(a.q)) && !isVideo(text(a.q))).map(scoreLine),
      photos > 0
   );
   push(
      'proof',
      files.length > 1 ? `Proof of income (${files.length} files)` : 'Proof of income',
      [
         [text(read.doc_type).replace(/_/g, ' '), text(read.institution)].filter(Boolean).join(', '),
         read.period_start ? `${text(read.period_start)} to ${text(read.period_end)}` : '',
         peso(read.monthly_in) ? `${peso(read.monthly_in)} a month comes in` : '',
         typeof income.score === 'number' ? `${income.score} of 10` : '',
         text(income.note)
      ].filter(Boolean),
      files.length > 0
   );
   const said = Object.keys(intake).length > 0;
   push('income', 'Income questions', [peso(intake.shownPhp) ? `Shown: ${peso(intake.shownPhp)} a month` : ''].filter(Boolean), said);

   // A rule hangs under what set it off. When they never sent that, under their answers.
   const from = (rule: Rule) => {
      const want = FROM_GROUP[rule.group] ?? 'answers';
      return [want, ...(want === 'account' ? [] : ['answers', 'video'])].find((id) => sent.some((s) => s.id === id)) ?? 'account';
   };
   const line = (words: string) => {
      const rule = ruleForLine(words, 'new');
      add(rule.id, from(rule), words);
   };
   const put = (id: string, words: string) => {
      const rule = BY_ID.get(id);
      if (rule) add(id, from(rule), words);
   };

   // The structured marks first: their words are ours, and grade.flags is cut to 12.
   const cut = obj(g.setting_cut);
   if (typeof cut.points === 'number' && cut.points > 0) put('recorded', `${cut.points} points off: ${strings(cut.reasons).join(', ')}`);
   const betting = obj(g.gambling);
   // Saved as { name, count }; a plain name is read too.
   const named = (list: unknown) =>
      arr(list)
         .map((b) => (typeof b === 'string' ? b : text(obj(b).name)))
         .filter(Boolean)
         .join(', ');
   // How much was bet is saved since 2026-12-22 (betSize.ts); a grade from before it was under the old rule.
   const small = typeof obj(betting.bet).php === 'number' && (obj(betting.bet).php as number) < 1000;
   if (typeof betting.count === 'number' && betting.count > 0)
      put(small ? 'betsmall' : 'bet', `${named(betting.names) || 'Betting'} (${betting.count} line${betting.count === 1 ? '' : 's'})`);
   if (named(betting.ai_names)) put('betai', named(betting.ai_names));
   const check = obj(g.goal_check);
   for (const goal of arr(check.goals).map(obj)) {
      const words = GOAL_WORDS[text(goal.result)];
      if (words) put(`goal_${text(goal.goal)}`, `${words}: ${text(goal.because)}`);
   }
   const money = obj(check.money);
   if (text(money.line)) put('reason', `${text(money.line)}${text(money.ask) ? ` Ask: ${text(money.ask)}` : ''}`);
   for (const code of strings(intake.holds)) {
      const id = HOLD_RULE[code];
      if (id) put(id, HOLD_WORDS[code] ?? code);
   }
   const seen = new Set<string>();
   for (const words of [...strings(auto.flags), ...strings(g.flags)]) {
      // Said again in the goal rows and the income questions, which are already above.
      if (/^(👪|income questions:)/u.test(words) || (hits.some((h) => h.rule.group === 'goals') && GOAL_LINE.test(words))) continue;
      const key = words
         .toLowerCase()
         .replace(/[^\p{L}\p{N}]+/gu, ' ')
         .trim();
      if (seen.has(key)) continue;
      seen.add(key);
      line(words);
   }

   const bar = typeof auto.bar === 'number' ? auto.bar : null;
   if (bar !== null && row.score !== null && row.score < bar) put('bar', `${row.score} of 100, automatic yes from ${bar}`);
   const outcome = outcomeOfSignup(row, bar, hits.length);
   // The rule that ended it is on the map even when it left no line of its own.
   for (const id of outcome.ruleIds) if (!hits.some((h) => h.rule.id === id)) put(id, outcome.detail);
   if (hits.some((h) => h.from === 'account')) sent.push({ id: 'account', name: 'What we know about the account', lines: [] });
   return { name: row.name, sent, hits, outcome };
}
const GOAL_LINE = /^(not shown yet|not clear yet|does not fit)[:,]/i;

/** What the map reads of a row in public.income_documents. */
export type DocRow = {
   id: string;
   doc_type: string | null;
   created_at: string;
   decision: string | null;
   decided_by: string | null;
   score: number | null;
   flags: unknown;
   doc_checks: unknown;
};
export type DeclineRow = { user_id: string; reasons: string[]; mode: string; created_at: string };

const DOC_RULE: Record<string, string> = {
   short_history: 'f_short',
   old_document: 'f_short',
   payslip_half_month: 'f_short',
   earnings_part_month: 'f_short',
   spending_account_not_sent: 'i_noname',
   read_unreliable: 'f_read',
   rows_incomplete: 'f_read',
   gcash_list_gaps: 'f_read',
   name_mismatch: 'f_name',
   name_mismatch_after_id: 'f_name',
   name_unsure: 'f_name',
   business_name_only: 'f_name',
   name_not_on_document: 'f_name',
   made_in_editor: 'f_edit',
   edited_after_creation: 'f_edit',
   edited_image: 'f_edit',
   visual_anomaly: 'f_edit',
   ai_image_size: 'f_edit',
   ai_label: 'f_edit',
   ai_generator: 'f_edit',
   garbled_print: 'f_garbled',
   garbled_print_look: 'f_garbled',
   garbled_print_before: 'f_garbled',
   sample_paper: 'f_sample',
   sample_paper_look: 'f_sample',
   sample_not_checked: 'f_sample',
   garbled_not_checked: 'f_garbled',
   other_accounts_not_checked: 'f_edit',
   numbers_not_checked: 'f_edit',
   backup_reader_only: 'f_edit',
   made_up_paper: 'f_edit',
   balance_math: 'f_edit',
   running_balance: 'f_edit',
   payslip_math: 'f_edit',
   gcash_ref_format: 'f_edit',
   gcash_ref_repeated: 'f_edit',
   same_file_other_account: 'f_edit',
   same_rows_other_account: 'f_edit',
   same_id_other_account: 'f_edit',
   sent_on_own_account: 'f_edit',
   gambling: 'd_bet',
   gambling_maybe: 'i_bet',
   gambling_not_checked: 'i_bet',
   no_income_rows: 'i_nopay',
   no_regular_income: 'i_nopay',
   repayment_vs_income: 'i_low',
   no_income_left: 'i_low',
   balance_below_repayment: 'i_low',
   income_below_stated: 'i_low',
   story_mismatch: 'i_story',
   salary_not_landed: 'i_story',
   one_big_deposit: 'i_odd',
   business_wallet: 'i_odd',
   money_pattern: 'i_odd',
   unnamed_pays: 'i_odd'
};
/** Good news or plain facts: not a rule that went off. */
const FINE = new Set([
   'salary_landed',
   'number_matches_account',
   'name_read_again',
   'name_matched_after_id',
   'name_not_checked',
   'rows_put_back',
   'live_call'
]);
const CHECK_RULE: Record<string, [string, string]> = {
   no_name: ['f_name', 'No name on it'],
   name_other: ['f_name', 'Another name on it'],
   name_unsure: ['f_name', 'Not sure the name is theirs'],
   business_name: ['f_name', 'Only a business name on it'],
   old: ['f_short', 'Too old'],
   edited: ['f_edit', 'Signs of editing'],
   reused: ['f_edit', 'Used before'],
   sample: ['f_sample', 'Says itself it is not real'],
   made_up: ['f_edit', 'A name, date or address that can’t be real']
};
const PAPER_CODE: Record<string, string> = {
   short_history: 'f_short',
   old_history: 'f_short',
   half_month: 'f_short',
   unreadable: 'f_read',
   cut_off: 'f_read',
   garbled_print: 'f_garbled',
   wrong_paper: 'f_read',
   locked_pdf: 'f_read',
   no_money: 'i_nopay',
   short_earnings: 'i_low'
};
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric' });
const usd = (v: number | null | undefined) => (v == null ? '' : `$${Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })}`);
const typeName = (t: string | null) => {
   const words = (t ?? 'paper').replace(/_/g, ' ').replace('gcash', 'GCash').replace(/^coe$/, 'work certificate');
   return words.charAt(0).toUpperCase() + words.slice(1);
};

export function requestMap(f: PipelineFacts, docs: DocRow[], declines: DeclineRow[], headline: string): PersonMap {
   const { hits, add } = collector();
   const sent: SentItem[] = [];
   const req = f.request;
   const form = req ?? f.draft;
   if (form)
      sent.push({
         id: 'form',
         name: req ? 'Loan request' : 'Form not sent yet',
         lines: [usd(form.amount) && `Asks for ${usd(form.amount)}`, form.reason ? `For: ${form.reason}` : ''].filter(Boolean) as string[]
      });

   if (f.access === 'rejected') add('rejected', 'account', 'The account was turned down.');
   else if (f.access !== 'approved' && req?.hold !== 'awaiting_call' && req?.hold !== 'no_show' && req?.hold !== 'awaiting_yes')
      add('notapproved', 'account', 'Not approved yet.');
   if (f.out && !req) add('owes', 'account', `Still owes ${usd(f.out.repay ?? f.out.amount)}.`);
   if (req?.hold === 'awaiting_call') add('call', 'account', 'Their call is not done.');
   if (req?.hold === 'no_show') add('call', 'account', 'They missed their call.');
   if (req?.hold === 'awaiting_yes') add('call', 'account', 'They came to the call. We have not said yes or no yet.');
   if (req?.hold === 'over_cap') add('l_cap', 'form', `Asked for ${usd(req.amount)}.`);
   if (f.pass) add('w_pass', 'account', `${f.pass.by ? `${f.pass.by}: ` : ''}“${f.pass.reason}”`);

   for (const p of f.papers ?? []) {
      const l = paperLine(p, f.checks);
      const id = `paper:${p.id}`;
      if (p.state === 'missing') {
         add(p.id, 'form', l.words);
         continue;
      }
      sent.push({ id, name: p.label, lines: [l.words] });
      if (l.tone === 'good') continue;
      if (p.state === 'not_enough') add(PAPER_CODE[p.code ?? ''] ?? 'f_ask', id, l.words);
      else if (p.whose && !p.whose.who) add('f_name', id, l.words);
      else if (p.state !== 'reading') add('f_ask', id, l.words);
   }
   for (const d of docs) {
      const id = `doc:${d.id}`;
      sent.push({
         id,
         name: `${typeName(d.doc_type)}, ${day(d.created_at)}`,
         lines: [
            d.score === null ? '' : `${d.score} of 100`,
            d.decision ? `${d.decision === 'approved' ? 'Approved' : 'Turned down'} by ${d.decided_by ?? 'the team'}` : ''
         ].filter(Boolean)
      });
      for (const flag of arr(d.flags).map(obj)) {
         const code = text(flag.code);
         if (!code || FINE.has(code)) continue;
         const rule = DOC_RULE[code];
         if (rule) add(rule, id, text(flag.detail) || code.replace(/_/g, ' '));
         else if (flag.severity !== 'info') add('other_loan', id, text(flag.detail) || code.replace(/_/g, ' '));
      }
      for (const code of strings(obj(d.doc_checks).hold)) {
         const known = CHECK_RULE[code];
         if (known) add(known[0], id, known[1]);
      }
   }

   // Only the decline of this request: an older one was about another request.
   const asked = req ? Date.parse(req.created_at) - 60_000 : f.removed ? Date.parse(f.removed.at) - 86_400_000 : null;
   const declined = declines.filter(
      (d) => d.user_id === f.user_id && d.mode === 'on' && asked !== null && Date.parse(d.created_at) >= asked
   );
   // A little betting: the request waits for a person (on_hold_reason 'team_check').
   if (req?.hold === 'team_check')
      req.check?.bet_hidden?.length
         ? add('d_bethidden', 'account', 'This request waits for you: betting in an older history is not in the new one.')
         : add('d_betsmall', 'account', 'This request waits for you: a little betting in their history.');
   for (const d of declined) {
      if (d.reasons.includes('gambling')) add('d_bet', 'account', 'This request was turned down for betting.');
      if (d.reasons.includes('cash_not_landed')) add('d_cash', 'account', 'This request was turned down: the cash pay never landed.');
   }
   const guard = Boolean(f.removed && !req && !f.draft && f.removed.via === 'internal' && !declined.length);
   if (guard) add('w_guard', 'account', f.removed?.why ?? 'Nothing came in time.');
   if (hits.some((h) => h.from === 'account')) sent.push({ id: 'account', name: 'What we know about the account', lines: [] });

   const ids = (effect: Effect[]) => [...new Set(hits.filter((h) => effect.includes(h.rule.effect)).map((h) => h.rule.id))];
   const over = Boolean(f.removed && !req && !f.draft);
   const outcome: Outcome = declined.length
      ? {
           words: 'Turned down by a rule',
           detail: headline,
           tone: 'bad',
           by: 'rule',
           ruleIds: ids(['no']).filter((i) => i.startsWith('d_'))
        }
      : guard
        ? { words: 'Taken down by a rule', detail: headline, tone: 'bad', by: 'rule', ruleIds: ['w_guard'] }
        : over
          ? { words: 'Removed by the team', detail: headline, tone: 'bad', by: 'person', ruleIds: [] }
          : f.funded && !req && !f.draft
            ? { words: 'Funded', detail: headline, tone: 'good', by: 'person', ruleIds: [] }
            : f.access === 'rejected'
              ? { words: 'Cannot borrow', detail: headline, tone: 'bad', by: 'rule', ruleIds: ['rejected'] }
              : req && !req.hold
                ? { words: 'Lenders can see it', detail: headline, tone: 'good', by: 'nobody', ruleIds: [] }
                : {
                     words: req ? 'Waiting, lenders do not see it' : 'Not sent yet',
                     detail: headline,
                     tone: 'wait',
                     by: 'nobody',
                     ruleIds: holding(f, hits)
                  };
   return { name: f.name ?? f.username ?? 'No name', sent, hits, outcome };
}
/** The rules a waiting request waits for: the open papers, the call, the cap. What a paper shows inside does not hold it. */
const holding = (f: PipelineFacts, hits: Hit[]): string[] => [
   ...new Set(
      hits
         .filter(
            (h) =>
               ['may', 'limit'].includes(h.rule.group) ||
               (['papers', 'fit', 'inside'].includes(h.rule.group) && (h.from === 'form' || h.from.startsWith('paper:')))
         )
         .filter((h) => h.rule.effect !== 'note' && (f.request ? f.request.hold !== null : true))
         .map((h) => h.rule.id)
   )
];
