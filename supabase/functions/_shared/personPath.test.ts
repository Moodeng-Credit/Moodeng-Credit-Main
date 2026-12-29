import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { type PathFacts, type PathKey, personPath } from './personPath.ts';

const NOW = Date.parse('2026-12-27T05:00:00Z');
const base: PathFacts = { user_id: 'u', stage: 'decision', contact: 'messenger', interview_sent: true, interview_graded: true, papers_known: true, papers: [] };
const history = { id: 'papers_history', name: 'one month of GCash or bank history', words: 'here', tone: 'done' };
const payslips = { id: 'papers_payslips', name: 'payslips for the whole month', words: 'here', tone: 'done' };
const lands = { id: 'papers_pay_lands', name: 'where their pay arrives', words: 'not here yet', tone: 'theirs' };
const electric = { id: 'papers_electric', name: 'electric bill', words: 'not here yet', tone: 'theirs' };
const path = (f: Partial<PathFacts>) => personPath({ ...base, ...f }, NOW);
const line = (f: Partial<PathFacts>) =>
   path(f)
      .dots.map((d) => `${d.key}${d.here ? '*' : ''}:${d.state}`)
      .join(' ');
const dot = (f: Partial<PathFacts>, key: PathKey) => path(f).dots.find((d) => d.key === key)!;

Deno.test('eleven dots, always in the same order', () => {
   assertEquals(path({}).dots.map((d) => d.label), ['Signed up', 'Messenger', 'Interview', 'Payslip', 'GCash or bank', 'Bills', 'Our yes', 'Call', 'ID', 'Request', 'Funded']);
});

Deno.test('one line per step: what is done, and the one dot they stand on', () => {
   const early = [{ ...history, tone: 'theirs' }, { ...payslips, tone: 'theirs' }];
   const none = { interview_sent: false, interview_graded: false, papers: early };
   const rest = 'payslip:later history:later bills:later yes:later call:later id:later request:later funded:later';
   assertEquals(line({ ...none, stage: 'signup', contact: null }), `signup*:missing messenger:later interview:later ${rest}`);
   assertEquals(line({ ...none, stage: 'contact', contact: null }), `signup:done messenger*:missing interview:later ${rest}`);
   assertEquals(line({ ...none, stage: 'interview_open' }), `signup:done messenger:done interview*:missing ${rest}`);
   assertEquals(line({ stage: 'grading', whose: 'system', papers: [history, payslips] }), 'signup:done messenger:done interview*:checking payslip:done history:done bills:later yes:later call:later id:later request:later funded:later');
   assertEquals(line({ papers: [history, payslips] }), 'signup:done messenger:done interview:done payslip:done history:done bills:later yes*:person call:later id:later request:later funded:later');
   assertEquals(line({ stage: 'asked', papers: [{ ...history, tone: 'theirs' }, payslips] }), 'signup:done messenger:done interview:done payslip:done history*:missing bills:later yes:later call:later id:later request:later funded:later');
   assertEquals(line({ stage: 'book_call', blocker: 'call_not_booked', yes: true, papers: [history, payslips] }), 'signup:done messenger:done interview:done payslip:done history:done bills:later yes:done call*:missing id:later request:later funded:later');
   assertEquals(line({ stage: 'form', yes: true, call_outcome: 'attended', papers: [history, payslips] }), 'signup:done messenger:done interview:done payslip:done history:done bills:later yes:done call:done id:missing request*:missing funded:later');
   assertEquals(line({ stage: 'papers', yes: true, id_ok: true, request: true, papers: [history, payslips, electric] }), 'signup:done messenger:done interview:done payslip:done history:done bills*:missing yes:done call:none id:done request:done funded:later');
   assertEquals(line({ stage: 'team_check', whose: 'us', yes: true, id_ok: true, request: true, papers: [history, payslips] }), 'signup:done messenger:done interview:done payslip:done history:done bills:none yes:done call:none id:done request*:person funded:later');
   assertEquals(line({ stage: 'board', whose: 'us', yes: true, id_ok: true, request: true, papers: [history, payslips] }), 'signup:done messenger:done interview:done payslip:done history:done bills:none yes:done call:none id:done request:done funded*:checking');
});

Deno.test('payslip = the payslip and where the pay lands: the missing one is named first', () => {
   const d = dot({ papers: [payslips, lands] }, 'payslip');
   assertEquals([d.state, d.words], ['missing', 'where their pay arrives: not here yet']);
   assertEquals(dot({ papers: [{ ...payslips, tone: 'ours', words: 'sent, nobody has looked yet' }] }, 'payslip').state, 'person');
   assertEquals(dot({ papers: [{ ...payslips, tone: 'reading', words: 'our AI is reading it' }] }, 'payslip').state, 'checking');
});

Deno.test('nobody is behind with papers the interview has not asked for, unless one they sent did not count', () => {
   const f = { stage: 'interview_open', interview_sent: false };
   assertEquals(dot({ ...f, papers: [{ ...history, tone: 'theirs' }] }, 'history').state, 'later');
   assertEquals(dot({ ...f, papers: [{ ...history, tone: 'theirs', words: 'only 12 days', asked: true }] }, 'history').state, 'missing');
   // Sent early: no person has to look before the interview is in.
   assertEquals(dot({ ...f, papers: [{ ...history, tone: 'ours' }] }, 'history').state, 'checking');
});

Deno.test('a pass, or a country without this rule: not needed, and not counted', () => {
   const p = path({ papers_pass: true, papers: [] });
   assertEquals(p.dots.filter((d) => d.state === 'none').map((d) => d.key), ['payslip', 'history', 'bills']);
   assertEquals([p.done, p.left, p.total], [3, 5, 8]);
   assertEquals(dot({ papers_known: false }, 'history').state, 'none');
});

Deno.test('the call says what happened', () => {
   const call = (f: Partial<PathFacts>) => {
      const d = dot({ stage: 'call', yes: true, ...f }, 'call');
      return `${d.state}: ${d.words}`;
   };
   assertEquals(call({ blocker: 'call_booked', call_at: '2026-12-29T03:00:00Z' }), 'checking: booked for Dec 29');
   assertEquals(call({ blocker: 'call_missed' }), 'missing: they missed it');
   assertEquals(call({ blocker: 'call_done_no_decision', call_outcome: 'attended' }), 'person: done, waiting for your yes or no');
});

Deno.test('an answer nobody has looked at stands on our yes, also after an older yes', () => {
   const p = path({ blocker: 'answer_not_read', yes: true });
   assertEquals([p.here, p.dots.find((d) => d.key === 'yes')!.state], ['yes', 'person']);
});

Deno.test('a step this file does not know: the facts show, nothing is marked, nothing breaks', () => {
   const p = path({ stage: 'wallet_setup', papers: [history] });
   assertEquals(p.here, null);
   assertEquals(p.dots.find((d) => d.key === 'history')!.state, 'done');
});
