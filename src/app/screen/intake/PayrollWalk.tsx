// DEV-only harness for the browser walk of the sign-up payroll path (e2e/payrollPath.spec.ts): the REAL IntakeFlow on a
// stamped row (rules.payroll) for someone who said they have a job, from "Is this your job?" to the end. Every server
// reply is mocked by the test (Playwright page.route); nothing here talks to a real project. Never registered in
// production (src/App.tsx, import.meta.env.DEV). Made-up names and amounts only.
import { useState } from 'react';

import IntakeFlow from '@/app/screen/intake/IntakeFlow';
import type { IntakeFinish } from '@/lib/intake/api';
import type { IntakeAnswers, IntakeReads, JobSaid } from '@/lib/intake/cards';

const BOOT: { answers: IntakeAnswers; reads: IntakeReads } = { answers: { work: 'job' }, reads: { rules: { payroll: true } } };
const JOB_SAID: JobSaid = {
   typedJob: 'Call center agent',
   category: 'bpo',
   followups: [{ q: 'Which company or account do you work for?', a: 'Northwind Contact Co.' }]
};

export default function PayrollWalk() {
   const [end, setEnd] = useState<IntakeFinish | null>(null);
   if (end) return <p data-testid="walk-end">{`Walk ended: ${JSON.stringify(end)}`}</p>;
   return (
      <div style={{ maxWidth: 430, margin: '0 auto' }}>
         <IntakeFlow token="walk-token" boot={BOOT} locale="en" onFinish={(f) => setEnd(f)} onExitBack={() => undefined} jobSaid={JOB_SAID} />
      </div>
   );
}
