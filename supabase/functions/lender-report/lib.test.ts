import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { handleLenderReport, type ReportCheck } from './lib.ts';

const post = (body: string, headers: Record<string, string> = {}, query = '') =>
   new Request(`https://example.com/lender-report${query}`, { method: 'POST', body, headers });
const spy = (answer: unknown, message?: string) => {
   const calls: unknown[] = [];
   const check: ReportCheck = (args) => {
      calls.push(args);
      return Promise.resolve({ data: answer, error: message ? { message } : null });
   };
   return { calls, check };
};

Deno.test('passes only the password and the first forwarded address, whatever else is in the request', async () => {
   const { calls, check } = spy({ error: 'wrong_password' });
   const body = JSON.stringify({ password: 'nope', p_ip: '192.0.2.99', select: 'x' });
   const headers = { 'x-forwarded-for': '192.0.2.1, 10.0.0.1', prefer: 'tx=rollback' };
   const res = await handleLenderReport(post(body, headers, '?select=error::int'), check);
   assertEquals(res.status, 200);
   assertEquals(await res.json(), { error: 'wrong_password' });
   assertEquals(calls, [{ p_password: 'nope', p_ip: '192.0.2.1' }]);
});

Deno.test('the address the network saw comes before the forwarded list', async () => {
   const { calls, check } = spy({ error: 'wrong_password' });
   const forwarded = '192.0.2.1, 10.0.0.1';
   await handleLenderReport(post('{"password":"nope"}', { 'cf-connecting-ip': ' 198.51.100.7 ', 'x-forwarded-for': forwarded }), check);
   await handleLenderReport(post('{"password":"nope"}', { 'cf-connecting-ip': ' ', 'x-forwarded-for': forwarded }), check);
   assertEquals(calls, [
      { p_password: 'nope', p_ip: '198.51.100.7' },
      { p_password: 'nope', p_ip: '192.0.2.1' }
   ]);
});

Deno.test('no address: null, so those callers share one count', async () => {
   const { calls, check } = spy({ error: 'locked' });
   assertEquals(await (await handleLenderReport(post('{"password":"nope"}'), check)).json(), { error: 'locked' });
   assertEquals(calls, [{ p_password: 'nope', p_ip: null }]);
});

Deno.test('the report comes back as it is', async () => {
   const report = { facility: { name: 'Made-up line' }, loans: [], ledger: [] };
   const res = await handleLenderReport(post('{"password":"made-up-pass"}'), spy(report).check);
   assertEquals(await res.json(), report);
   assertEquals(res.headers.get('Access-Control-Allow-Origin'), '*');
});

Deno.test('a body without a usable password never reaches the database', async () => {
   const { calls, check } = spy({});
   for (const body of ['', '{broken', 'null', '{}', '{"password":7}', '{"password":"  "}', JSON.stringify({ password: 'a'.repeat(201) })]) {
      assertEquals(await (await handleLenderReport(post(body), check)).json(), { error: 'wrong_password' });
   }
   assertEquals(calls, []);
});

Deno.test('a database error is a plain failure, without its text', async () => {
   const res = await handleLenderReport(post('{"password":"nope"}'), spy(null, 'inside detail').check);
   assertEquals(res.status, 500);
   assertEquals(await res.json(), { error: 'failed' });
});

Deno.test('preflight is answered, other methods are not', async () => {
   const { calls, check } = spy({});
   assertEquals((await handleLenderReport(new Request('https://example.com', { method: 'OPTIONS' }), check)).status, 200);
   assertEquals((await handleLenderReport(new Request('https://example.com'), check)).status, 405);
   assertEquals(calls, []);
});
