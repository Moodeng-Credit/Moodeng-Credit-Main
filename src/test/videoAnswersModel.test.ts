// What the team sees of the surprise video questions, and where the card sits for borrowers. Everyone is made up.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { answerNoteLines, needsOwnName, parseVideoAnswers, readsState, shownFit, videoAnswersLine } from '@/app/admin/videoAnswersModel';
import { isVideoAnswerUrl } from '@/lib/analytics/replayMasking';

const raw = (set: Record<string, unknown> | null, answers: Array<Record<string, unknown>> = []) => ({ on: true, set, answers });
const answer = (over: Record<string, unknown> = {}) => ({
   n: 1,
   question: 'Who sent it?',
   paper: 'History: 3 December, +₱8,000',
   via: 'page',
   path: 'u/s/1-a.mp4',
   shown_at: '2026-12-16T05:00:00Z',
   shown_count: 1,
   saved_at: '2026-12-16T05:01:00Z',
   read: {
      answers: true,
      transcript: 'Kapatid',
      english: 'My brother',
      fit: 'fits',
      why: 'ok',
      person_visible: true,
      one_person: true,
      reading: false,
      prompted: false
   },
   ...over
});

describe('the team view', () => {
   it('junk is no block; a verdict it does not know is "cannot compare"', () => {
      for (const x of [null, 'x', {}, { on: 'yes' }]) expect(parseVideoAnswers(x)).toBeNull();
      const d = parseVideoAnswers(raw({ id: 's', status: 'sent' }, [answer({ read: { fit: 'approve' } }), { n: 'x' } as never]));
      expect(d?.answers).toHaveLength(1);
      expect(d?.answers[0].read?.fit).toBe('cant_tell');
   });
   it('an old "fits" the paper never showed is said as not checked', () => {
      const d = (over: Record<string, unknown>) => parseVideoAnswers(raw({ id: 's', status: 'sent' }, [answer(over)]))!;
      const read = { answers: true, transcript: 'x', english: 'My employer sent my salary', fit: 'fits', why: 'It fits.' };
      const mine = d({ kind: 'money_in', paper: 'History: 3 December, +₱8,000, “Andres Demo Reyes — Transfer”.', read });
      expect(needsOwnName(mine)).toBe(true);
      // Their profile says "Andy Reyes"; the bank prints the name on their ID.
      expect(shownFit(mine.answers[0], ['Andres Demo Reyes', 'Andy Reyes'])).toMatchObject({ fit: 'cant_tell' });
      expect(shownFit(mine.answers[0], ['Lorna Sample Cruz'])).toMatchObject({ fit: 'fits', why: 'It fits.' });
      const total = d({
         kind: 'slip_deductions',
         paper: 'Payslip: ₱9,000 before deductions, ₱8,000 take-home, ₱1,000 taken off (Total Deductions ₱1,000).',
         read
      });
      expect(needsOwnName(total)).toBe(false);
      expect(shownFit(total.answers[0], [])?.why).toContain('Only the total');
   });
   it('says where they are', () => {
      const line = (s: Record<string, unknown> | null, a: Array<Record<string, unknown>> = []) =>
         videoAnswersLine(parseVideoAnswers(raw(s, a))!);
      expect(line(null)).toContain('Not asked yet');
      expect(line({ id: 's', status: 'open' }, [answer(), answer({ n: 2, saved_at: null })])).toBe('Started: 1 of 2 answered.');
      expect(line({ id: 's', status: 'sent' }, [answer()])).toContain('Watch them');
      expect(line({ id: 's', status: 'sent', decision: 'call', decided_by: 'Emma' }, [answer()])).toBe('Ask on a call, says Emma.');
      expect(line({ id: 's', status: 'waived', decided_by: 'Emma' })).toContain('Skipped by Emma');
   });
   it('a normal answer has no notes; what stands out is said as a fact', () => {
      const notes = (over: Record<string, unknown>) =>
         answerNoteLines(parseVideoAnswers(raw({ id: 's', status: 'sent' }, [answer(over)]))!.answers[0]);
      expect(notes({})).toEqual([]);
      expect(notes({ shown_count: 3, saved_at: '2026-12-16T05:12:00Z' })).toEqual([
         'Started recording 3 times',
         'Sent 12 minutes after seeing the question'
      ]);
      expect(notes({ via: 'typed', path: null, read: null })).toEqual(['Typed, no video']);
      const seen = (person_visible: boolean | null, one_person: boolean | null) =>
         notes({ read: { ...answer().read, person_visible, one_person } });
      expect(seen(true, false)).toEqual(['Someone else in the picture']);
      // A dark or covered camera: nobody is in view, so nobody else is either.
      expect(seen(false, false)).toEqual(['Face not visible']);
      expect(seen(null, null)).toEqual([]);
   });
});

describe('screen recordings', () => {
   it('the calls that carry questions, answers and clips leave no body; others do', () => {
      const base = 'https://x.supabase.co';
      for (const u of [
         '/functions/v1/check-loan-input',
         '/rest/v1/rpc/admin_video_answers',
         '/storage/v1/object/sign/video-answers/u/s/1-a.mp4'
      ])
         expect(isVideoAnswerUrl(base + u)).toBe(true);
      for (const u of ['/rest/v1/rpc/my_video_questions', '/storage/v1/object/sign/avatars/a.png'])
         expect(isVideoAnswerUrl(base + u)).toBe(false);
   });
   it('the card and the team block are blocked in both recorders', () => {
      const card = readFileSync('src/views/dashboard/components/VideoAnswersStep.tsx', 'utf8');
      expect(card).toContain("const box = 'ph-no-capture ");
      expect(card.match(/<div className=\{box\}/g)?.length).toBe(card.match(/<div className=\{box\} data-clarity-mask="true"/g)?.length);
      const team = readFileSync('src/app/admin/VideoAnswersBlock.tsx', 'utf8');
      expect(team).toMatch(
         /className="ph-no-capture [^"]*" data-clarity-mask="true" id="video-answers"|ph-no-capture[\s\S]{0,200}data-clarity-mask="true"/
      );
   });
});

describe('is the AI still reading?', () => {
   const now = Date.parse('2026-12-16T06:00:00Z');
   const state = (set: Record<string, unknown>, answers: Array<Record<string, unknown>>) => {
      const d = parseVideoAnswers(raw({ id: 's', context: 'loan', ...set }, answers));
      return d && readsState(d, now);
   };
   const busy = { read: null, read_error: 'gemini 503' };
   it('just sent: reading; later and still missing: ask again; all there: done', () => {
      expect(state({ status: 'sent', sent_at: '2026-12-16T05:58:00Z' }, [answer(), answer({ n: 2, ...busy })])).toBe('reading');
      expect(state({ status: 'sent', sent_at: '2026-12-16T05:30:00Z' }, [answer(), answer({ n: 2, ...busy })])).toBe('ask');
      // A typed answer needs its English too.
      expect(
         state({ status: 'sent', sent_at: '2026-12-16T05:30:00Z' }, [answer({ via: 'typed', path: null, typed: 'Sa sahod ko', ...busy })])
      ).toBe('ask');
      expect(state({ status: 'sent', sent_at: '2026-12-16T05:30:00Z' }, [answer()])).toBe('done');
      expect(state({ status: 'open', sent_at: null }, [answer(busy)])).toBe('done');
   });
});

describe('where borrowers meet it', () => {
   const form = readFileSync('src/views/dashboard/components/LoanRequestModal.tsx', 'utf8');
   const connect = readFileSync('src/views/onboarding/ConnectBeforeKyc.tsx', 'utf8');
   it('loan form: after the papers, the income gate and the income ask, right before the request goes out', () => {
      const at = (s: string) => {
         const i = form.indexOf(s);
         expect(i, s).toBeGreaterThan(0);
         return i;
      };
      const gate = at('if (videoQuestions.due && !videoAnswersDoneRef.current) {');
      expect(gate).toBeGreaterThan(
         at('void fetchMyPapers(papersReason(reason, keptSickAnswers(user.id, reason)), Number(loanAmount)).then((res) => {\n               papersCheckingRef')
      );
      expect(gate).toBeGreaterThan(at('setIncomeGate(gate);'));
      // The ID check comes after it, and only then does the request go out (George, 2026-12-27).
      const idCheck = at('void verifyToSendAfterChecks({ contactsStepDone: true');
      expect(gate).toBeLessThan(idCheck);
      expect(idCheck).toBeLessThan(at('handleSubmit(event, bioDone ? borrowerContext : undefined)'));
      // The papers are checked once per send: coming back from the videos must not land on the papers step again.
      const done = form.slice(at('videoAnswersDoneRef.current = true;'), at('videoAnswersDoneRef.current = true;') + 500);
      expect(done).toContain('papersPassRef.current = true;');
      // Not the Indonesia track.
      expect(form).toContain('useVideoQuestions(isOpen && !isIdLoan ? user?.id : null)');
   });
   it('new borrowers: only after the pre-screening ✅, before the lesson and the calendar', () => {
      expect(connect).toContain('useVideoQuestions(goalOnFile ? user?.id : null)');
      expect(connect.indexOf('if (atBooking && videoQuestions.due && !videosClosed)')).toBeLessThan(
         connect.indexOf('if (atBooking && lesson.isLoading')
      );
   });
});
