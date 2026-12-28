import type { AdminIncomeDocument } from '@/app/admin/adminSupabase';
import { paperWaitsForClaude, WAITS_FOR_CLAUDE_LINE } from '@/app/admin/incomeDocModel';
import type { FilesInput } from '@/app/admin/user/files/filesModel';
import IncomeDocDecide from '@/app/admin/user/IncomeDocDecide';
import {
   aiSplitOf,
   helpOf,
   landedPays,
   metricsById,
   misreadLine,
   readRightIn,
   withoutMisread,
   worryFlags
} from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import { aiAskOf, contactOf } from '@/app/admin/user/proofSends';
import { docMeaningOf } from '@/lib/evidence/docMeaning';

// What the AI said about one paper, its flags, whether they heard back, and the team's Approve / Decline. Opened from
// the files list. The rules for when a wrong read is left out live in proofOfIncomeModel.ts.

const CONTACT = { good: 'text-emerald-300', warn: 'text-amber-300', bad: 'text-red-300', default: 'text-[#a89bb8]' } as const;

export function FileDetails({
   doc,
   input,
   userId,
   onChanged
}: {
   doc: AdminIncomeDocument;
   input: FilesInput;
   userId: string;
   onChanged?: () => void;
}) {
   const metrics = metricsById(input.docs, input.dossierDocs).get(doc.id) ?? null;
   const help = helpOf(doc, metrics);
   // Read wrong here and right in another send: what was said about the wrong number is not shown.
   const right = readRightIn(doc, input.docs);
   const waits = paperWaitsForClaude(doc);
   // While Claude's answer is being put in, it says "Still being read" as any other paper.
   const inLine = waits && doc.status === 'failed';
   const ai = right || inLine ? null : aiSplitOf(doc);
   const landed = landedPays(input.docs);
   const flags = right ? withoutMisread(doc, worryFlags(doc, landed)) : worryFlags(doc, landed);
   const ask = right ? null : aiAskOf(doc);
   const contact = contactOf(doc);
   const meaning = doc.doc_type && doc.doc_type !== 'other' ? docMeaningOf(doc.doc_type) : null;
   const rejected = doc.user?.loan_access_status === 'rejected';
   return (
      <div className="max-w-prose space-y-2 text-[13px] leading-relaxed text-white" data-user={userId} id={`file-details-${doc.id}`}>
         {right ? <p className="text-[#a89bb8]">{misreadLine(doc, right)}</p> : null}
         {inLine ? <p>{WAITS_FOR_CLAUDE_LINE}</p> : null}
         {ai ? (
            <p>
               {ai.first} {ai.rest}
            </p>
         ) : null}
         {flags.map((f) => (
            <p className={f.severity === 'red' ? 'font-semibold text-red-300' : 'text-amber-300'} key={f.code}>
               {f.detail}
            </p>
         ))}
         {ask && !doc.questions?.length ? <p>The AI wanted to ask: {ask}</p> : null}
         {help.score != null ? (
            <p className="text-[#a89bb8]">
               {help.level === 'old'
                  ? `Old AI score ${help.score}, made before 12 Dec 2026 on another scale`
                  : `As proof of income: ${help.word.toLowerCase()}, ${help.score} of 100`}
            </p>
         ) : null}
         {meaning?.not_shown.length ? (
            <p className="text-[#a89bb8]">
               A {meaning.label} does not show: {meaning.not_shown.join(', ').toLowerCase()}
            </p>
         ) : null}
         {inLine ? null : <p className={CONTACT[contact.tone]}>{contact.text}</p>}
         {doc.decision ? (
            <p className="text-[#a89bb8]">
               Team {doc.decision} it{doc.decision_reason ? `: ${doc.decision_reason}` : ''}
            </p>
         ) : onChanged && !rejected && !waits ? (
            <IncomeDocDecide docId={doc.id} onChanged={onChanged} />
         ) : null}
      </div>
   );
}
