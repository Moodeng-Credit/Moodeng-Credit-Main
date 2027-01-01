// deno test --no-check -A supabase/functions/_shared/paperAskWords.test.ts
// Does a question ask for a paper? The wordings are the kinds seen on live, with made-up names and amounts.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { askOnRequest, requestAskLines } from './askMore.ts';
import { asksForPaper, PAPER_WANTED, splitAsks, wantedLine, withWanted } from './paperAskWords.ts';

const t = (en: string, local: string | null = null) => asksForPaper({ en, local, kind: 'text' });

Deno.test('asks for a paper: the wordings seen on live, also when the AI called them "text"', () => {
   for (const en of [
      'Can you send a payslip showing your name, and proof of your salary entering your account?',
      'Can you send a bank or e-wallet statement showing where your salary goes?',
      'Can you share a screenshot showing your salary transfer to your account?',
      'Can you send a company ID or payslip from Sample Trading?',
      'Can you please share your account statement showing your November salary deposit?',
      'Could you share a screenshot of your GoTyme profile showing your full name?',
      'Does your salary go to GCash or a bank? If yes, please send the history that shows this payday.',
      'Thanks, I can see money coming in. I also need one paper that shows your pay: please send a payslip or a certificate of employment.',
      'Please send a screenshot of the chat or email where you got this payslip, with the date showing.',
      'Do you have a payslip for November?',
      'Do you have another bank statement?',
      'May we see your employment contract?'
   ]) assertEquals(t(en), 'yes', en);
});

Deno.test('asks for a paper in Filipino and Bahasa, also when only that version says so', () => {
   for (const local of [
      'Pwede mo bang i-send ang payslip mo para sa November?',
      'Paki-send ng screenshot ng GCash history mo.',
      'Puwede mo bang ipakita ang bank statement mo?',
      'May payslip ka ba para sa December?',
      'Bisakah kamu kirim slip gaji bulan November?',
      'Tolong kirimkan riwayat rekening bankmu.',
      'Apakah kamu punya slip gaji untuk bulan ini?'
   ]) {
      assertEquals(t('Tell us more about your pay.', local), 'yes', local);
   }
});

Deno.test('a question to answer in words stays one, also when it names a paper or money that was sent', () => {
   for (const [en, local] of [
      ['Did you edit or enhance this photo in any app before sending it to us?', 'Na-edit o na-enhance mo ba ang photo na ito sa kahit anong app bago mo i-send sa amin?'],
      ['What is the ₱1,200 deduction on your payslip for?', 'Para saan ang ₱1,200 na bawas sa payslip mo?'],
      ['Who did you send ₱5,000 to on Nov 14?', 'Kanino mo pinadala ang ₱5,000 noong Nov 14?'],
      ['Who is the person you send money to in your GCash history?', 'Sino ang pinapadalhan mo ng pera sa GCash history mo?'],
      ['I can see ₱3,000 from Ana in your history. Who is she to you?', null],
      ['Do you have a loan on your payslip?', 'May loan ka ba sa payslip mo?'],
      ['Do you have other bills to pay each month?', null],
      ['Can you share why your pay was lower in November?', null],
      ['Can you tell us how often you are paid?', 'Pwede mo bang sabihin kung gaano kadalas ang sahod mo?'],
      ['Can you give the name of the lender on your payslip?', null],
      ['Is this payslip yours?', 'Sa iyo ba ang payslip na ito?'],
      ['Kamu kirim Rp 2,000,000 ke siapa?', null],
      ['Ada potongan di slip gaji kamu, itu untuk apa?', null]
   ] as const) assertEquals(t(en, local), 'no', en);
});

Deno.test('not sure: it goes to the team, not to the person', () => {
   for (const en of ['Can you send the rest?', 'Can you show us the other one?', 'Is this screenshot from your phone?']) {
      assertEquals(t(en), 'unsure', en);
      assertEquals(splitAsks([{ en, kind: 'text' as const }]).ask.length, 0, en);
   }
   // Of kind file or photo: a paper, whatever the words.
   assertEquals(asksForPaper({ en: 'Can you add more?', kind: 'file' }), 'yes');
   assertEquals(asksForPaper({ en: 'Which one is it?', kind: 'photo' }), 'yes');
});

Deno.test('the team gets the words unchanged, on the send and in the post, and the marks of the other checks stay', () => {
   const q = { en: 'Can you send a payslip showing your name?', kind: 'file' as const };
   assert(wantedLine([q])!.includes(q.en));
   assertEquals(wantedLine([]), null);
   const was = [{ key: 'income', label: 'Income', status: 'pass' as const, notes: [] }];
   const once = withWanted(was, [q]);
   assertEquals(once, [...was, { key: PAPER_WANTED, label: 'A paper the AI would like', status: 'skip', notes: [q.en] }]);
   // The same words again are not written twice, new ones come behind them.
   assertEquals(withWanted(once, [q, { en: 'Can you send your COE?' }])[1].notes, [q.en, 'Can you send your COE?']);
   assertEquals(withWanted(null, []), []);
});

// deno-lint-ignore no-explicit-any
type Any = any;
Deno.test('at a loan request: the AI’s ask for a paper goes to the team, its real question to the person', async () => {
   const saved: Any[] = [];
   const doc = { id: 'd', created_at: new Date().toISOString(), status: 'done', verdict: 'looks_good', decision: null, decided_by: null, questions: [], answers: [], checks: [] };
   const svc = {
      from: (table: string) => {
         let patch: Any = null;
         const b: Any = new Proxy({}, {
            get: (_x, p: string) =>
               p === 'then'
                  ? (ok: Any) => ok({ data: patch ? { id: 'd' } : table === 'income_documents' ? [doc] : table === 'paper_sends' ? [] : null, error: null })
                  : (v: Any) => (p === 'update' && (patch = v) && saved.push(v), b)
         });
         return b;
      }
   };
   const paper = { id: '', team: 'x', en: 'Can you send a company ID or payslip from Sample Trading?', local: null, kind: 'file' as const };
   const real = { id: '', team: 'y', en: 'What is the ₱1,200 deduction for?', local: null, kind: 'text' as const };
   const r = await askOnRequest(svc, { userId: 'u', doubts: null, ai: [paper, real] });
   assertEquals([r.why, r.asked.map((q) => q.en), r.wanted?.map((q) => q.en)], ['asked', [real.en], [paper.en]]);
   assertEquals([saved.length, saved[0].questions.length, saved[0].checks[0].notes], [1, 1, [paper.en]]);
   assert(requestAskLines(r).join('\n').includes(paper.en));
   const only = await askOnRequest(svc, { userId: 'u', doubts: null, ai: [paper] });
   assertEquals([only.why, only.asked.length, saved.length, requestAskLines(only).length], ['nothing', 0, 1, 1]);
});
