import { describe, expect, it } from 'vitest';

import { isAdminTab } from '@/app/admin/adminNav';
import { STAGES as REQUEST_STAGES } from '@/app/admin/requestPipeline';
import { STUCK_FIXTURES, STUCK_NOW, STUCK_PATHS } from '@/app/admin/stuck/stuckFixtures';
import {
   blockerWords,
   detailFacts,
   homeSummary,
   isPathsMissing,
   isListMissing,
   LIST_DAYS,
   onList,
   reachView,
   rowLinks,
   seenWords,
   stageWords,
   type StuckFacts,
   stuckRow,
   stuckRows,
   type SortKey,
   stuckView,
   updateSeen,
   tabCounts,
   toldWords,
   checklistAnswer,
   isChecklistMissing,
   parseChecklist,
   quietRows,
   whereNow
} from '@/app/admin/stuck/stuckModel';

const NOW = STUCK_NOW;
const rows = stuckRows(STUCK_FIXTURES, NOW, STUCK_PATHS);
// One person's row, also for someone the list no longer keeps.
const row = (id: string) => stuckRow(STUCK_FIXTURES.find((f) => f.user_id === id)!, NOW);
const person = (over: Partial<StuckFacts>): StuckFacts => ({
   user_id: 'u-x',
   username: 'borrower-x',
   name: 'Xena Cruz',
   stage: 'papers',
   since: '2026-12-24T05:00:00Z',
   whose: 'them',
   ...over
});

describe('stuck people: one row', () => {
   it('shows the name, else the username, and never breaks on neither', () => {
      expect(row('u-ana').name).toBe('Ana Reyes');
      expect(row('u-hana').name).toBe('@borrower-h');
      expect(stuckRow(person({ name: '  ', username: null }), NOW).name).toBe('No name');
   });

   it('says the step in the words the other admin pages already use', () => {
      const requests = Object.fromEntries(REQUEST_STAGES.map((s) => [s.key, s.label]));
      expect(stageWords('papers')).toBe(requests.papers);
      expect(stageWords('team_check')).toBe(requests.our_check);
      expect(stageWords('board')).toBe(requests.board);
      expect(stageWords('call')).toBe(requests.call);
      expect(stageWords('interview_open')).toBe('Started, not finished');
      expect(stageWords('signup')).toBe('Only signed up');
      expect(stageWords('decision')).toBe('Waiting for your yes or no');
      expect(stageWords('book_call')).toBe('Waiting to book');
   });

   it('one step can be two things to do: what stops them says which', () => {
      expect(row('u-carlo').stageWords).toBe('Call done, your yes or no');
      expect(stageWords('call', 'call_booked')).toBe('Waiting for the call');
      expect(stageWords('call', 'call_missed')).toBe('Missed the call');
      expect(stageWords('call', 'call_no_outcome')).toBe('Call time passed');
      expect(stageWords('grading', 'ai_not_graded')).toBe('Being checked');
      expect(stageWords('grading', 'ai_grade_failed')).toBe('Our check failed');
   });

   it('shows the team sentence exactly as the database wrote it', () => {
      for (const f of STUCK_FIXTURES.filter((x) => x.team_line)) {
         const r = row(f.user_id);
         expect(r.line).toBe(f.team_line);
         expect(r.lineGiven).toBe(true);
      }
   });

   it('an unknown step or reason does not break the page: the key is shown', () => {
      const r = row('u-mara');
      expect(r.stageWords).toBe('wallet setup');
      expect(r.line).toBe('wallet not made');
      expect(r.lineGiven).toBe(false);
      expect(r.reach.words).toBe('Not known');
      expect(r.list).toBe('them');
      expect(stageWords(null)).toBe('Not known');
      expect(blockerWords('paper_missing')).toBe('A paper is missing');
      expect(blockerWords(null)).toBe('');
      const odd = stuckRow(person({ whose: 'aliens', stage: '', since: 'not a date', blocker: undefined, team_line: '' }), NOW);
      expect(odd.list).toBe('other');
      expect(odd.waiting).toBe('');
      expect(odd.since).toBeNull();
      expect(odd.line).toBe('Not known');
   });

   it('says how long, and marks only our own side as late', () => {
      expect(row('u-ana').waiting).toBe('2 days');
      expect(row('u-ana').late).toBe(false);
      expect(row('u-bea').waiting).toBe('5 days');
      expect(row('u-bea').late).toBe(true);
      // Our own software: late after an hour.
      expect(row('u-dina').waiting).toBe('3 h');
      expect(row('u-dina').late).toBe(true);
      // Their side is never "late", however long.
      expect(row('u-ivy').waiting).toBe('40 days');
      expect(row('u-ivy').late).toBe(false);
   });

   it('says when they were last told and how, and when they were last seen', () => {
      expect(toldWords('2026-12-23T03:05:00Z', 'messenger')).toBe('Told Dec 23 by Messenger');
      expect(toldWords('2026-12-23T03:05:00Z', null)).toBe('Told Dec 23');
      expect(toldWords('2026-12-23T03:05:00Z', 'carrier_pigeon')).toBe('Told Dec 23 by carrier pigeon');
      // The database joins two ways with a plus.
      expect(toldWords('2026-12-23T03:05:00Z', 'push+messenger')).toBe('Told Dec 23 by Push and Messenger');
      expect(toldWords('2026-12-23T03:05:00Z', 'Messenger')).toBe('Told Dec 23 by Messenger');
      expect(toldWords(null, 'messenger')).toBe('No reminder on record');
      // Bangkok days: 18:30 UTC is already the next day there.
      expect(toldWords('2026-12-23T18:30:00Z', 'push')).toBe('Told Dec 24 by Push');
      // No day only means this list has none on record: "You're approved" goes out and is not in it.
      for (const id of ['u-gino', 'u-ana', 'u-carlo', 'u-kara'])
         expect([row(id).told, row(id).toldAt], id).toEqual(['No reminder on record', 'No reminder on record']);
      expect(row('u-jun').toldAt).toBe('Dec 24, 9:00 AM by Messenger');
      expect(seenWords('2026-12-24T11:20:00Z', NOW)).toBe('Seen 18 h ago');
      expect(seenWords(null, NOW)).toBe('Not seen');
      expect(row('u-ivy').seenAt).toBe('');
   });

   it('says how we can reach them; amber only when there is no way at all', () => {
      expect(reachView({ messenger: true, messenger_open: false, push: true, email: true })).toMatchObject({
         words: 'Messenger (closed), Push, Email',
         tone: 'plain'
      });
      expect(reachView({ messenger: true, messenger_open: true }).words).toBe('Messenger (open)');
      expect(reachView({ messenger: true, messenger_open: true }).note).toBe('');
      expect(reachView({ messenger: true }).note).toContain('24 hours');
      expect(reachView({ email: true })).toMatchObject({ words: 'Email only', tone: 'plain' });
      expect(reachView({ push: true }).words).toBe('Push');
      expect(reachView({ whatsapp: true, viber: true, telegram: true }).words).toBe('WhatsApp, Viber, Telegram');
      expect(reachView({ push: false, messenger: false, email: false })).toMatchObject({ words: 'No way to reach them', tone: 'warn' });
      // A Messenger window with no Messenger means nothing.
      expect(reachView({ messenger_open: true }).tone).toBe('warn');
      expect(reachView(null)).toMatchObject({ words: 'Not known', tone: 'plain' });
      expect(row('u-hana').reach.tone).toBe('warn');
   });

   it('shows the request amount and why it is held, and the group with its evidence, never a number', () => {
      expect(row('u-bea').amount).toBe('$15');
      expect(row('u-bea').requestWords).toBe('$15, Waiting for papers');
      // A loan form never sent: its amount, and that it was not sent.
      expect(row('u-faye').amount).toBe('$20');
      expect(row('u-faye').requestWords).toBe('$20, not sent');
      expect(row('u-ana').amount).toBeNull();
      expect(row('u-ana').requestWords).toBeNull();
      expect(stuckRow(person({ request: { amount: null, hold: 'brand_new_hold' } }), NOW).requestWords).toBe('Held: brand_new_hold');
      expect(stuckRow(person({ request: {} }), NOW).requestWords).toBe('Sent');
      expect(row('u-ana').risk).toEqual({
         label: 'New, pay proven',
         evidence: ['Payslip Dec 15, ₱9,200', 'Employer on the payslip matches what they said']
      });
      expect(row('u-carlo').risk).toBeNull();
      expect(stuckRow(person({ risk: { group: 'thin_file', label: null, evidence: null } }), NOW).risk).toEqual({
         label: 'thin file',
         evidence: []
      });
      expect(stuckRow(person({ risk: { group: null, label: '' } }), NOW).risk).toBeNull();
   });
});

describe('stuck people: the facts behind the sentence', () => {
   it('paper names and days, one row each: a word and the evidence', () => {
      expect(
         detailFacts({
            call_at: '2026-12-24T06:30:00Z',
            waiting_on_us: ['Payslip'],
            missing: ['Electric bill', 'GCash history'],
            sent_at: null
         })
      ).toEqual([
         { word: 'Missing papers', evidence: 'Electric bill, GCash history' },
         { word: 'Waiting for our check', evidence: 'Payslip' },
         { word: 'Call time', evidence: 'Dec 24, 1:30 PM Bangkok' }
      ]);
   });

   it('never prints anything else: what our AI wrote, ids, codes, keys nobody named', () => {
      const secret = 'something about their health';
      expect(
         detailFacts({
            flags: [secret],
            holds: [{ why: secret }],
            stopped: secret,
            brand_new_fact: secret,
            request_id: 'r-1',
            hold: 'awaiting_proof',
            answered: 2,
            total: 5,
            // A known name with the wrong kind of value.
            missing: [{ note: secret }],
            asked_at: secret,
            waiting_on_us: secret
         })
      ).toEqual([]);
      expect(detailFacts(null)).toEqual([]);
      expect(detailFacts([] as unknown as Record<string, unknown>)).toEqual([]);
      const whole = JSON.stringify(stuckRow(person({ detail: { flags: [secret], holds: [secret], note: secret } }), NOW));
      expect(whole).not.toContain(secret);
   });
});

describe('stuck people: values the list may start to send', () => {
   it('an expired request and a call time given up have their own words', () => {
      const expired = stuckRow(person({ stage: 'form', blocker: 'request_expired' }), NOW);
      expect([expired.stageWords, expired.line, expired.list]).toEqual(['Request expired', 'Their request expired', 'them']);
      const released = stuckRow(person({ stage: 'book_call', blocker: 'call_slot_released' }), NOW);
      expect([released.stageWords, released.line]).toEqual(['Waiting to book', 'Their call time was given up, no new one booked']);
   });

   it('a held request whose call time was given up waits to be booked, not for a call', () => {
      expect(stageWords('call', 'call_slot_released')).toBe('Waiting to book');
   });

   it('an answer after our yes or no: its own words, and only the page where it is read', () => {
      const r = stuckRow(person({ stage: 'decision', whose: 'us', blocker: 'answer_not_read' }), NOW);
      expect([r.stageWords, r.line, r.list]).toEqual(['Answered, nobody has looked', 'They answered, nobody has looked', 'us']);
      expect(rowLinks(r)).toEqual([
         { label: 'Open profile', to: '/admin/user/u-x' },
         { label: 'Open Proof requests', to: '/admin/proof-requests' }
      ]);
      expect(isAdminTab('proof-requests')).toBe(true);
   });

   it('a paper our AI is reading is never late, and says no waiting time: the day we get is the day of the request', () => {
      const f = person({ whose: 'system', blocker: 'paper_reading', since: '2026-12-22T13:00:00Z', request: { amount: 15 } });
      const r = stuckRow(f, NOW);
      expect([r.stageWords, r.late, r.waiting, r.since]).toEqual(['Our AI is reading their papers', false, '', null]);
      expect(whereNow([{ ...f, team_line: 'Our AI is reading their Payslip.' }], 'u-x', NOW)?.words).toBe(
         'Our AI is reading their papers · Our AI is reading their Payslip.'
      );
      // Anything else our own system holds that long is late.
      expect(stuckRow({ ...f, blocker: 'ai_not_graded' }, NOW).late).toBe(true);
   });

   it('a paper they told us they cannot get: ours, with the paper’s name and never their own words', () => {
      const f = person({
         whose: 'us',
         blocker: 'paper_cannot_get',
         detail: { missing: ['Payslip'], cannot_get: ['Payslip'], cannot_get_why: ['Payslip: private words'] }
      });
      const r = stuckRow(f, NOW);
      expect([r.stageWords, r.list]).toEqual(['They can’t get a paper', 'us']);
      expect(r.facts).toEqual([
         { word: 'Missing papers', evidence: 'Payslip' },
         { word: 'They say they cannot get', evidence: 'Payslip' }
      ]);
      expect(JSON.stringify(r)).not.toContain('private words');
      expect(rowLinks(r).map((l) => l.label)).toEqual(['Open profile']);
      expect(rowLinks(stuckRow({ ...f, request: { amount: 15 } }, NOW)).map((l) => l.to)).toEqual([
         '/admin/user/u-x',
         '/admin/requests?person=u-x'
      ]);
   });

   it('someone outside the interview path is never sent to Waiting to book: that page does not have them', () => {
      const labels = (detail: Record<string, unknown>) =>
         rowLinks(stuckRow(person({ stage: 'book_call', blocker: 'call_not_booked', detail }), NOW)).map((l) => l.label);
      expect(labels({ old_path: true })).toEqual(['Open profile']);
      expect(labels({ old_path: false })).toEqual(['Open profile', 'Open Waiting to book']);
      expect(labels({})).toEqual(['Open profile', 'Open Waiting to book']);
   });

   it('an answer nobody looked at is ours, whatever the step', () => {
      for (const stage of ['book_call', 'papers', 'form', 'brand_new_step'])
         expect(stuckView(stuckRows([person({ stage, whose: 'us' })], NOW), { tab: 'us' }).shown, stage).toBe(1);
   });

   it('nobody is dropped: no step, no reason, no facts still make a row and a step button', () => {
      const bare = { user_id: 'u-bare', username: null, name: null, stage: null, since: null, whose: null } as unknown as StuckFacts;
      const all = stuckView(stuckRows([bare, person({ stage: 'brand_new_step', blocker: 'brand_new_reason' })], NOW), { tab: 'all' });
      expect(all.shown).toBe(2);
      expect(all.groups.flatMap((g) => g.rows.map((r) => r.stageWords)).sort()).toEqual(['Not known', 'brand new step']);
      expect(stuckRow(person({ risk: { group: 'a', label: 'A', evidence: 'one line' as unknown as string[] } }), NOW).risk).toEqual({
         label: 'A',
         evidence: []
      });
   });
});

describe('stuck people: the lists', () => {
   it('counts who needs us, who we wait for, and what our own system holds', () => {
      expect(tabCounts(rows)).toEqual({ us: 3, them: 7, system: 1, all: 11 });
   });

   it('someone who stopped over 7 days ago is not on it, whoever has the next move; no date stays', () => {
      expect(LIST_DAYS).toBe(7);
      expect(rows.map((r) => r.userId)).not.toContain('u-ivy');
      expect(rows.map((r) => r.userId)).not.toContain('u-kara');
      const at = (ms: number) => ({ since: new Date(NOW - ms).toISOString() });
      const week = 7 * 24 * 3600 * 1000;
      expect(onList(at(week), NOW)).toBe(true);
      expect(onList(at(week + 1), NOW)).toBe(false);
      expect(onList({ since: null }, NOW)).toBe(true);
      for (const whose of ['us', 'them', 'system']) expect(stuckRows([person({ whose, ...at(week + 1) })], NOW)).toEqual([]);
      // By when they stopped, not by when they joined.
      expect(row('u-bea').joined).toBe('2026-11-28T06:00:00Z');
   });

   it('ranked by who is closest to a loan; the same number of dots left: who waits longest', () => {
      const us = stuckView(rows, { tab: 'us' });
      expect(us.groups).toHaveLength(1);
      expect(us.groups[0].title).toBe('Needs you');
      expect(us.groups[0].rows.map((r) => `${r.name} ${r.path?.left}`)).toEqual(['Bea Cruz 3', 'Carlo Mendoza 5', 'Ana Reyes 7']);
      const them = stuckView(rows, { tab: 'them' }).groups[0].rows.map((r) => `${r.name} ${r.path?.left ?? '?'}`);
      expect(them).toEqual([
         'Faye Villanueva 4',
         'Elmer Dela Cruz 5',
         'Jun Bautista 7',
         'Gino Ramos 9',
         'Leo Garcia 9',
         '@borrower-h 10',
         // Nobody can say how far: after the ones we know.
         'Mara Lim ?'
      ]);
      expect(stuckView(rows, { tab: 'system' }).groups[0].rows.map((r) => r.name)).toEqual(['Dina Santos']);
   });

   it('or by who waits longest, or by who stopped most lately', () => {
      const order = (sort: SortKey) => stuckView(rows, { tab: 'us', sort }).groups[0].rows.map((r) => r.name);
      expect(order('longest')).toEqual(['Bea Cruz', 'Ana Reyes', 'Carlo Mendoza']);
      expect(order('newest')).toEqual(['Carlo Mendoza', 'Ana Reyes', 'Bea Cruz']);
      // Without the dots the list still has an order.
      expect(stuckView(stuckRows(STUCK_FIXTURES, NOW), { tab: 'us' }).groups[0].rows.map((r) => r.name)).toEqual([
         'Bea Cruz',
         'Ana Reyes',
         'Carlo Mendoza'
      ]);
   });

   it('"All" keeps the lists apart, ours first', () => {
      const all = stuckView(rows, { tab: 'all' });
      expect(all.groups.map((g) => [g.title, g.rows.length])).toEqual([
         ['Needs you', 3],
         ['Waiting on them', 7],
         ['Our system', 1]
      ]);
      expect(all.shown).toBe(11);
   });

   it('someone with no date goes last, and whose move we cannot read is only in "All"', () => {
      const odd = stuckRows([...STUCK_FIXTURES, person({ user_id: 'u-odd', name: 'Odd One', whose: 'nobody', since: null })], NOW);
      expect(tabCounts(odd)).toEqual({ us: 3, them: 7, system: 1, all: 12 });
      const all = stuckView(odd, { tab: 'all' });
      expect(all.groups.map((g) => g.title)).toEqual(['Needs you', 'Waiting on them', 'Our system', 'Nobody’s move']);
      const noDate = stuckRows([person({ user_id: 'a', name: 'Aa', since: null }), person({ user_id: 'b', name: 'Bb' })], NOW);
      expect(noDate.map((r) => r.name)).toEqual(['Bb', 'Aa']);
   });

   const standing = (steps: Record<string, number> | null) =>
      Object.entries(steps ?? {})
         .filter(([, n]) => n)
         .map(([key, n]) => `${key} ${n}`)
         .join(', ');
   it('counts who stands on each dot, everybody once; a tap on a dot shows that many', () => {
      const all = stuckView(rows, { tab: 'all' });
      expect(standing(all.steps)).toBe('messenger 1, interview 3, payslip 1, history 1, yes 1, call 2, request 1, other 1');
      const payslip = stuckView(rows, { tab: 'all', step: 'payslip' });
      expect(payslip.groups.flatMap((g) => g.rows.map((r) => r.name))).toEqual(['Faye Villanueva']);
      // The numbers stay on screen while a dot is picked.
      expect(payslip.steps).toEqual(all.steps);
      expect(standing(stuckView(rows, { tab: 'us' }).steps)).toBe('yes 1, call 1, request 1');
      expect(stuckView(rows, { tab: 'all', step: 'other' }).groups[0].rows[0].name).toBe('Mara Lim');
   });

   it('a dot picked on another list that nobody here stands on shows everyone, not an empty page', () => {
      const us = stuckView(rows, { tab: 'us', step: 'payslip' });
      expect(us.step).toBeNull();
      expect(us.shown).toBe(3);
   });

   it('no dots at all: no numbers, never a row of zeros', () => {
      expect(stuckView(stuckRows(STUCK_FIXTURES, NOW), { tab: 'all' }).steps).toBeNull();
      expect(standing(stuckView([], { tab: 'all' }).steps)).toBe('');
   });

   it('what the team told them last with the button; 12 hours later the next one may go', () => {
      expect(rows.find((r) => r.userId === 'u-elmer')?.update).toEqual({ words: 'Update sent 3 h ago by Rosa', fresh: true });
      const at = '2026-12-24T12:00:00Z';
      expect(updateSeen({ at, by: null, ways: ['email'] }, NOW)).toEqual({ words: 'Update sent 17 h ago', fresh: false });
      expect(updateSeen({ at: '2026-12-25T02:00:00Z', by: 'Rosa', ways: [] }, NOW)).toEqual({ words: 'Update sent 3 h ago, it reached nobody', fresh: false });
      expect(updateSeen(null, NOW)).toBeNull();
   });

   it('the dots’ function not there yet is told apart from a real fault', () => {
      expect(isPathsMissing({ code: 'PGRST202', message: 'Could not find the function' })).toBe(true);
      expect(isPathsMissing({ code: '42883', message: 'function public.admin_people_paths(uuid[]) does not exist' })).toBe(true);
      expect(isPathsMissing({ code: '42883', message: 'function app_private.person_stage(uuid) does not exist' })).toBe(false);
      expect(isPathsMissing({ code: 'P0001', message: 'Admins only' })).toBe(false);
   });

   it('finds a person by name or username', () => {
      expect(stuckView(rows, { tab: 'all', search: 'reyes' }).groups[0].rows.map((r) => r.name)).toEqual(['Ana Reyes']);
      expect(stuckView(rows, { tab: 'all', search: ' @Borrower-H ' }).shown).toBe(1);
      expect(stuckView(rows, { tab: 'all', search: 'nobody by this name' })).toMatchObject({ shown: 0, groups: [] });
      // On the wrong list there is nobody to find.
      expect(stuckView(rows, { tab: 'us', search: 'faye' }).shown).toBe(0);
   });

   it('"Joined this week" leaves out the old sign-ups', () => {
      const week = stuckView(rows, { tab: 'them', joinedDays: 7, now: NOW });
      expect(week.groups[0].rows.map((r) => r.name)).toEqual(['Jun Bautista', 'Gino Ramos', 'Leo Garcia', '@borrower-h', 'Mara Lim']);
   });
});

describe('stuck people: Home, the person page, and where a row leads', () => {
   it('Home: the three numbers and the five closest to a loan', () => {
      const home = homeSummary(rows, NOW);
      expect(home.line).toBe('3 need you · 7 waiting on them · 1 our system');
      expect(home.top.map((r) => `${r.name} ${r.path?.here} ${r.waiting}`)).toEqual([
         'Bea Cruz request 5 days',
         'Faye Villanueva payslip 3 days',
         'Elmer Dela Cruz call 7 days',
         'Carlo Mendoza call 22 h',
         'Ana Reyes yes 2 days'
      ]);
      expect(home.steps).toEqual(stuckView(rows, { tab: 'all' }).steps);
      expect(homeSummary(stuckRows([person({ whose: 'us' })], NOW), NOW).line).toBe('1 needs you · 0 waiting on them · 0 our system');
      expect(homeSummary([], NOW).top).toEqual([]);
   });

   it('the person page: step, the same sentence, how long; nothing for someone who is not stuck', () => {
      expect(whereNow(STUCK_FIXTURES, 'u-gino', NOW)?.words).toBe(
         `Started, not finished · ${STUCK_FIXTURES.find((f) => f.user_id === 'u-gino')?.team_line}`
      );
      // A sentence with no days in it gets them.
      expect(whereNow(STUCK_FIXTURES, 'u-carlo', NOW)?.words).toBe(
         'Call done, your yes or no · Call done Dec 24, not approved or turned down yet. · 22 h'
      );
      // No sentence and no known reason: the step is said once.
      expect(whereNow([person({ team_line: null })], 'u-x', NOW)?.words).toBe('Papers missing · 24 h');
      expect(whereNow(STUCK_FIXTURES, 'u-nobody', NOW)).toBeNull();
   });

   it('a row leads to the pages the team already has, and to none that messages or decides here', () => {
      const labels = (id: string) => rowLinks(row(id)).map((l) => l.label);
      expect(labels('u-ana')).toEqual(['Open profile', 'Open in New applicants', 'Open Pre-screening']);
      expect(labels('u-bea')).toEqual(['Open profile', 'Open their request']);
      expect(labels('u-carlo')).toEqual(['Open profile', 'Open call sheet']);
      expect(labels('u-elmer')).toEqual(['Open profile', 'Open Waiting to book']);
      expect(labels('u-gino')).toEqual(['Open profile']);
      // The Requests page has a loan form for 7 days after they last touched it.
      expect(labels('u-faye')).toEqual(['Open profile', 'Open their request']);
      const old = { ...STUCK_FIXTURES.find((f) => f.user_id === 'u-faye')!, since: '2026-12-10T13:00:00Z' };
      expect(rowLinks(stuckRow(old, NOW)).map((l) => l.label)).toEqual(['Open profile']);
      expect(rowLinks(row('u-bea'))[1].to).toBe('/admin/requests?person=u-bea');
      for (const r of rows)
         for (const link of rowLinks(r)) {
            const tab = /^\/admin\/([a-z-]+)/.exec(link.to)?.[1] ?? '';
            expect(tab === 'user' || isAdminTab(tab), link.to).toBe(true);
         }
   });

   it('knows when the database does not have the list yet', () => {
      expect(
         isListMissing({ code: 'PGRST202', message: 'Could not find the function public.admin_stuck_people(p_days) in the schema cache' })
      ).toBe(true);
      expect(isListMissing({ code: '42883', message: 'function public.admin_stuck_people(integer) does not exist' })).toBe(true);
      expect(isListMissing({ code: '42501', message: 'Admins only' })).toBe(false);
      // Something else missing inside the function is a fault, not "not switched on".
      expect(isListMissing({ code: '42883', message: 'function app_private.person_stage(uuid) does not exist' })).toBe(false);
      expect(isListMissing(null)).toBe(false);
   });
});

describe('stuck people: the made-up people', () => {
   it('cover every place a person can stop, with no real account in them', () => {
      const stages = new Set(STUCK_FIXTURES.map((f) => f.stage));
      for (const stage of [
         'signup',
         'contact',
         'interview_start',
         'interview_open',
         'grading',
         'decision',
         'asked',
         'book_call',
         'call',
         'form',
         'papers',
         'team_check'
      ])
         expect(stages.has(stage), stage).toBe(true);
      for (const f of STUCK_FIXTURES) expect(f.username).toMatch(/^borrower-[a-z]$/);
   });
});

describe('the one checklist', () => {
   it('reads the database’s answer; what this page does not know is left out, never guessed', () => {
      const c = parseChecklist({
         answer: 'us',
         line: 'Nobody decided yet.',
         lines: [{ key: 'id', label: 'ID', state: 'done', text: 'checked' }, { key: 'x', label: 'New', state: 'odd', text: '' }, null, { key: 'pay', label: 'Pay', state: 'person' }]
      });
      expect(c?.lines).toEqual([
         { key: 'id', label: 'ID', state: 'done', text: 'checked' },
         { key: 'pay', label: 'Pay', state: 'person', text: '' }
      ]);
      expect(checklistAnswer(c)).toBe('Needs you');
      for (const raw of [null, undefined, 'x', {}, { answer: 'maybe' }]) expect(parseChecklist(raw)).toBeNull();
      expect(checklistAnswer(null)).toBe('');
      expect(checklistAnswer(parseChecklist({ answer: 'no' }))).toBe('');
   });
   it('not there yet is not a fault; something missing inside it is', () => {
      expect(isChecklistMissing({ code: 'PGRST202' })).toBe(true);
      expect(isChecklistMissing({ code: '42883', message: 'function public.admin_person_checklist(uuid) does not exist' })).toBe(true);
      expect(isChecklistMissing({ code: '42883', message: 'function app_private.paper_tone(jsonb) does not exist' })).toBe(false);
      expect(isChecklistMissing(null)).toBe(false);
   });
});

describe('the bottom of the ranking', () => {
   const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
   const low = (id: string, hours: number | null, over: Partial<StuckFacts> = {}) =>
      person({ user_id: id, name: id, stage: 'interview_open', since: ago(60), check_in_at: hours === null ? null : ago(hours), ...over });
   const all = [
      low('Quiet', 30),
      low('Longer', 50),
      low('Asked today', 5),
      low('Never asked', null),
      low('Further', 30, { stage: 'papers' })
   ];

   it('no answer for a day after we checked in = off the ranking, the counts and Home', () => {
      expect(
         stuckRows(all, NOW)
            .map((r) => r.name)
            .sort()
      ).toEqual(['Asked today', 'Further', 'Never asked']);
      expect(homeSummary(stuckRows(all, NOW), NOW).counts.all).toBe(3);
   });

   it('they are named apart, the last asked first; a no and somebody old are not', () => {
      expect(quietRows(all, NOW).map((r) => `${r.name}: ${r.line}`)).toEqual([
         'Quiet: Started, not finished, we asked 30 h ago',
         'Longer: Started, not finished, we asked 2 days ago'
      ]);
      expect(quietRows([low('Old', 100, { since: ago(24 * 9) })], NOW)).toEqual([]);
   });
});
