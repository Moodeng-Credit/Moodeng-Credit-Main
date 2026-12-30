import { assertEquals } from 'jsr:@std/assert@1';

import { papersNamed } from './askWords.ts';

// Made-up messages, as a person of the team types them.
const H = 'papers_history';
const P = 'papers_payslips';
const E = 'papers_electric';
const M = 'papers_bill_medical';

const ASKS: Array<[string, string[]]> = [
   ['Please send your payslip', [P]],
   ['Hi po! Pasend po ng payslip niyo 😊', [P]],
   ['Paki-send po ang GCash history mo', [H]],
   ['Pa-send po ng bank statement', [H]],
   ['pakisend po sahod slip', [P]],
   ['Can you upload your COE?', [P]],
   ['We need your certificate of employment', [P]],
   ['Kailangan pa po namin ang payslip mo', [P]],
   ['Kulang pa po yung history', [H]],
   ['Your bank statement is missing some days', [H]],
   ['Yung payslip po paki send ulit, malabo', [P]],
   ['Please resend the payslip, the photo is cut off', [P]],
   ['Please send a screenshot of your GCash from Dec 1 to today', [H]],
   ['Send me your Maya transactions for the last 30 days', [H]],
   ['Could you send your electric bill po?', [E]],
   ['pasend din po ng bill ng kuryente', [E]],
   ['Need po namin Meralco bill', [E]],
   ['Please send the hospital bill or the prescription', [M]],
   ['Paki-send po yung reseta', [M]],
   ['Ipadala mo po ang medical bill', [M]],
   ['Please send your payslip and your GCash history', [H, P]],
   ['Please send:\n- payslip\n- GCash history\n- electric bill', [H, P, E]],
   ['We still need:\n1. Payslip\n2. Bank statement', [H, P]],
   ['We got your payslip, please send your GCash history too', [H]],
   ['Nakuha na namin yung payslip mo, kulang na lang yung history', [H]],
   ['We received your history but it is cut off, please send it again', [H]],
   ['Thank you! Please send your payslip.', [P]],
   ['Paki-send po ang payslip, salamat po', [P]],
   ['No need for the payslip, just send your bank statement', [H]],
   ["If you don't have a payslip, send your GCash history", [H, P]],
   ['Pay slip po for Nov 16–30, need pa po namin', [P]],
   ['Hello po. Kumusta?\nPa send po ng bank history', [H]]
];

const NOT: string[] = [
   'thanks for sending your payslip',
   'Thank you for sending your payslip!',
   'we got your history',
   'received your statement',
   'nakuha na namin',
   'Nakuha na namin ang payslip mo, salamat po',
   'Natanggap na po namin ang GCash history niyo',
   'We already have your payslip',
   'Your payslip looks good 👍',
   'No need to send your payslip anymore',
   'You do not need a payslip for this loan',
   "Don't send your payslip here",
   'Hindi na po kailangan ang payslip',
   'Huwag na po mag-send ng payslip',
   'Nothing else is needed, your history is complete',
   'Your payslip is no longer needed',
   'The hospital bill is not needed',
   'Wala na pong kulang sa history mo',
   'Did you send your payslip to your boss?',
   'I will send you the statement of your loan',
   "We'll send your loan history by email",
   'We need time to check your history',
   'We need to check your bank statement first',
   'Your loan history is good, please send the repayment today',
   'Please send your ID',
   'Please send $20 to this address',
   'Paki-send po ng selfie with your ID',
   'We are checking your payslip now',
   'The team is reading your bank statement. We will message you.',
   'How are you? Need any help?',
   'Please send a screenshot of the error',
   'Kailan po ang sahod niyo?',
   'Your electric bill is in the name of your mother, right?',
   ''
];

Deno.test('asks: the papers named', () => {
   for (const [text, papers] of ASKS) assertEquals(papersNamed(text), papers, text);
});
Deno.test('thanks, confirmations and other talk: nothing', () => {
   for (const text of NOT) assertEquals(papersNamed(text), [], text);
});
Deno.test('a very long message does not hang', () => {
   const start = Date.now();
   papersNamed('no need gcash hindi na po '.repeat(20_000));
   assertEquals(Date.now() - start < 500, true);
});
