// Income interview: OPTIONAL live-AI check of the classifier. OFF by default and never part of any test
// run: it only does anything when INTERVIEW_LIVE_AI=1 AND a DEEPSEEK_API_KEY are both set in the
// environment of whoever runs it by hand (use a throwaway key, never production's):
//   INTERVIEW_LIVE_AI=1 DEEPSEEK_API_KEY=... deno run --no-lock --allow-env --allow-net supabase/functions/_shared/intakeInterviewLive.ts
// It sends a handful of made-up messy answers through classifyAnswer and prints what came back.
import { classifyAnswer } from './intakeInterviewAi.ts';

const CASES: Array<{ fact: string; question: string; answer: string }> = [
   { fact: 'kept', question: 'In a normal month, how much money reaches you, after deductions and costs?', answer: 'minimum lang po sa NCR, buo ko naiuuwi' },
   { fact: 'kept', question: 'In a normal month, how much money reaches you, after deductions and costs?', answer: 'sakto lang po pang gastos' },
   { fact: 'source', question: 'Where does your money come from?', answer: 'tuwing a-trenta po dumadating' },
   { fact: 'payday', question: 'When does your money usually come in?', answer: 'pag may byahe lang po' },
   { fact: 'household', question: 'Who else lives on this money?', answer: 'kami ng lola ko tsaka yung dalawang pamangkin' },
   { fact: 'debts', question: 'Are you paying any debt every month?', answer: 'yung hulog sa motor tapos sa tindahan' },
   {
      fact: 'proof_own',
      question: 'Is the proof you sent yours, from the last 2 months?',
      answer: 'kay misis po naka pangalan yung account'
   }
];

if (Deno.env.get('INTERVIEW_LIVE_AI') !== '1' || !Deno.env.get('DEEPSEEK_API_KEY')) {
   console.log('Live-AI mode is off. Set INTERVIEW_LIVE_AI=1 and DEEPSEEK_API_KEY (a throwaway key) to run it.');
} else {
   for (const c of CASES) {
      const out = await classifyAnswer(c, { apiKey: Deno.env.get('DEEPSEEK_API_KEY') });
      console.log(`${c.fact} · "${c.answer}"\n   → ${JSON.stringify(out)}`);
   }
}
