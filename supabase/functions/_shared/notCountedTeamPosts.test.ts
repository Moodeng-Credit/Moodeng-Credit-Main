import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type FakeSvc, fakeSvc } from './fakeSvc.test-helper.ts';
import { type FeedLoan, postDueTeamFeed } from './loanDueTeamFeed.ts';
import { postUpcomingDueDigest } from './teamLoanFeed.ts';

// A loan the team marked "not counted" is in none of their posts about loans due or late (George 2026-12-25). Everything
// that would go out to a chat is caught here. All people invented.

// Wed 28 Oct, 16:00 Bangkok.
const now = new Date('2026-10-28T09:00:00Z');

const ENV: Record<string, string> = {
   TELEGRAM_API_TOKEN: 'test',
   DISCORD_TEAM_WEBHOOK_URL: 'https://discord.com/api/webhooks/1/test'
};

/** Runs `work` with every request to a chat caught; answers the texts, one per request, "telegram: …" / "discord: …". */
const posts = async (work: () => Promise<unknown>): Promise<string[]> => {
   const realFetch = globalThis.fetch;
   const before = Object.keys(ENV).map((key) => [key, Deno.env.get(key)] as const);
   for (const [key, value] of Object.entries(ENV)) Deno.env.set(key, value);
   const sent: string[] = [];
   globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      const embed = body.embeds?.[0];
      sent.push(
         String(url).includes('telegram') ? `telegram: ${body.text}` : `discord: ${embed ? `${embed.title}\n${embed.description}` : body.content}`
      );
      return Promise.resolve(new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 }));
   }) as typeof fetch;
   try {
      await work();
   } finally {
      globalThis.fetch = realFetch;
      for (const [key, value] of before) value == null ? Deno.env.delete(key) : Deno.env.set(key, value);
   }
   return sent;
};

const lent = (id: string, who: string, due: string) => ({
   id,
   tracking_id: `T-${id}`,
   borrower_user_id: who,
   lender_user_id: 'team',
   loan_amount: 15,
   total_repayment_amount: 16.5,
   repaid_amount: 0,
   loan_status: 'Lent',
   repayment_status: 'Unpaid',
   is_test: false,
   due_date: `${due}T00:00:00.000Z`,
   due_timezone: 'Asia/Manila',
   funded_at: '2026-10-01T00:00:00.000Z'
});
const NAMES = new Map<string, string | null>([
   ['u1', 'amihan'],
   ['u2', 'tala'],
   ['u3', 'hiraya']
]);
const scene = (loans: ReturnType<typeof lent>[], marked: string[]) =>
   fakeSvc({
      loans,
      users: [...NAMES].map(([id, username]) => ({ id, username, telegram_username: null, messenger_psid: null })),
      telegram_bot_settings: [{ key: 'team_group_chat_id', value: '-100' }],
      loan_notifications: [],
      loan_not_counted: marked.map((loan_id) => ({ loan_id, kind: 'separate' }))
   });
const recorded = (svc: FakeSvc) => svc.rows.loan_notifications.map((row) => row.loan_id);
/** The same database, but the marks can't be read. */
const withoutMarks = (svc: FakeSvc) => ({
   ...svc,
   from: (table: string) =>
      table === 'loan_not_counted' ? { select: () => Promise.resolve({ data: null, error: { message: 'no answer' } }) } : svc.from(table)
});

for (const { kind, due, title } of [
   { kind: 'team_overdue', due: '2026-10-20', title: '⚠️ Overdue' },
   { kind: 'team_due_today', due: '2026-10-28', title: '📅 Due today' }
] as const) {
   const loans = [lent('l1', 'u1', due), lent('l2', 'u2', due)];
   const post = (svc: unknown) => posts(() => postDueTeamFeed(svc, kind, loans as FeedLoan[], NAMES, new Map(), now));

   Deno.test(`${title}: a marked loan is not announced, and is once the team counts it again`, async () => {
      const svc = scene(loans, ['l2']);
      const first = await post(svc);
      assertEquals(first.length, 2); // the team's Telegram group and Discord
      for (const text of first) {
         assertStringIncludes(text, `${title} (1 loan)`);
         assertStringIncludes(text, 'amihan owes $16.50');
         assertEquals(text.includes('tala'), false);
      }
      assertEquals(recorded(svc), ['l1']);
      assertEquals(await post(svc), []); // an hour later: nothing new

      svc.rows.loan_not_counted = [];
      const later = await post(svc);
      assertStringIncludes(later[0], `${title} (1 loan)`);
      assertStringIncludes(later[0], 'tala owes $16.50');
      assertEquals(recorded(svc), ['l1', 'l2']);
   });

   Deno.test(`${title}: nothing goes out when every loan is marked, and nobody is left out when the marks can't be read`, async () => {
      const svc = scene(loans, ['l1', 'l2']);
      assertEquals(await post(svc), []);
      assertEquals(recorded(svc), []);
      assertStringIncludes((await post(withoutMarks(svc)))[0], `${title} (2 loans)`);
   });
}

Deno.test('Coming due in the next 3 days: a marked loan is left out', async () => {
   const loans = [lent('l1', 'u1', '2026-10-29'), lent('l2', 'u2', '2026-10-29'), lent('l3', 'u3', '2026-10-30')];
   const digest = (svc: unknown) => posts(() => postUpcomingDueDigest(svc, now));

   const [all] = await digest(scene(loans, []));
   assertStringIncludes(all, 'Coming due in the next 3 days (3 loans)');

   const left = await digest(scene(loans, ['l2']));
   assertEquals(left.length, 1);
   assertStringIncludes(left[0], 'Coming due in the next 3 days (2 loans)');
   assertStringIncludes(left[0], 'amihan');
   assertStringIncludes(left[0], 'hiraya');
   assertEquals(left[0].includes('tala'), false);

   assertEquals(await digest(scene(loans, ['l1', 'l2', 'l3'])), []);
   assertStringIncludes((await digest(withoutMarks(scene(loans, ['l2']))))[0], '(3 loans)');
});
