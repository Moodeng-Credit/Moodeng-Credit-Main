// The look at Stableyard that moves no money: what is shown to the team, and what is never shown. Made-up answers.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { accountIdOk, namesIn, probeWith, redact, stateOnly, whyNot } from './stableyardProbe.ts';

Deno.test('a secret is never printed, whatever key it sits under', () => {
   const shown = redact({
      partner: {
         name: 'Test Partner',
         webhookSecret: 'whsec_made_up',
         apiKey: 'k_made_up',
         nested: { accessToken: 't_made_up', on: true }
      },
      features: ['bank_payout', 'deposit'],
      note: 'x'.repeat(200)
   }) as Record<string, unknown>;
   const text = JSON.stringify(shown);
   assert(!text.includes('whsec_made_up') && !text.includes('k_made_up') && !text.includes('t_made_up'));
   assertEquals((shown.partner as Record<string, unknown>).name, 'Test Partner');
   assertEquals(shown.features, ['bank_payout', 'deposit']);
   assertEquals(String(shown.note).length, 78);
});

Deno.test('names come out of a list, wrapped or not', () => {
   assertEquals(namesIn({ banks: [{ name: 'Bank One' }, { bankName: 'Wallet Two' }, { code: 'B3' }] }, 'banks'), [
      'Bank One',
      'Wallet Two',
      'B3'
   ]);
   assertEquals(namesIn([{ displayName: 'Base' }, { chainId: 56 }], 'networks'), ['Base', '56']);
   assertEquals(namesIn(null, 'banks'), []);
   assertEquals(namesIn({ error: 'no' }, 'banks'), []);
});

Deno.test('a refusal is said in their own words', () => {
   assertEquals(whyNot(200, {}), null);
   assertEquals(whyNot(401, { error: { code: 'unauthorized', message: 'Bad credentials' } }), '401 unauthorized: Bad credentials');
   assertEquals(whyNot(503, null), '503');
   assertEquals(whyNot(0, null), 'Stableyard did not answer.');
});

Deno.test('three read-only questions, and nothing else is asked', async () => {
   const asked: string[] = [];
   const probe = await probeWith((path) => {
      asked.push(path);
      if (path === '/v2/partners/config')
         return Promise.resolve({ status: 200, body: { partner: { name: 'Test Partner' }, payouts: { enabled: true } } });
      if (path.startsWith('/v2/payments/external-bank/banks'))
         return Promise.resolve({ status: 200, body: { banks: [{ name: 'Bank One' }, { name: 'Wallet Two' }] } });
      return Promise.resolve({ status: 403, body: { error: { code: 'forbidden', message: 'Not enabled' } } });
   });
   assertEquals(asked.sort(), ['/v2/deposit-networks', '/v2/partners/config', '/v2/payments/external-bank/banks?country=PH']);
   assert(probe.configured);
   if (!probe.configured) return;
   assertEquals(probe.login.ok, true);
   assertEquals(probe.banks, { ok: true, why: null, count: 2, some: ['Bank One', 'Wallet Two'] });
   assertEquals(probe.networks, { ok: false, why: '403 forbidden: Not enabled', count: 0, some: [] });
});

Deno.test('an account answer keeps its states and loses the person', () => {
   const shown = stateOnly({
      accountId: 'acct_made_up',
      firstName: 'Made',
      email: 'made@example.test',
      status: 'approved',
      verification: { eligibility: { status: 'eligible', reason: null }, documentNumber: '123456789' },
      capabilities: [
         {
            capability: 'bank_payout',
            country: 'PH',
            ready: false,
            nextAction: { type: 'complete_compliance', url: 'https://example.test/one-time' }
         }
      ]
   });
   const text = JSON.stringify(shown);
   assert(!text.includes('Made') && !text.includes('example.test') && !text.includes('123456789') && !text.includes('acct_made_up'));
   assertEquals(shown, {
      status: 'approved',
      verification: { eligibility: { status: 'eligible', reason: null } },
      capabilities: [{ capability: 'bank_payout', country: 'PH', ready: false, nextAction: { type: 'complete_compliance' } }]
   });
});

Deno.test('only a real-looking account id goes into a path, and three at most', async () => {
   assert(accountIdOk('acct_0123456789abcdef'));
   assert(!accountIdOk('acct_../../partners') && !accountIdOk('') && !accountIdOk(null));
   const asked: string[] = [];
   const probe = await probeWith(
      (path) => {
         asked.push(path);
         return Promise.resolve({ status: 200, body: path.endsWith('/capabilities') ? { capabilities: [] } : { status: 'approved' } });
      },
      ['acct_aaaaaaaa1', '../x', 'acct_aaaaaaaa2', 'acct_aaaaaaaa3', 'acct_aaaaaaaa4']
   );
   assert(probe.configured);
   assertEquals(probe.people.length, 3);
   assertEquals(probe.people[0], { ready: { capabilities: [] }, readyWhy: null, id: { status: 'approved' }, idWhy: null });
   assertEquals(asked.filter((p) => p.includes('/v2/accounts/')).length, 6);
   assert(!asked.some((p) => p.includes('..')));
});
