// Truth funnel: each layer (said → recorded → real person → income papers → call → asked-for proof → paid back)
// reads the right evidence and gets the right colour.
import { describe, expect, it } from 'vitest';

import type { AdminRiskCheck } from '@/app/admin/adminSupabase';
import { allWorries } from '@/app/admin/proof/paperWorries';
import {
   firstCallAt,
   NO_PROOF_LINE,
   otherChecks,
   splitAtCall,
   truthFunnel,
   type TruthStep,
   truthSummary,
   worstOf
} from '@/app/admin/truthFunnelModel';
import type { Dossier } from '@/app/admin/user/userDossierModel';

const NOW = Date.parse('2026-12-02T12:00:00.000Z');

const dossier = (over: Partial<Dossier> = {}, user: Partial<Dossier['user']> = {}): Dossier =>
   ({
      user: {
         id: 'u1',
         username: 'someone',
         created_at: '2026-11-20T00:00:00.000Z',
         profession: 'Rider',
         monthly_income: '200_400',
         market: 'ph',
         is_didit: null,
         is_world_id: false,
         messenger_verified_at: null,
         about_gender: null,
         about_age: null,
         about_kids: null,
         video_call_outcome: null,
         video_call_starts_at: null,
         loan_access_status: 'none',
         loan_access_reject_reason: null,
         ...user
      },
      loans: [],
      access_requests: [],
      kyc: [],
      kyc_declines: [],
      call_screenings: [],
      call_transcripts: [],
      prescreens: [],
      income_docs: [],
      linked_alert: null,
      ...over
   }) as unknown as Dossier;

const step = (steps: TruthStep[], key: TruthStep['key']) => steps.find((s) => s.key === key) as TruthStep;

describe('truthFunnel', () => {
   it('goes from what they said down to paying back, in that order', () => {
      expect(truthFunnel(dossier(), [], NOW).map((s) => s.key)).toEqual([
         'said',
         'prescreen',
         'identity',
         'income',
         'call',
         'asked',
         'repaid'
      ]);
   });

   it('a brand-new person: only what they told us, nothing checked yet', () => {
      const steps = truthFunnel(
         dossier({ access_requests: [{ reason: 'Tuition', created_at: '2026-11-21T00:00:00Z' } as never] }),
         [],
         NOW
      );
      expect(step(steps, 'said')).toMatchObject({ status: 'said', evidence: 'Rider · ₱12k–23k/month · for “Tuition”' });
      expect(steps.filter((s) => s.key !== 'said').every((s) => s.status === 'none')).toBe(true);
      expect(truthSummary(steps)).toEqual({ proven: 0, check: 0, flag: 0, none: 6 });
   });

   it('pre-screening: team "good" with no flags is proven, "not a fit" is a red flag', () => {
      const good = dossier({
         prescreens: [
            { created_at: '2026-11-21T00:00:00Z', status: 'graded', score: 86, verdict: 'good', team_decision: 'good', flags: [] } as never
         ]
      });
      expect(step(truthFunnel(good, [], NOW), 'prescreen')).toMatchObject({ status: 'proven', evidence: 'Score 86 · team: good' });
      const bad = dossier({
         prescreens: [
            {
               created_at: '2026-11-21T00:00:00Z',
               status: 'graded',
               score: 40,
               verdict: 'weak',
               team_decision: 'not_fit',
               flags: ['lying_down']
            } as never
         ]
      });
      expect(step(truthFunnel(bad, [], NOW), 'prescreen')).toMatchObject({
         status: 'flag',
         evidence: 'Score 40 · team: not a fit · 1 flag'
      });
   });

   it('real person: ID + Facebook proven; linked to a turned-down account is a red flag', () => {
      const real = dossier({}, { is_didit: 'ACTIVE', messenger_verified_at: '2026-11-20T00:00:00Z' });
      expect(step(truthFunnel(real, [], NOW), 'identity')).toMatchObject({ status: 'proven', evidence: 'ID check ✓ · Facebook ✓' });
      // Plain words for what is missing; the score rule is unchanged.
      expect(step(truthFunnel(dossier(), [], NOW), 'identity')).toMatchObject({
         status: 'none',
         evidence: 'ID check not done · Facebook not confirmed'
      });
      expect(step(truthFunnel(dossier({}, { is_didit: 'ACTIVE' }), [], NOW), 'identity')).toMatchObject({
         status: 'check',
         evidence: 'ID check ✓ · Facebook not confirmed'
      });
      const linked = dossier(
         { linked_alert: { detail: {}, alerted_at: '2026-11-21T00:00:00Z', auto_rejected_at: null, team_cleared_at: null } },
         { is_didit: 'ACTIVE' }
      );
      expect(step(truthFunnel(linked, [], NOW), 'identity').status).toBe('flag');
      const cleared = dossier(
         {
            linked_alert: {
               detail: {},
               alerted_at: '2026-11-21T00:00:00Z',
               auto_rejected_at: null,
               team_cleared_at: '2026-11-22T00:00:00Z'
            }
         },
         { is_didit: 'ACTIVE', messenger_verified_at: '2026-11-20T00:00:00Z' }
      );
      expect(step(truthFunnel(cleared, [], NOW), 'identity').status).toBe('proven');
   });

   it('income papers: compares what they show with what they said', () => {
      const fits = dossier({
         income_docs: [
            {
               created_at: '2026-11-22T00:00:00Z',
               currency: 'PHP',
               verdict: 'looks_good',
               score: 82,
               risk: 'green',
               decision: null,
               metrics: { net_pay: 15000 }
            } as never
         ]
      });
      expect(step(truthFunnel(fits, [], NOW), 'income')).toMatchObject({
         status: 'proven',
         evidence: '1 send · AI: looks good · shows ~₱15k/mo vs said ₱12k–23k'
      });
      // Under half the low end of what they said: no longer "proven".
      const low = dossier({
         income_docs: [
            {
               created_at: '2026-11-22T00:00:00Z',
               currency: 'PHP',
               verdict: 'looks_good',
               score: 82,
               risk: 'green',
               decision: null,
               metrics: { monthly_in: 4000 }
            } as never
         ]
      });
      expect(step(truthFunnel(low, [], NOW), 'income').status).toBe('check');
      const fake = dossier({
         income_docs: [
            { created_at: '2026-11-22T00:00:00Z', verdict: 'needs_review', score: 30, risk: 'red', decision: null, metrics: null } as never
         ]
      });
      expect(step(truthFunnel(fake, [], NOW), 'income')).toMatchObject({ status: 'flag' });
      const redo = dossier({
         income_docs: [
            { created_at: '2026-11-22T00:00:00Z', verdict: 'resend', score: null, risk: null, decision: null, metrics: null } as never
         ]
      });
      expect(step(truthFunnel(redo, [], NOW), 'income')).toMatchObject({ status: 'check', evidence: '1 send, all asked to send again' });
   });

   it('call: showed up is proven, red flags on the sheet make it a check, no-show is a red flag', () => {
      const ok = dossier({}, { video_call_outcome: 'attended' });
      expect(step(truthFunnel(ok, [], NOW), 'call')).toMatchObject({ status: 'proven', evidence: 'Showed up' });
      const flagged = dossier({
         call_screenings: [{ score: 6, red_flags: 'Story about the job changed', notes: '', created_at: '2026-12-01T00:00:00Z' } as never]
      });
      expect(step(truthFunnel(flagged, [], NOW), 'call')).toMatchObject({
         status: 'check',
         evidence: 'Showed up · sheet 6 · 🚩 Story about the job changed'
      });
      expect(step(truthFunnel(dossier({}, { video_call_outcome: 'no_show' }), [], NOW), 'call').status).toBe('flag');
      const booked = dossier({}, { video_call_starts_at: '2026-12-03T05:00:00Z' });
      expect(step(truthFunnel(booked, [], NOW), 'call')).toMatchObject({ status: 'none', evidence: 'Booked Dec 3' });
   });

   it('asked-for proof: waiting, AI worried, or settled by the team', () => {
      const asked = { status: 'open', created_at: '2026-12-01T10:00:00Z', submitted_at: null, review: null, ai_read: null } as const;
      expect(step(truthFunnel(dossier(), [asked], NOW), 'asked')).toMatchObject({
         status: 'check',
         evidence: 'Asked Dec 1, nothing back yet'
      });
      const worried = {
         status: 'submitted',
         created_at: '2026-12-01T10:00:00Z',
         submitted_at: '2026-12-01T12:00:00Z',
         review: null,
         ai_read: { lines: ['x'], worry: 'serious' }
      } as const;
      expect(step(truthFunnel(dossier(), [worried], NOW), 'asked')).toMatchObject({
         status: 'flag',
         evidence: '1 of 1 sent back · 🔴 AI worried'
      });
      expect(step(truthFunnel(dossier(), [{ ...worried, review: 'ok' }], NOW), 'asked')).toMatchObject({
         status: 'proven',
         evidence: '1 of 1 sent back · team ✓'
      });
      const unread = { ...worried, ai_read: null };
      expect(step(truthFunnel(dossier(), [unread], NOW), 'asked')).toMatchObject({
         status: 'check',
         evidence: '1 of 1 sent back · 1 not read yet'
      });
   });

   it('paid back: on time is proven, overdue is a red flag', () => {
      const loan = {
         id: 'l1',
         amount: 20,
         total: 22,
         repaid: 22,
         loan_status: 'Funded',
         repayment_status: 'Paid',
         created_at: '2026-11-01T00:00:00Z',
         funded_at: '2026-11-01T00:00:00Z',
         due_date: '2026-11-30',
         due_timezone: 'Asia/Manila',
         repaid_at: '2026-11-20T00:00:00Z',
         refunded_at: null,
         repayment_schedule_late_at: null,
         offplatform_settled_at: null,
         is_test: false
      };
      expect(step(truthFunnel(dossier({ loans: [loan as never] }), [], NOW), 'repaid')).toMatchObject({
         status: 'proven',
         evidence: '1 of 1 on time · $20 lent'
      });
      const overdue = { ...loan, id: 'l2', repaid: 0, repayment_status: 'Unpaid', repaid_at: null, due_date: '2026-11-25' };
      expect(step(truthFunnel(dossier({ loans: [loan as never, overdue as never] }), [], NOW), 'repaid')).toMatchObject({ status: 'flag' });
   });
});

describe('truthFunnel with the risk check (same 12 checks as the call post and Fund window)', () => {
   const check = (key: string, status: AdminRiskCheck['status'], lines: string[] = []): AdminRiskCheck => ({
      key,
      title: key,
      status,
      lines
   });
   const real = dossier({}, { is_didit: 'ACTIVE', messenger_verified_at: '2026-11-20T00:00:00Z' });

   it('a stop in any check under a layer turns it red, with the reason on the bar', () => {
      const risk = [
         check('account', 'ok'),
         check('identity', 'ok'),
         check('shared', 'stop', ['Same WhatsApp as @someone_else (rejected)']),
         check('mule', 'ok')
      ];
      const s = step(truthFunnel(real, [], NOW, risk), 'identity');
      expect(s.status).toBe('flag');
      expect(s.reasons).toEqual(['🔴 Same WhatsApp as @someone_else (rejected)']);
      expect(s.sources?.map((c) => c.key)).toEqual(['account', 'identity', 'shared', 'mule']);
   });

   it('nothing wrong is not the same as proven: green still needs evidence', () => {
      const risk = [check('account', 'ok'), check('shared', 'ok'), check('mule', 'ok')];
      // No ID, no Facebook: the risk checks are clean but there is nothing to prove who they are.
      expect(step(truthFunnel(dossier(), [], NOW, risk), 'identity').status).toBe('none');
      expect(step(truthFunnel(real, [], NOW, risk), 'identity').status).toBe('proven');
   });

   it("our own red without the risk check's shows as yellow, so red always means the risk check said stop", () => {
      const notFit = dossier({
         prescreens: [
            {
               created_at: '2026-11-21T00:00:00Z',
               status: 'graded',
               score: 40,
               verdict: 'weak',
               team_decision: 'not_fit',
               flags: []
            } as never
         ]
      });
      expect(step(truthFunnel(notFit, [], NOW, [check('prescreen', 'ok')]), 'prescreen').status).toBe('check');
      expect(step(truthFunnel(notFit, [], NOW, [check('prescreen', 'stop', ['team: not a fit'])]), 'prescreen').status).toBe('flag');
   });

   it('checks no layer claims show under "Also checked"', () => {
      expect(otherChecks([check('loans', 'ok'), check('ai_review', 'watch'), check('device', 'ok')]).map((c) => c.key)).toEqual([
         'ai_review'
      ]);
   });

   it('worstOf: stop beats watch beats ok; none only when all are none', () => {
      expect(worstOf([check('a', 'ok'), check('b', 'watch')])).toBe('check');
      expect(worstOf([check('a', 'none'), check('b', 'ok')])).toBe('proven');
      expect(worstOf([check('a', 'none')])).toBe('none');
   });
});

describe('income papers: how long and which currency', () => {
   const paper = (metrics: Record<string, unknown>, over: Record<string, unknown> = {}, user: Partial<Dossier['user']> = {}) =>
      step(
         truthFunnel(
            dossier(
               {
                  income_docs: [
                     {
                        created_at: '2026-11-22T00:00:00Z',
                        doc_type: 'payslip',
                        verdict: 'looks_good',
                        score: 82,
                        risk: 'green',
                        decision: null,
                        currency: 'PHP',
                        metrics,
                        ...over
                     } as never
                  ]
               },
               user
            ),
            [],
            NOW
         ),
         'income'
      );
   it('half a month is written for its days and not compared', () => {
      const s = paper({ net_pay: 5_000, months_covered: 0.49 });
      expect(s.evidence).toBe('1 send · AI: looks good · shows ~₱5k for 15 days');
      expect(s.status).toBe('proven');
   });
   it('a few days of money in are never "/mo"', () => {
      const s = paper({ total_in: 4_000, monthly_in: 16_000, months_covered: 0.25 }, { doc_type: 'gcash_history' });
      expect(s.evidence).toContain('shows ~₱4k coming in for up to 7 days');
      expect(s.evidence).not.toContain('/mo');
   });
   it('all the money that came in is never put next to the pay they said; their payslips added up are', () => {
      const history = {
         created_at: '2026-11-22T00:00:00Z',
         doc_type: 'bank_statement',
         verdict: 'looks_good',
         score: 82,
         risk: 'green',
         decision: null,
         currency: 'PHP',
         metrics: { monthly_in: 24_000, total_in: 24_000, months_covered: 1 }
      };
      const money = 'shows ~₱24k a month coming in (all money, not only pay)';
      const evidence = (over: object) =>
         step(truthFunnel(dossier({ income_docs: [history as never], ...over }, { monthly_income: 'under_200' }), [], NOW), 'income')
            .evidence;
      expect(evidence({})).toBe(`1 send · AI: looks good · ${money}`);
      const sent = { created_at: '2026-11-20T00:00:00Z', payslip_month: { status: 'full', gross: 20_000, net: 16_500, months: 1 } };
      expect(evidence({ prescreens: [sent as never] })).toBe(
         `1 send · AI: looks good · ${money} · payslips add up to ₱16,500 a month vs said under ₱12k`
      );
   });
   it('what they said is their sign-up answer, not the band we placed them in', () => {
      const s = paper({ net_pay: 12_000, months_covered: 1 }, {}, { monthly_income: '10_14k', loan_checkin: { sign_up: { band: 'b25' } } });
      expect(s.evidence).toContain('shows ~₱12k/mo vs said ₱25k+');
   });
   it('another currency is written as it is and not compared', () => {
      expect(paper({ net_pay: 2_500_000, months_covered: 1 }, { currency: 'IDR' }, { market: 'id' }).evidence).toContain(
         'shows IDR 2,500,000/mo'
      );
      const usd = paper({ net_pay: 300, months_covered: 1 }, { currency: 'USD' });
      expect(usd.evidence).toContain('shows USD 300/mo');
      expect(usd.evidence).not.toContain('vs said');
      expect(usd.status).toBe('proven');
   });
   it('currency not loaded yet: no amount', () => {
      expect(paper({ net_pay: 15_000 }, { currency: undefined }).evidence).toBe('1 send · AI: looks good');
   });
});

describe('no papers, and no-shows kept only as rows', () => {
   const incomeCheck = (lines: string[]): AdminRiskCheck => ({ key: 'income', title: 'Income', status: 'watch', lines });
   it('no papers at all stays grey, with no amber reason; any other line still shows', () => {
      const none = step(truthFunnel(dossier(), [], NOW, [incomeCheck([NO_PROOF_LINE])]), 'income');
      expect(none.status).toBe('none');
      expect(none.reasons ?? []).toEqual([]);
      expect(step(truthFunnel(dossier(), [], NOW, [incomeCheck([NO_PROOF_LINE, 'test line'])]), 'income').status).toBe('check');
   });
   it('an active no_show row is a no-show; an attended or old row is not', () => {
      const call = (no_shows: unknown[]) => step(truthFunnel(dossier({ no_shows } as never), [], NOW), 'call');
      expect(call([{ kind: 'no_show', active: true }])).toMatchObject({ status: 'flag', evidence: 'No-show' });
      expect(call([{ kind: 'no_show', active: false }]).status).toBe('none');
      expect(call([{ kind: 'attended', active: true }])).toMatchObject({ status: 'proven', evidence: 'Showed up' });
   });
});

describe('first call and since', () => {
   const CALL = '2026-11-25T03:00:00.000Z';
   const came = { video_call_outcome: 'attended', video_call_starts_at: CALL };
   const paper = (created_at: string, over: object = {}) =>
      ({ created_at, verdict: 'looks_good', decision: null, metrics: null, ...over }) as never;
   const keys = (d: Dossier) => {
      const p = splitAtCall(truthFunnel(d, [], NOW), d, CALL);
      return { then: p.then.map((s) => s.key), since: p.since.map((s) => s.key) };
   };

   it('no first call before it happens or after a no-show', () => {
      expect(firstCallAt(dossier(), NOW)).toBeNull();
      expect(firstCallAt(dossier({}, { video_call_starts_at: '2026-12-05T03:00:00.000Z' }), NOW)).toBeNull();
      expect(firstCallAt(dossier({}, { video_call_outcome: 'no_show', video_call_starts_at: CALL }), NOW)).toBeNull();
      const row = { kind: 'no_show', recorded_at: CALL, active: true };
      expect(firstCallAt(dossier({ no_shows: [row] }), NOW)).toBeNull();
   });

   it('the earliest call they came to, from the booking, the sheet, the transcript or the attended row', () => {
      expect(firstCallAt(dossier({}, came), NOW)).toBe(CALL);
      const sheet = { call_starts_at: CALL, created_at: '2026-11-25T04:00:00.000Z' } as never;
      expect(firstCallAt(dossier({ call_screenings: [sheet] }), NOW)).toBe(CALL);
      expect(firstCallAt(dossier({ no_shows: [{ kind: 'attended', recorded_at: CALL, active: false }] }), NOW)).toBe(CALL);
      // A second call booked for later never moves the date of the first.
      const later = { video_call_outcome: 'attended', video_call_starts_at: '2026-12-01T03:00:00.000Z' };
      expect(firstCallAt(dossier({ call_screenings: [sheet] }, later), NOW)).toBe(CALL);
   });

   it('papers sent after the call are not shown as part of it', () => {
      expect(keys(dossier({ income_docs: [paper('2026-11-24T00:00:00.000Z')] }, came))).toEqual({
         then: ['said', 'prescreen', 'identity', 'income', 'call'],
         since: ['asked', 'repaid']
      });
      expect(keys(dossier({ income_docs: [paper('2026-12-01T00:00:00.000Z')] }, came))).toEqual({
         then: ['said', 'prescreen', 'identity', 'call'],
         since: ['income', 'asked', 'repaid']
      });
      // The date is of the paper the row reads: the decided one, not the newest.
      const both = [paper('2026-12-01T00:00:00.000Z'), paper('2026-11-24T00:00:00.000Z', { decision: 'approved' })];
      expect(keys(dossier({ income_docs: both }, came)).then).toContain('income');
      // Every send asked again: the newest one's date.
      expect(keys(dossier({ income_docs: [paper('2026-12-01T00:00:00.000Z', { verdict: 'resend' })] }, came)).since).toContain('income');
      // Never sent any: we had none at the call.
      expect(keys(dossier({}, came)).then).toContain('income');
   });
});

describe('income papers: red needs evidence', () => {
   const line = '1 send: latest (Dec 14) payslip needs_review score 30, AI repay chance ~33%, payslip shows ~₱16,969/month';
   const risk = (code: string): AdminRiskCheck[] => [
      { key: 'income', title: 'Proof of income', status: 'stop', lines: [line, `fake / someone else’s signs: ${code}`] } as never
   ];
   const paper = dossier({
      income_docs: [{ created_at: '2026-11-22T00:00:00Z', currency: 'PHP', verdict: 'needs_review', score: 30, risk: 'red' } as never]
   });
   const income = (code: string, flags?: unknown[]) =>
      step(truthFunnel(paper, [], NOW, risk(code), flags && allWorries([{ flags, files: [] }])), 'income');
   const words = (s: TruthStep) => [s.evidence, ...(s.reasons ?? []), ...(s.sources ?? []).flatMap((c) => c.lines)].join(' ');

   it('an AI stamp alone is amber: maybe an enhancer, said once, also from the risk check’s own line', () => {
      const s = income('ai label', [{ code: 'ai_label', severity: 'red', detail: 'a.jpg is labelled as AI-made.' }]);
      expect(s.status).toBe('check');
      expect(s.reasons).toEqual(['🟡 AI changed this photo, maybe an enhancer app']);
      const own = 'AI stamp on a photo, not proof of a fake: a photo enhancer like Remini leaves it too. Ask for the original';
      const checks = [{ key: 'income', title: 'Proof of income', status: 'watch', lines: [line, own] } as never];
      const worries = allWorries([{ flags: [{ code: 'ai_label', severity: 'red', detail: 'a.jpg is labelled as AI-made.' }], files: [] }]);
      expect(step(truthFunnel(paper, [], NOW, checks, worries), 'income').reasons).toEqual(['🟡 AI changed this photo, maybe an enhancer app']);
   });

   it('an AI maker’s name in the file stays red and says so in words, never as a code or a score', () => {
      const s = income('ai generator', [{ code: 'ai_generator', severity: 'red', detail: 'a.jpg carries a tag.' }]);
      expect(s.status).toBe('flag');
      expect(s.worries?.[0].title).toBe('The photo file says AI made it');
      expect(words(s)).not.toMatch(/ai generator|fraud signs|score|30\/100|repay chance|needs_review/);
      expect(words(s)).toContain('payslip, needs a look, payslip shows ~₱16,969/month');
   });

   it('a weak sign is amber: nothing hard to show', () => {
      const s = income('ai image size', [{ code: 'ai_image_size', severity: 'orange', detail: 'a.jpg is 2048×1536.' }]);
      expect(s.status).toBe('check');
      expect(s.reasons).toEqual(['🟡 The photo has an unusual size']);
   });

   it('the risk check’s own weak line is not said twice, and stays when the papers have nothing to add', () => {
      const weak = 'weak signs, not proof of a fake: a photo has an unusual size (some cameras use it too)';
      const checks = [{ key: 'income', title: 'Proof of income', status: 'watch', lines: [line, weak] } as never];
      const at = (flags: unknown[]) => step(truthFunnel(paper, [], NOW, checks, allWorries([{ flags, files: [] }])), 'income');
      const said = at([{ code: 'ai_image_size', severity: 'orange', detail: 'a.jpg is 2048×1536.' }]);
      expect([said.status, said.reasons]).toEqual(['check', ['🟡 The photo has an unusual size']]);
      expect(words(said)).not.toContain('weak signs');
      const none = at([]);
      expect([none.status, none.reasons]).toEqual(['check', [`🟡 ${weak}`]]);
   });

   it('papers that did not load change no colour, and the code is still put in words', () => {
      const s = income('ai label');
      expect(s.status).toBe('flag');
      expect(words(s)).toContain('AI changed this photo, maybe an enhancer app');
      expect(words(income('ai generator'))).toContain('The photo file says AI made it');
   });
});
