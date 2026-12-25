import { assertEquals, assertNotEquals } from 'jsr:@std/assert@1';
import { buildLoanNotificationEmail } from './loanNotifications.ts';
import { payOnlyLine } from './payOnlyInApp.ts';

// With the reminder_answers switch off, the four reminder emails must be byte-for-byte what the base branch
// (signup-reach-card) sends. These sha-256 hashes were made ONCE from that branch's loanNotifications.ts with the same
// made-up inputs (a scratch script, 2026-12-20); never regenerate them from this branch.
// Since 2026-12-25 every reminder also carries "Pay only in your own account…": checked first, then taken out, so the
// rest is still compared with the saved hashes.
const BASE: Record<string, { subject: string; text: string; html: string }> = {
   "urgent_reminder": {
      "subject": "fbbb948bcdca7f9d36bbfb4b38df30a9a6bf68a028b345c556cb4ee0440868fa",
      "text": "2d81b413fda66544112064c8367e2762a9b4dcb9820cb54b81dda204f5e99728",
      "html": "6eae9d45e77de39fc3a93a57008d922b8e6e9f430d5a7d4898ac7bf920d15d87"
   },
   "final_reminder": {
      "subject": "308a678d8fbf29eb86fa1f27da003692fe1843f308c4c5b16fb1a083b30fb226",
      "text": "f6accbbf38be0985e2a1ec9ca1b0b00b25ec61c36db5061be9d4b3d5789520b0",
      "html": "f898bda1cbf8266a69476ae2261c0a7acfb65887da43006c920259a71ad83d1f"
   },
   "due_today": {
      "subject": "43ddae2071b55bc927c49df485b9543750e299f028b1db5aaed5bd1b25247045",
      "text": "5f4dcd62369eab1c9430ee6c47256fa5cb06356325fab8fdfa450e2fd51dcd2d",
      "html": "f6f43093aceb79d4a741985967203e4da03bb41b3e7d14eaf7e4d886b9ea5115"
   },
   "overdue": {
      "subject": "77a7e8fa22c113d0b6cb1f5c42b3eeab08df8711420f645cc3e33c6afb4155e3",
      "text": "e59ee53e854644fac448e33a13d559ee8660042b3be15d80bc8c3190b4a4f1b6",
      "html": "7a9d00d913c87f5c5885832418c910d32a1f37ce15980d3357fc2e3e1c5ed3bd"
   }
};

const recipient = { username: 'ana_test', email: 'ana@example.test' };
const loan = {
   tracking_id: 'MD-TEST-1',
   loan_amount: 50,
   total_repayment_amount: 60,
   repaid_amount: 0,
   due_date: '2026-12-22T00:00:00Z',
   funded_at: '2026-12-08T00:00:00Z',
   borrower_user_id: '99999999-2222-3333-4444-555555555555',
   lender_user_id: null
};
const aggregate = { count: 1, totalAmount: 60, dueLabel: 'Tue 22 Dec', nextDueDate: '2026-12-22T00:00:00Z' };
const sha = async (s: string) =>
   Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
// deno-lint-ignore no-explicit-any
const rawEmail = (type: string, opts?: { cantPayLine?: boolean }) => buildLoanNotificationEmail(type as any, loan as any, recipient as any, aggregate as any, opts);
const email = (type: string, opts?: { cantPayLine?: boolean }) => {
   const e = rawEmail(type, opts);
   const lines = (body: string) => body.split('\n').filter((l) => l.includes(payOnlyLine()));
   assertEquals([lines(e.text).length, lines(e.html).length], [1, 1]);
   const without = (body: string) => body.split('\n').filter((l) => !l.includes(payOnlyLine())).join('\n');
   return { ...e, text: without(e.text), html: without(e.html) };
};

for (const type of Object.keys(BASE)) {
   Deno.test(`switch off: the ${type} email is byte-identical to the base branch`, async () => {
      for (const opts of [undefined, {}, { cantPayLine: false }]) {
         const e = email(type, opts);
         assertEquals({ subject: await sha(e.subject), text: await sha(e.text), html: await sha(e.html) }, BASE[type]);
      }
   });
   Deno.test(`switch on: the ${type} email changes only by the closing line`, async () => {
      const on = email(type, { cantPayLine: true });
      const off = email(type);
      assertEquals(await sha(on.subject), BASE[type].subject);
      assertNotEquals(await sha(on.html), BASE[type].html);
      assertEquals(on.text.replace('Can’t pay on time? Tell us: moodeng.app/repay\n', ''), off.text);
      assertEquals(on.html.split('\n').filter((l) => !l.includes('Can’t pay on time?')).join('\n'), off.html);
   });
}
