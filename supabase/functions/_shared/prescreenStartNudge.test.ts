import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

Deno.env.set('TELEGRAM_BOT_TOKEN', Deno.env.get('TELEGRAM_BOT_TOKEN') ?? 'test');
Deno.env.set('UNSUBSCRIBE_SECRET', 'test-secret');
const { connectedAt, emailRetryDue, runPrescreenStartNudges, startNudgeDue, startNudgeEmail, startNudgeText, startNudgeWhatsAppText } = await import(
   './prescreenStartNudge.ts'
);
const { lastChatMoment } = await import('./stillInterested.ts');
type Senders = import('./prescreenStartNudge.ts').Senders;

const H = 3600000;
const now = Date.parse('2026-11-24T02:00:00Z'); // 10:00 Manila
const user = (o: Partial<{ fbHoursAgo: number | null; waHoursAgo: number | null; nudges: number; lastHoursAgo: number | null }>) => ({
   id: 'u',
   messenger_verified_at: o.fbHoursAgo === null ? null : new Date(now - (o.fbHoursAgo ?? 3) * H).toISOString(),
   whatsapp_verified_at: o.waHoursAgo == null ? null : new Date(now - o.waHoursAgo * H).toISOString(),
   prescreen_start_nudges: o.nudges ?? 0,
   prescreen_start_nudged_at: o.lastHoursAgo == null ? null : new Date(now - o.lastHoursAgo * H).toISOString()
});

Deno.test('startNudgeDue: first reminder an hour after connecting Facebook', () => {
   assertEquals(startNudgeDue(user({ fbHoursAgo: 0.5 }), false, now), null);
   assertEquals(startNudgeDue(user({ fbHoursAgo: 1 }), false, now), 1);
   assertEquals(startNudgeDue(user({ fbHoursAgo: 11 }), false, now), 1);
});

Deno.test('startNudgeDue: second reminder 24h after the first, never a third', () => {
   assertEquals(startNudgeDue(user({ fbHoursAgo: 30, nudges: 1, lastHoursAgo: 23 }), false, now), null);
   assertEquals(startNudgeDue(user({ fbHoursAgo: 30, nudges: 1, lastHoursAgo: 24 }), false, now), 2);
   assertEquals(startNudgeDue(user({ fbHoursAgo: 60, nudges: 2, lastHoursAgo: 30 }), false, now), null);
});

Deno.test('startNudgeDue: nothing once the pre-screening is sent, or a week after connecting', () => {
   assertEquals(startNudgeDue(user({ fbHoursAgo: 5 }), true, now), null);
   assertEquals(startNudgeDue(user({ fbHoursAgo: 7 * 24 + 1 }), false, now), null);
   assertEquals(startNudgeDue(user({ fbHoursAgo: null }), false, now), null);
});

Deno.test('startNudgeDue: WhatsApp-only connections count too, the earlier connection starts the clock', () => {
   assertEquals(startNudgeDue(user({ fbHoursAgo: null, waHoursAgo: 2 }), false, now), 1);
   assertEquals(connectedAt(user({ fbHoursAgo: 2, waHoursAgo: 5 })), now - 5 * H);
});

Deno.test('texts: Messenger has the continue link + sign-in hint; WhatsApp is one line', () => {
   const en = startNudgeText(1, 'en', 'Maria');
   assert(en.startsWith('Hi Maria! '));
   assert(en.includes('/continue?via=nudge'));
   assert(en.includes('Facebook, email or number you signed up with'));
   assert(startNudgeText(2, 'fil', null).includes('Bukas pa ang slot mo'));
   for (const n of [1, 2] as const) {
      const wa = startNudgeWhatsAppText(n);
      assert(!wa.includes('\n'));
      assert(wa.length < 300);
      assert(wa.includes('/continue?via=whatsapp'));
   }
});

Deno.test('run: nobody who got a "no papers" message today (Manila) is nudged again that day', async () => {
   const { fakeSvc } = await import('./fakeSvc.test-helper.ts');
   const now = Date.parse('2026-12-15T06:00:00Z'); // 14:00 Manila
   const connected = new Date(now - 2 * 3600_000).toISOString();
   const person = (id: string) => ({
      id,
      username: id,
      display_name: 'Test Person',
      messenger_psid: `psid-${id}`,
      preferred_locale: 'en',
      messenger_verified_at: connected,
      whatsapp_verified_at: null,
      prescreen_start_nudges: 0,
      prescreen_start_nudged_at: null,
      prescreen_path: true,
      is_test: false,
      loan_access_status: 'none',
      account_status: 'active',
      user_role: 'borrower',
      ghosted_at: null,
      blocked_for_good_at: null
   });
   const base = fakeSvc({
      telegram_bot_settings: [],
      users: [person('u1'), person('u2')],
      pre_screenings: [],
      signup_no_papers_steps: [{ user_id: 'u1', step: 'day2', claimed_at: new Date(now - 3600_000).toISOString() }]
   });
   // The real query also uses or; the stand-in lets it through (both people match them).
   const svc = {
      ...base,
      from: (t: string) => {
         const b = base.from(t) as Record<string, unknown>;
         b.or = () => b;
         return b;
      }
   };
   const res = (await runPrescreenStartNudges(svc, now, { dry: true })) as unknown as { would: Array<{ user_id: string }> };
   assertEquals(
      res.would.map((w) => w.user_id),
      ['u2']
   );
});

const manila = (t: string) => Date.parse(`${t}:00+08:00`);
const iso = (ms: number) => new Date(ms).toISOString();

Deno.test('lastChatMoment: an hour before the 24 hours end, or 21:00 the evening before when that is at night or early', () => {
   assertEquals(lastChatMoment(manila('2026-12-20T14:00')), manila('2026-12-21T13:00'));
   assertEquals(lastChatMoment(manila('2026-12-20T11:45')), manila('2026-12-21T10:45'));
   // closes 09:30 or 10:30: at most one run that morning, so the evening before
   assertEquals(lastChatMoment(manila('2026-12-20T10:30')), manila('2026-12-20T21:00'));
   assertEquals(lastChatMoment(manila('2026-12-20T11:30')), manila('2026-12-20T21:00'));
   // closes 22:30
   assertEquals(lastChatMoment(manila('2026-12-20T23:30')), manila('2026-12-21T21:00'));
   // closes 02:00 at night
   assertEquals(lastChatMoment(manila('2026-12-20T03:00')), manila('2026-12-20T21:00'));
   assertEquals(lastChatMoment(manila('2026-12-20T22:00')), manila('2026-12-21T21:00'));
});

Deno.test('startNudgeDue: whatever the hour they connected, the hourly runs send the 2nd while the chat is still open', () => {
   for (let minute = 0; minute < 24 * 60; minute += 5) {
      const wrote = manila('2026-12-20T00:00') + minute * 60000;
      const u = { id: 'u', messenger_verified_at: iso(wrote), whatsapp_verified_at: null, prescreen_start_nudges: 0, prescreen_start_nudged_at: null as string | null };
      const at: number[] = [];
      let secondRuns = 0;
      for (let run = manila('2026-12-20T00:40'); run < manila('2026-12-24T00:00'); run += H) {
         const hour = new Date(run + 8 * H).getUTCHours();
         if (run < wrote || hour < 9 || hour >= 21) continue;
         if (u.prescreen_start_nudges === 1 && run < wrote + 23 * H && startNudgeDue(u, false, run, wrote) === 2) {
            for (let r = run; r < wrote + 23 * H; r += H) {
               const h = new Date(r + 8 * H).getUTCHours();
               if (h >= 9 && h < 21) secondRuns++;
            }
         }
         const due = startNudgeDue(u, false, run, wrote);
         if (!due) continue;
         assertEquals(due, u.prescreen_start_nudges + 1);
         u.prescreen_start_nudges = due;
         u.prescreen_start_nudged_at = iso(run);
         at.push(run);
      }
      assertEquals(at.length, 2);
      assert(secondRuns >= 2, `connected at minute ${minute}: only one run to send the 2nd`);
      assert(at[1] < wrote + 23 * H, `connected at minute ${minute}: the 2nd came after the chat closed`);
      assert(at[1] - at[0] >= 4 * H, `connected at minute ${minute}: the two are too close`);
   }
});

Deno.test('startNudgeDue: chat closed or not known = the 24 hours, as before', () => {
   const wrote = now - 30 * H;
   assertEquals(startNudgeDue(user({ fbHoursAgo: 30, nudges: 1, lastHoursAgo: 20 }), false, now, wrote), null);
   assertEquals(startNudgeDue(user({ fbHoursAgo: 30, nudges: 1, lastHoursAgo: 20 }), false, now, null), null);
   assertEquals(startNudgeDue(user({ fbHoursAgo: 30, nudges: 1, lastHoursAgo: 24 }), false, now, wrote), 2);
});

Deno.test('emailRetryDue: only a 2nd reminder that reached nobody, a day later, with a real email', () => {
   const base = { ...user({ fbHoursAgo: 60, nudges: 2, lastHoursAgo: 21 }), prescreen_start_nudge_result: 'unreached', email: 'ana@example.com', email_unsubscribed_at: null };
   assertEquals(emailRetryDue(base, false, now), true);
   assertEquals(emailRetryDue(base, true, now), false);
   assertEquals(emailRetryDue({ ...base, prescreen_start_nudge_result: 'email' }, false, now), false);
   assertEquals(emailRetryDue({ ...base, prescreen_start_nudge_result: 'Messenger' }, false, now), false);
   assertEquals(emailRetryDue({ ...base, prescreen_start_nudge_result: null }, false, now), false);
   assertEquals(emailRetryDue({ ...base, prescreen_start_nudges: 1 }, false, now), false);
   assertEquals(emailRetryDue({ ...base, email: 'phone_63900@moodeng.app' }, false, now), false);
   assertEquals(emailRetryDue({ ...base, email_unsubscribed_at: iso(now) }, false, now), false);
   assertEquals(emailRetryDue({ ...base, prescreen_start_nudged_at: iso(now - 19 * H) }, false, now), false);
   assertEquals(emailRetryDue({ ...base, messenger_verified_at: iso(now - 169 * H) }, false, now), false);
   // Connected again after the one that failed
   assertEquals(emailRetryDue({ ...base, messenger_verified_at: iso(now - H) }, false, now), false);
});

Deno.test('email: both languages have the link, the way to stop and no code from a name', () => {
   for (const lang of ['en', 'fil'] as const) {
      const m = startNudgeEmail(lang, '<b>Ana</b>', 'https://example.com/unsub?u=1&t=2');
      assert(m.text.includes(`/continue?via=nudge_email&lang=${lang}`));
      assert(m.text.includes('https://example.com/unsub?u=1&t=2'));
      assert(m.html.includes('unsub?u=1&amp;t=2'));
      assert(!m.html.includes('<b>Ana'));
   }
   assert(startNudgeEmail('en', null, 'x').text.startsWith('Hi there,'));
   assert(startNudgeEmail('fil', null, 'x').text.startsWith('Hi,'));
});

const DAY = manila('2026-12-21T12:40');
const runWith = async (person: Record<string, unknown>, o: { rows?: Record<string, Record<string, unknown>[]>; twins?: unknown; twin?: Record<string, unknown>; messenger?: boolean; emailFails?: boolean; team?: boolean; dry?: boolean; wrote?: number; stoppedAt?: number; status?: number; twinError?: boolean; talksError?: boolean; at?: number; again?: number; claimLost?: boolean } = {}) => {
   const { fakeSvc } = await import('./fakeSvc.test-helper.ts');
   const u: Record<string, unknown> = {
      id: 'u1', username: 'ana', display_name: 'Ana Test', messenger_psid: 'p1', preferred_locale: 'en',
      messenger_verified_at: iso(DAY - 22 * H), whatsapp_verified_at: null, prescreen_start_nudges: 1, prescreen_start_nudged_at: iso(DAY - 16 * H),
      prescreen_start_nudge_result: 'Messenger', email: 'ana@example.com', email_unsubscribed_at: null, prescreen_path: true, is_test: false,
      loan_access_status: 'none', account_status: 'active', user_role: 'borrower', ghosted_at: null, blocked_for_good_at: null, ...person
   };
   const base = fakeSvc(
      { telegram_bot_settings: [], users: o.twin ? [u, { id: 'u2', loan_access_status: 'none', messenger_verified_at: null, whatsapp_verified_at: null, ...o.twin }] : [u], pre_screenings: [], messenger_contacts: [{ contact_id: 'p1', last_seen_at: iso(o.wrote ?? DAY - 22 * H), stopped_at: o.stoppedAt ? iso(o.stoppedAt) : null }], ...o.rows },
      { same_email_accounts: o.twins ?? [], prescreen_start_sms: 'no_number' }
   );
   const ors: string[] = [];
   const svc = {
      ...base,
      rpc: (fn: string) => (o.twinError && fn === 'same_email_accounts' ? Promise.resolve({ data: null, error: { message: 'boom' } }) : base.rpc(fn)),
      from: (t: string) => {
         const b = base.from(t) as Record<string, unknown>;
         b.or = (f: string) => (ors.push(f), b);
         if (o.talksError && t === 'intake_interviews') b.in = () => Promise.resolve({ data: null, error: { message: 'boom' } });
         // Another run got there first: nothing matches the claim any more.
         if (o.claimLost && t === 'users') b.maybeSingle = () => Promise.resolve({ data: null, error: null });
         return b;
      }
   };
   const calls: string[] = [];
   const out = {
      messenger: () => (calls.push('messenger'), Promise.resolve(o.messenger ? { ok: true } : { ok: false, reason: 'send_failed' })),
      contact: () => Promise.resolve({ status: o.status ?? 1 }),
      push: () => Promise.resolve({ sent: 0 }),
      whatsapp: () => (calls.push('whatsapp'), Promise.resolve({ ok: false, reason: 'x' })),
      email: (to: string) => (calls.push(`email ${to}`), o.emailFails ? Promise.reject(new Error('refused')) : Promise.resolve({})),
      telegram: () => (calls.push('team post'), Promise.resolve({})),
      adminChat: () => Promise.resolve('chat'),
      teamStepIn: () => (calls.push('team?'), Promise.resolve(o.team === true)),
      // "Still interested?" has its own test below; here it is not possible.
      ask: () => Promise.resolve(false)
   } as unknown as Senders;
   const res = (await runPrescreenStartNudges(svc, o.at ?? DAY, { dry: o.dry }, out)) as Record<string, unknown>;
   const first = calls.length;
   for (let i = 1; i <= (o.again ?? 0); i++) await runPrescreenStartNudges(svc, DAY + i * 24 * H, {}, out);
   return { res, calls, later: calls.slice(first), u, writes: base.writes, ors };
};
const OLD = { messenger_verified_at: iso(DAY - 60 * H), prescreen_start_nudges: 2, prescreen_start_nudged_at: iso(DAY - 30 * H), prescreen_start_nudge_result: 'unreached' };

Deno.test('run: Messenger took the 2nd one = no email', async () => {
   const { calls, u } = await runWith({}, { messenger: true });
   assertEquals(calls, ['team?', 'messenger', 'team post']);
   assertEquals([u.prescreen_start_nudges, u.prescreen_start_nudge_result], [2, 'Messenger']);
});

Deno.test('run: nothing took it = an email; not to who unsubscribed, not to a second account', async () => {
   const a = await runWith({});
   assertEquals(a.calls, ['team?', 'messenger', 'email ana@example.com', 'team post']);
   assertEquals(a.u.prescreen_start_nudge_result, 'email');
   const b = await runWith({ email_unsubscribed_at: iso(DAY - 90 * H) });
   assertEquals([b.calls.includes('email ana@example.com'), b.u.prescreen_start_nudge_result], [false, 'unreached']);
   const c = await runWith({}, { twins: [{ id: 'u2' }], twin: { messenger_verified_at: iso(DAY) } });
   assertEquals([c.calls.includes('email ana@example.com'), c.u.prescreen_start_nudge_result], [false, 'unreached']);
   // An older account that stopped as well is no reason to skip them; one that sent its sign-up is.
   const older = { twins: [{ id: 'u2' }], twin: { messenger_verified_at: iso(DAY - 50 * H) } };
   assertEquals((await runWith({}, older)).calls.includes('email ana@example.com'), true);
   const done = await runWith({}, { ...older, rows: { pre_screenings: [{ id: 'p2', user_id: 'u2', status: 'sent', team_decision: null }] } });
   assertEquals(done.calls.includes('email ana@example.com'), false);
   for (const twin of [{ loan_access_status: 'approved' }, { whatsapp_verified_at: iso(DAY) }]) {
      assertEquals((await runWith({}, { twins: [{ id: 'u2' }], twin })).calls.includes('email ana@example.com'), false);
   }
   assertEquals((await runWith({}, { twinError: true })).calls.includes('email ana@example.com'), false);
});

Deno.test('run: the team is in the chat, or they are answering now = wait; the 24-hour one never waits for the team check', async () => {
   assertEquals((await runWith({}, { team: true, messenger: true })).calls, ['team?']);
   const draft = [{ user_id: 'u1', status: 'open', team_decision: null, draft_at: iso(DAY - 10 * 60000) }];
   assertEquals((await runWith({}, { messenger: true, rows: { pre_screenings: draft } })).calls, []);
   // In the money questions: those save in intake_interviews.
   const open = [{ id: 's1', user_id: 'u1', status: 'open', team_decision: null, draft_at: iso(DAY - 5 * H) }];
   const talk = (o: Record<string, unknown>) => ({ pre_screenings: open, intake_interviews: [{ pre_screening_id: 's1', updated_at: iso(DAY - 5 * H), not_now_until: null, closed: null, ...o }] });
   assertEquals((await runWith({}, { messenger: true, rows: talk({ updated_at: iso(DAY - 20 * 60000) }) })).calls, []);
   assertEquals((await runWith({}, { messenger: true, rows: talk({}) })).calls, ['team?', 'messenger', 'team post']);
   // Told "not now", with a day to come back.
   assertEquals((await runWith({}, { messenger: true, rows: talk({ closed: 'not_now', not_now_until: '2027-01-15' }) })).calls, []);
   assertEquals((await runWith({}, { messenger: true, rows: talk({ closed: 'passed', not_now_until: '2027-01-15' }) })).calls, ['team?', 'messenger', 'team post']);
   assertEquals((await runWith({}, { messenger: true, rows: talk({ closed: 'not_now', not_now_until: '2026-12-21' }) })).calls, ['team?', 'messenger', 'team post']);
   const late = await runWith({ prescreen_start_nudged_at: iso(DAY - 24 * H), messenger_verified_at: iso(DAY - 30 * H) }, { team: true, wrote: DAY - 30 * H });
   assertEquals(late.calls, ['messenger', 'email ana@example.com', 'team post']);
});

Deno.test('run: an old 2nd reminder that reached nobody goes by email once', async () => {
   const a = await runWith(OLD);
   assertEquals(a.calls, ['email ana@example.com', 'team post']);
   assertEquals([a.u.prescreen_start_nudge_result, a.u.prescreen_start_nudged_at], ['email', iso(DAY)]);
   const failed = await runWith(OLD, { emailFails: true });
   assertEquals([failed.calls, failed.u.prescreen_start_nudge_result, failed.u.prescreen_start_nudged_at], [['email ana@example.com'], 'unreached', iso(DAY)]);
   const elsewhere = await runWith(OLD, { twins: [{ id: 'u2' }], twin: { messenger_verified_at: iso(DAY) } });
   assertEquals([elsewhere.calls, elsewhere.writes.length], [[], 0]);
   const sent = await runWith(OLD, { rows: { pre_screenings: [{ user_id: 'u1', status: 'sent', team_decision: null }] } });
   assertEquals(sent.calls, []);
});

Deno.test('run: a dry look sends and saves nothing', async () => {
   const a = await runWith(OLD, { dry: true });
   assertEquals([a.calls, a.writes.length], [[], 0]);
   assertEquals((a.res.would as Array<Record<string, unknown>>).map((w) => [w.nudge, w.email_retry]), [[2, true]]);
   assertEquals((await runWith({}, { dry: true })).writes.length, 0);
});

Deno.test('run: STOP on Messenger is never answered with an email, not now and not on a later day', async () => {
   for (const o of [{ stoppedAt: DAY - 21 * H }, { status: 2 }, { status: 3 }]) {
      const a = await runWith({}, { ...o, again: 3 });
      assertEquals(a.calls.filter((c) => c.startsWith('email')), []);
      assertEquals((await runWith(OLD, o)).calls, []);
   }
   // They wrote to us again after the STOP
   assertEquals((await runWith(OLD, { stoppedAt: DAY - 23 * H })).calls, ['email ana@example.com', 'team post']);
});

Deno.test('run: nobody gets the same one twice: later runs, or another run that was first', async () => {
   assertEquals((await runWith(OLD, { again: 3 })).later, []);
   assertEquals((await runWith({}, { messenger: true, again: 3 })).later, []);
   assertEquals((await runWith({}, { again: 3 })).later, []);
   assertEquals((await runWith(OLD, { claimLost: true })).calls, []);
   assertEquals((await runWith({}, { messenger: true, claimLost: true })).calls, ['team?']);
   // Both claims empty the old result, so a run that dies half-way leaves nothing to send again.
   for (const p of [{}, OLD]) {
      const claim = (await runWith(p, {})).writes[0].values as Record<string, unknown>;
      assertEquals(claim.prescreen_start_nudge_result, null);
      assertEquals(claim.prescreen_start_nudged_at, iso(DAY));
   }
});

Deno.test('run: at night, or when the interviews cannot be read, nothing goes out; only people still due are loaded', async () => {
   assertEquals((await runWith({}, { messenger: true, at: manila('2026-12-21T21:40') })).calls, []);
   const open = { pre_screenings: [{ id: 's1', user_id: 'u1', status: 'open', team_decision: null, draft_at: null }] };
   const a = await runWith({}, { messenger: true, talksError: true, rows: open });
   assertEquals([a.res.ok, a.calls, a.writes.length], [false, [], 0]);
   assertEquals((await runWith({}, { messenger: true })).ors[1], 'prescreen_start_nudges.lt.2,prescreen_start_nudge_result.eq.unreached');
});

Deno.test('run: the 2nd reminder asks "still interested?" on Messenger; not possible = the reminder as it was', async () => {
   const { fakeSvc } = await import('./fakeSvc.test-helper.ts');
   const now = Date.parse('2026-12-15T06:00:00Z'); // 14:00 Manila
   const go = async (nudges: number, can: boolean) => {
      const base = fakeSvc({
         telegram_bot_settings: [],
         users: [
            {
               id: 'u1', username: 'u1', display_name: 'Test Person', messenger_psid: 'c1', preferred_locale: 'en', messenger_verified_at: new Date(now - 30 * 3600_000).toISOString(),
               whatsapp_verified_at: null, prescreen_start_nudges: nudges, prescreen_start_nudged_at: nudges ? new Date(now - 25 * 3600_000).toISOString() : null, prescreen_start_nudge_result: null,
               prescreen_path: true, is_test: false, loan_access_status: 'none', account_status: 'active', user_role: 'borrower', ghosted_at: null, blocked_for_good_at: null, email: null, email_unsubscribed_at: null
            }
         ],
         pre_screenings: [],
         messenger_contacts: [{ contact_id: 'c1', last_seen_at: new Date(now - 20 * 3600_000).toISOString(), stopped_at: null }]
      });
      const svc = { ...base, from: (t: string) => { const b = base.from(t) as Record<string, unknown>; b.or = () => b; return b; } };
      const calls: string[] = [];
      const out = {
         ask: () => (calls.push('ask'), Promise.resolve(can)),
         messenger: () => (calls.push('reminder'), Promise.resolve({ ok: true })),
         contact: () => Promise.resolve(null),
         push: () => Promise.resolve(null),
         whatsapp: () => Promise.resolve({ ok: false }),
         email: () => Promise.resolve(),
         telegram: () => Promise.resolve({}),
         adminChat: () => Promise.resolve(null),
         teamStepIn: () => Promise.resolve(false)
      } as unknown as Senders;
      await runPrescreenStartNudges(svc, now, {}, out);
      return [calls, base.rows.users[0].prescreen_start_nudge_result];
   };
   assertEquals(await go(0, true), [['reminder'], 'Messenger']);
   assertEquals(await go(1, true), [['ask'], 'Messenger']);
   assertEquals(await go(1, false), [['ask', 'reminder'], 'Messenger']);
});
