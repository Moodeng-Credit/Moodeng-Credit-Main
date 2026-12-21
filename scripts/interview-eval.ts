// Income interview evaluation (spec 3.9–3.11): runs the simulated applicants through the engine and prints
// the numbers. The AI is a table, so the run is deterministic and needs no keys.
//   pnpm exec vite-node scripts/interview-eval.ts            the report
//   pnpm exec vite-node scripts/interview-eval.ts -- -v      + every applicant's questions and answers
//   INTERVIEW_AI=fail pnpm exec vite-node scripts/interview-eval.ts   every AI call fails
// Live-AI mode is separate and OFF by default: supabase/functions/_shared/intakeInterviewLive.ts (needs
// INTERVIEW_LIVE_AI=1 and a throwaway DEEPSEEK_API_KEY; never run in tests, never with production keys).
import { personas, printReport, report, run } from '@/test/interviewSim';

const verbose = process.argv.includes('-v');
const mode = process.env.INTERVIEW_AI === 'fail' ? 'fail' : process.env.INTERVIEW_AI === 'none' ? 'none' : 'table';
const runs = personas().map((p) => run(p, mode));
if (verbose) {
   for (const r of runs) {
      console.log(`\n── ${r.persona.name} (${r.persona.group}, truth ₱${r.persona.truth.kept})`);
      r.steps.forEach((s, i) =>
         console.log(
            `  ${s.seq}. [${s.kind}${s.fact ? `:${s.fact}` : ''}${s.video ? `:${s.video}` : ''}${s.contra ? `:${s.contra}` : ''} L${s.level}] ${r.shown[i]?.text}\n      → ${s.raw}  ⇒ ${s.how} ${JSON.stringify(s.parsed)}`
         )
      );
      console.log(`  ⇒ tier ${r.decision.tier} (${r.decision.basis}), ${r.decision.route}, used ₱${r.decision.usedPhp}`);
      for (const l of [...r.decision.summary, ...r.decision.extra]) console.log(`     ${l}`);
   }
}
console.log(`\nAI mode: ${mode}\n${printReport(report(runs))}`);

// The independent applicants (written by a separate agent that never saw the parser), reported separately.
{
   const { independentReport, parserScore, printIndependent, printParserScore, runIndependent } =
      await import('@/test/interviewIndependent');
   console.log(`\n${printParserScore(parserScore())}`);
   const ind = runIndependent();
   console.log(`\n${printIndependent('INDEPENDENT, cold (no proof)', independentReport(ind.cold))}`);
   console.log(`\n${printIndependent('INDEPENDENT, with a clean proof', independentReport(ind.proof))}`);
}
