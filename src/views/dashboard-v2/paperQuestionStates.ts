// Dev preview and tests: every kind of question we ask about a paper, in the server's own words (supabase/functions/_shared:
// incomeDocs.ts p1 p2, whosePaper.ts n1, payslipSum.ts n2, notAddingUp.ts d_…). Names and amounts are made up.
import type { PaperQuestion } from '@/lib/papersStep';

type Said = { id: string; en: string; fil: string; kind?: 'photo' | 'file'; optional?: true };
const SAID: Record<string, Said> = {
   edited: {
      id: 'p1',
      en: 'Did you edit or enhance this photo in any app, like Remini, before sending it to us?',
      fil: 'Na-edit o na-enhance mo ba ang photo na ito sa kahit anong app, gaya ng Remini, bago mo i-send sa amin?',
      optional: true
   },
   source: {
      id: 'p2',
      en: 'Where did you get this payslip? Please send a screenshot of that place, with the date showing: the email, the chat, or your company’s payslip page. One screenshot is enough for all your payslips.',
      fil: 'Saan mo nakuha ang payslip na ito? Paki-send ng screenshot kung saan mo ito nakuha, kita dapat ang date: sa email, sa chat, o sa payslip page ng company mo. Isang screenshot lang, sapat na para sa lahat ng payslip mo.',
      kind: 'photo',
      optional: true
   },
   name: {
      id: 'n1',
      en: 'This paper has the name JUAN DELA CRUZ, not the name on your ID. Whose name is it, and why did you send this paper?',
      fil: 'JUAN DELA CRUZ ang pangalan sa papel na ito, hindi ang pangalan sa ID mo. Kaninong pangalan ito, at bakit mo ito sinend?'
   },
   numbers: {
      id: 'n2',
      en: 'On your payslip for Dec 1–15, your pay minus the deductions is ₱8,100, but the take-home pay says ₱9,300. Why are they different?',
      fil: 'Sa payslip mo para sa Dec 1–15, ang sahod mo bawas ang mga kaltas ay ₱8,100, pero ₱9,300 ang nakasulat na take-home pay. Bakit magkaiba?'
   },
   pay: {
      id: 'd_pay_amount',
      en: 'How much of your pay arrives each payday, after everything is taken off? If it changes, tell us the lowest and the highest.',
      fil: 'Magkano ang dumarating na sahod mo kada payday, pagkatapos ng lahat ng kaltas? Kung nagbabago, sabihin ang pinakamababa at pinakamataas.'
   },
   left: {
      id: 'd_debts_paid',
      en: 'Your history shows a payment to Sample Lending on 12 Dec. How much is left to pay, or is it paid off?',
      fil: 'May bayad ka sa Sample Lending noong 12 Dec. Magkano pa ang natitira, o bayad na ba lahat?'
   },
   helper: {
      id: 'd_help_partner',
      en: 'You told us a partner or family member will help you pay. About how much do they earn, and how often are they paid: daily, weekly or monthly?',
      fil: 'Sinabi mo na tutulong sa pagbabayad ang partner o kapamilya mo. Mga magkano ang kinikita nila, at gaano kadalas sila sumasahod: araw-araw, lingguhan o buwanan?'
   },
   agree: {
      id: 'd_help_agree',
      en: 'Do they know about this loan, and are they OK with helping?',
      fil: 'Alam ba nila ang loan na ito, at OK lang ba sa kanilang tumulong?'
   },
   account: {
      id: 'd_pay_stopped',
      en: 'Your pay came in on 15 Oct. Which account did your November pay go to?',
      fil: 'Pumasok ang sahod mo noong 15 Oct. Saang account pumasok ang sahod mo para sa November?'
   },
   deduction: {
      id: 'd_payslip_unexplained',
      en: 'Your payslip shows ₱1,200 taken for “Coop”. What is it for? If it is a loan, how much is left?',
      fil: 'May kaltas na ₱1,200 sa payslip mo para sa “Coop”. Para saan ito? Kung utang, magkano pa ang natitira?'
   },
   other: {
      id: 'd_help_any',
      en: 'Does any other money come in besides your pay, like a side job or help from a partner or family? Tell us where it comes from and about how much a month. If there is none, type “only me”.',
      fil: 'May iba ka pa bang pinagkukunan ng pera bukod sa sahod mo, tulad ng sideline o tulong ng partner o pamilya? Sabihin kung saan galing at mga magkano kada buwan. Kung wala, i-type ang “ako lang”.'
   },
   long: {
      id: 'd_payslip_unexplained',
      en: 'Your payslip shows money taken for 4 things: ₱1,200 for “Multi-Purpose Cooperative Loan”, ₱850 for “Salary Advance Balance”, ₱640 for “Uniform and Equipment” and 1 more. What are they for? If they are loans, how much is left on each?',
      fil: 'May kaltas sa payslip mo: ₱1,200 para sa “Multi-Purpose Cooperative Loan”, ₱850 para sa “Salary Advance Balance”, ₱640 para sa “Uniform and Equipment” at 1 pa. Para saan ang mga ito? Kung utang, magkano pa ang natitira sa bawat isa?'
   },
   file: {
      id: 'q2',
      en: 'Can you add 2 more months of your bank history?',
      fil: 'Puwede ka bang mag-add ng 2 pang buwan ng bank history mo?',
      kind: 'file'
   }
};
export const QUESTION_NAMES = Object.keys(SAID);
/** "name+edited": those, in that order. Unknown names are left out. */
export const sampleQuestions = (names: string, lang: 'en' | 'fil'): PaperQuestion[] =>
   names.split(/[+ ]/).flatMap((name) => {
      const q = SAID[name];
      return q ? [{ id: q.id, q: q[lang], kind: q.kind ?? ('text' as const), ...(q.optional ? { optional: true as const } : {}) }] : [];
   });
