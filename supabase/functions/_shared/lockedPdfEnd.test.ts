// Where a locked PDF ends: opened, asked, or told to the team (lockedPdfEnd.ts). Everybody here is made up.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { lockedEnd, lockedEndLine, type LockedEndRow, type LockedPaper, settleLockedPdfs } from './lockedPdfEnd.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const t = (name: string, fn: () => void | Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });
const NOW = Date.parse('2027-01-02T06:00:00Z');
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const row = (source: LockedEndRow['source'], more: Any = {}): LockedEndRow & Any => ({
   bucket: 'income-docs', path: `${source}.pdf`, user_id: 'u1', source, source_id: 's1', found_at: ago(5), asked_at: null, asked_elsewhere_at: null, ...more
});
const doc = (more: Any = {}): LockedPaper => ({
   source: 'income_doc', status: 'failed', verdict: 'resend', resend_reason: 'password_protected', decision: null, decided_at: null, error: 'password-protected PDF', notified_at: ago(4.9), analyzed_at: ago(4.95), later: 0, ...more
});
const end = (r: LockedEndRow, p: LockedPaper) => lockedEnd(r, p, NOW);
const kind = (r: LockedEndRow, p: LockedPaper) => Object.keys(end(r, p) ?? { none: 1 })[0];

t('proof of income: asked by its own message and the box, until they send another paper and the box is gone', () => {
   assertEquals(end(row('income_doc'), doc()), { asked: ago(4.9) });
   // Messenger closed: the card on their next step and the box are still there.
   assertEquals(end(row('income_doc'), doc({ notified_at: null })), { asked: ago(4.95) });
   const gone = end(row('income_doc', { asked_elsewhere_at: ago(4) }), doc({ later: 2 }));
   assert(gone && 'tell' in gone && gone.tell.includes('2 more papers'), JSON.stringify(gone));
   assertEquals(end(row('income_doc'), doc({ decision: 'approved', decided_at: ago(1) })), { told: ago(1) });
   // With a person for another reason: that card says it is locked. Skipped without a word (as before 15 December): the team hears it.
   assertEquals(kind(row('income_doc'), doc({ verdict: 'needs_review', resend_reason: null })), 'told');
   assertEquals(kind(row('income_doc'), doc({ verdict: 'needs_review', resend_reason: null, error: null })), 'tell');
});

t('too early: still being read, or found a moment ago; its paper is gone: nothing', () => {
   assertEquals(end(row('income_doc', { found_at: ago(0.2) }), doc()), null);
   assertEquals(end(row('income_doc'), doc({ status: 'processing', verdict: null })), null);
   assertEquals(kind(row('income_doc', { found_at: ago(7) }), doc({ status: 'processing', verdict: null })), 'tell');
   assertEquals(end(row('income_doc'), null), null);
});

t('sign-up history: the card asked at once; sent in with screenshots, the team card says it is locked', () => {
   const s = (more: Any = {}): LockedPaper => ({ source: 'statement', submitted_at: null, team_posted_at: null, unlock: 'failed', problems: ['locked'], ...more });
   assertEquals(end(row('statement'), s()), { asked: ago(5) });
   assertEquals(end(row('statement'), s({ submitted_at: ago(3), team_posted_at: ago(3) })), { told: ago(3) });
   assertEquals(kind(row('statement'), s({ submitted_at: ago(3) })), 'tell');
   assertEquals(kind(row('statement'), s({ submitted_at: ago(3), team_posted_at: ago(3), unlock: null, problems: ['old'] })), 'tell');
   assertEquals(end(row('statement'), s({ submitted_at: ago(0.1) })), null);
});

t('proof link and sign-up papers: their own asks count; a closed link nobody looked at does not', () => {
   const l = (more: Any = {}): LockedPaper => ({ source: 'proof_request', status: 'open', expires_at: ago(-24), reviewed_at: null, ...more });
   assertEquals([kind(row('proof_request'), l()), kind(row('proof_request'), l({ status: 'submitted', expires_at: ago(1) }))], ['asked', 'asked']);
   assertEquals([kind(row('proof_request'), l({ expires_at: ago(1) })), kind(row('proof_request'), l({ status: 'reviewed', reviewed_at: ago(1) }))], ['tell', 'told']);
   assertEquals(kind(row('proof_request', { asked_at: ago(4) }), l({ expires_at: ago(1) })), 'none');
   const p = (more: Any = {}): LockedPaper => ({ source: 'pre_screening', status: 'graded', team_decision: null, asked_at: null, ...more });
   assertEquals(end(row('pre_screening'), p({ asked_at: ago(4) })), { asked: ago(4) });
   assertEquals([kind(row('pre_screening'), p()), kind(row('pre_screening', { found_at: ago(7) }), p()), kind(row('pre_screening'), p({ team_decision: 'good' }))], ['none', 'tell', 'told']);
});

/** A small database: filters of locked_pdfs are kept, the rest gives the whole table. */
const db = (tables: Record<string, Any[]>) => {
   const from = (table: string) => {
      const tests: Array<(r: Any) => boolean> = [];
      let values: Any = null;
      const rows = () => {
         const hit = (tables[table] ?? []).filter((r) => tests.every((ok) => ok(r)));
         if (values) hit.forEach((r) => Object.assign(r, values));
         return structuredClone(hit);
      };
      const q: Any = {
         select: () => q, order: () => q, limit: () => q,
         update: (v: Any) => ((values = v), q),
         eq: (c: string, v: unknown) => (tests.push((r) => r[c] === v), q),
         in: (c: string, v: unknown[]) => (tests.push((r) => v.includes(r[c])), q),
         is: (c: string, v: unknown) => (tests.push((r) => (r[c] ?? null) === v), q),
         gte: (c: string, v: string) => (tests.push((r) => r[c] >= v), q),
         lte: (c: string, v: string) => (tests.push((r) => r[c] <= v), q),
         maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
         then: (ok: Any, no: Any) => Promise.resolve({ data: rows(), error: null }).then(ok, no)
      };
      return q;
   };
   return { from } as Any;
};
/** Nothing leaves the test. */
const offline = async (svc: Any, answer: 'ok' | 'down', opts: Any = {}) => {
   const real = globalThis.fetch;
   const posts: Any[] = [];
   const had = [Deno.env.get('TELEGRAM_API_TOKEN'), Deno.env.get('TELEGRAM_BOT_TOKEN')];
   Deno.env.set('TELEGRAM_API_TOKEN', 'x');
   globalThis.fetch = ((url: unknown, init?: RequestInit) => {
      if (!String(url).includes('sendMessage')) return Promise.reject(new Error('offline'));
      posts.push(JSON.parse(String(init?.body)));
      return answer === 'ok' ? Promise.resolve(new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) : Promise.reject(new Error('offline'));
   }) as typeof fetch;
   try {
      return { out: await settleLockedPdfs(svc, { now: NOW, ...opts }), posts };
   } finally {
      globalThis.fetch = real;
      if (had[0] == null) Deno.env.delete('TELEGRAM_API_TOKEN');
      else Deno.env.set('TELEGRAM_API_TOKEN', had[0]);
   }
};
const person = (id: string, more: Any = {}) => ({ id, username: `user${id}`, display_name: null, loan_access_status: 'none', ...more });
const paper = (id: string, user_id: string, more: Any = {}) => ({ ...(doc() as Any), source: undefined, later: undefined, id, user_id, created_at: ago(5), ...more });
const tables = () => ({
   telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '-100' }],
   users: [person('u1'), person('u2', { loan_access_status: 'rejected' }), person('u3')],
   income_documents: [paper('s1', 'u1'), paper('s1b', 'u1', { created_at: ago(4), verdict: 'needs_review', resend_reason: null }), paper('s2', 'u2'), paper('s2b', 'u2', { created_at: ago(4) }), paper('s3', 'u3')],
   locked_pdfs: [
      row('income_doc'),
      row('income_doc', { path: 'b.pdf', user_id: 'u2', source_id: 's2' }),
      row('income_doc', { path: 'c.pdf', user_id: 'u3', source_id: 's3' }),
      row('income_doc', { path: 'old.pdf', found_at: ago(24 * 20) }),
      row('income_doc', { path: 'open.pdf', opened_at: ago(1) })
   ]
});

t('the sweep: writes down who was asked, tells the team once about the one nobody asks, never about somebody turned down', async () => {
   const at = tables();
   const dry = await offline(db(at), 'ok', { dry: true });
   assertEquals([dry.out, dry.posts.length, at.locked_pdfs.filter((r) => r.team_told_at || r.asked_elsewhere_at).length], [['@useru1'], 0, 0]);
   // The post did not go out: said again next time.
   assertEquals([(await offline(db(at), 'down')).out, at.locked_pdfs[0].team_told_at], [[], null]);
   const first = await offline(db(at), 'ok');
   assertEquals([first.out, first.posts.length], [['@useru1'], 1]);
   assert(first.posts[0].text.includes('@useru1') && first.posts[0].text.includes('another paper') && !/bet|fake|password is/i.test(first.posts[0].text), first.posts[0].text);
   const said = at.locked_pdfs.map((r) => [Boolean(r.team_told_at), Boolean(r.asked_elsewhere_at)]);
   assertEquals(said, [[true, false], [false, false], [false, true], [false, false], [false, false]]);
   assertEquals((await offline(db(at), 'ok')).posts.length, 0);
});

t('one post for one person, also with several files', () => {
   const text = lockedEndLine('@maria', [{ source: 'income_doc', found_at: ago(30), why: 'A.' }, { source: 'statement', found_at: ago(30), why: 'B.' }]);
   assertEquals(text.split('\n').length, 4);
   assert(text.includes('2 locked PDFs') && text.includes('1 Jan'), text);
});
