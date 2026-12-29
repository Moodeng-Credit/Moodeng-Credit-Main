import { useState } from 'react';

import type { AdminCallApprovalRow } from '@/app/admin/adminSupabase';
import { BentoChips, BentoPageHead } from '@/app/admin/bento/BentoPage';
import '@/app/admin/bento/calls.css';
import type { AfterCallPerson } from '@/app/admin/calls/afterCall';
import AfterCallSection from '@/app/admin/calls/AfterCallSection';
import type { CallAction, CallNotice } from '@/app/admin/useCallDecisions';

// Dev only (/stuck-preview?state=after): the list with made-up people and no server. The two buttons move Ana.

const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60000).toISOString();
const PEOPLE: AfterCallPerson[] = [
   { id: 'a-ana', group: 'decide', name: 'Ana Reyes', callAt: ago(50), host: 'emma', cameAt: ago(30), cameBy: 'Emma', score: 4, loan: { id: 'l-ana', amount: 15, hold: 'awaiting_yes', sentAt: ago(20) } },
   { id: 'a-eve', group: 'decide', name: 'Eve Santos', callAt: ago(1510), host: 'emma', cameAt: ago(1490), cameBy: 'Emma' },
   { id: 'a-ben', group: 'missing', name: 'Ben Cruz', callAt: ago(200), host: 'emma', cameAt: ago(180), yesAt: ago(175), yesBy: 'Emma', whose: 'us', loan: { id: 'l-ben', amount: 15, hold: 'awaiting_proof', sentAt: ago(120) }, line: 'Request for $15 held: they sent back what we asked today, nobody has looked (3 hours).' },
   { id: 'a-cely', group: 'missing', name: 'Cely Lim', callAt: ago(1500), host: 'emma', cameAt: ago(1480), yesAt: ago(300), yesBy: 'George', whose: 'them', line: 'Loan form for $15 not sent, still missing: electric bill (1 hour).' },
   { id: 'a-dan', group: 'money', name: 'Dan Sy', callAt: ago(4400), host: 'george', cameAt: ago(4380), yesAt: ago(4370), loan: { id: 'l-dan', amount: 20, sentAt: ago(90) } }
];

export default function AfterCallPreview({ empty = false }: { empty?: boolean }) {
   const [people, setPeople] = useState(empty ? [] : PEOPLE);
   const [notice, setNotice] = useState<CallNotice | null>(null);
   const decide = (row: AdminCallApprovalRow, yes: boolean) => {
      setPeople((all) =>
         yes
            ? all.map((p) => (p.id === row.userId ? { ...p, group: 'money', yesAt: new Date().toISOString(), yesBy: 'Emma' } : p))
            : all.filter((p) => p.id !== row.userId)
      );
      setNotice({ userId: row.userId, ok: true, text: yes ? `Approved for a loan: ${row.name}` : `Rejected: ${row.name}` });
   };
   const actionsFor = (row: AdminCallApprovalRow): CallAction[] => [
      { key: 'approve', label: 'Approve for loan', tone: 'main', ...(row.userId === 'a-eve' ? { locked: true as const } : {}), run: async () => decide(row, true) },
      { key: 'reject', label: 'Reject', tone: 'bad', run: async () => decide(row, false) }
   ];
   return (
      <main className="min-h-screen px-4 py-6">
         <section className="bento calls mx-auto max-w-5xl">
            <BentoPageHead help={<p>Made-up people.</p>} tab="calls" title="Calls" />
            <BentoChips
               chips={[
                  { id: 'calls', label: 'Calls', count: 1 },
                  { id: 'after', label: 'After the call', count: people.length },
                  { id: 'waiting', label: 'Waiting to book' },
                  { id: 'hours', label: 'Calendar and hours' }
               ]}
               label="Part of Calls"
               onPick={() => undefined}
               picked="after"
            />
            <AfterCallSection
               actionsFor={actionsFor}
               busyId={null}
               error={null}
               heldWords={(row) => (row.userId === 'a-eve' ? 'Account they spend from not seen: only 9 days of GCash seen. No yes for a loan until it is here. Only George can make an exception.' : null)}
               notice={notice}
               now={Date.now()}
               onOpenSheet={() => undefined}
               people={people}
               rows={null}
            />
         </section>
      </main>
   );
}
