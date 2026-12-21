import { QRCodeSVG } from 'qrcode.react';

import '@/components/creditRecord/recordDocument.css';
import RecordSeal from '@/components/creditRecord/RecordSeal';

import {
   formatLongDay,
   formatSince,
   formatStampDay,
   lateLine,
   overdueLine,
   RECORD_COPY,
   recordLink,
   recordLinkText,
   recordSentence,
   sealTilt,
   type SharedRecord,
   stampsLabel
} from '@/lib/creditRecord';

// The credit record as a sheet of paper: what a landlord, employer, client or lender reads at
// moodeng.app/r/<code>, and what she sees herself behind "See all". Words are fixed (docs/CREDIT_RECORD.md).
// Never on it: amounts, reasons, pay, papers, lenders, limits, a username, or any link to her profile.

const IdIcon = () => (
   <svg className="rp-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 3.5l7 2.6v5.2c0 4.3-2.9 7.5-7 8.9-4.1-1.4-7-4.6-7-8.9V6.1z" />
      <path d="M8.8 11.8l2.3 2.3 4.2-4.4" />
   </svg>
);

const DocIcon = () => (
   <svg className="rp-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M7 3.5h7l4 4V20.5H7z" />
      <path d="M14 3.5v4h4M9.8 12h5.4M9.8 15.5h5.4" />
   </svg>
);

export default function RecordDocument({ record, sample = false }: { record: SharedRecord; sample?: boolean }) {
   const say = recordSentence(record);
   const late = record.late > 0 ? lateLine(record.lateDays) : null;
   const overdue = record.overdueNow > 0 ? overdueLine(record.overdueDays) : null;
   const since = formatSince(record.buildingSince);

   return (
      <article className="rp-doc ph-no-capture">
         <p className="rp-kind">
            {RECORD_COPY.creditRecord}
            {sample ? <span className="rp-sample">{RECORD_COPY.sample}</span> : null}
         </p>
         <h1 className="rp-name">{record.name}</h1>
         <ul className="rp-tags">
            {record.idVerified ? (
               <li>
                  <IdIcon />
                  {RECORD_COPY.idVerified}
               </li>
            ) : null}
            {record.payslipChecked ? (
               <li>
                  <DocIcon />
                  {RECORD_COPY.payslipChecked}
               </li>
            ) : null}
            {record.job ? <li className="plain">{record.job}</li> : null}
         </ul>

         <p className="rp-say">
            {say.lead}
            {record.loansRepaid > 0 ? (
               <>
                  {' '}
                  <mark>{say.mark}</mark>
               </>
            ) : null}
         </p>

         {record.stamps.length ? (
            <ol className="rp-seals" aria-label={stampsLabel(record.stamps)}>
               {record.stamps.map((stamp, index) => (
                  // eslint-disable-next-line react/no-array-index-key -- two loans can be repaid on one day; the list never reorders
                  <li key={`${stamp.day}-${index}`}>
                     <RecordSeal kind={stamp.kind} tilt={sealTilt(index)} />
                     <span>
                        <span className="rp-sr">{stamp.kind === 'late' ? 'Late, ' : 'On time, '}</span>
                        {formatStampDay(stamp.day)}
                     </span>
                  </li>
               ))}
            </ol>
         ) : null}

         <dl className="rp-rows">
            <div>
               <dt>{RECORD_COPY.loansRepaid}</dt>
               <dd>{record.loansRepaid}</dd>
            </div>
            <div>
               <dt>{RECORD_COPY.onTime}</dt>
               <dd>{record.onTime}</dd>
            </div>
            <div>
               <dt>{RECORD_COPY.late}</dt>
               <dd>
                  {record.late}
                  {late ? <small>{late}</small> : null}
               </dd>
            </div>
            <div>
               <dt>{RECORD_COPY.notPaid}</dt>
               <dd>{record.notPaid}</dd>
            </div>
            <div>
               <dt>{RECORD_COPY.openNow}</dt>
               <dd>
                  {record.openNow}
                  {record.openNow > 0 ? <small>{RECORD_COPY.notDueYet}</small> : null}
               </dd>
            </div>
            {record.overdueNow > 0 ? (
               <div>
                  <dt>{RECORD_COPY.overdueNow}</dt>
                  <dd>
                     {record.overdueNow}
                     {overdue ? <small>{overdue}</small> : null}
                  </dd>
               </div>
            ) : null}
            {since ? (
               <div>
                  <dt>{RECORD_COPY.buildingSince}</dt>
                  <dd>{since}</dd>
               </div>
            ) : null}
         </dl>

         <section className="rp-read" aria-labelledby="rp-read-title">
            <h2 id="rp-read-title">{RECORD_COPY.howToRead}</h2>
            <ul>
               {RECORD_COPY.meanings.map((meaning) => (
                  <li key={meaning.key}>
                     {meaning.key === 'not_paid' ? <i aria-hidden="true">0</i> : <RecordSeal kind={meaning.key} size={40} />}
                     <span>
                        <b>{meaning.title}</b> {meaning.text}
                     </span>
                  </li>
               ))}
            </ul>
         </section>

         <p className="rp-fine">
            This is <b>Moodeng Credit’s own record</b> of loans made on moodeng.app. It is not a credit score and it is not a credit bureau
            report. It does not show amounts, pay, or where {record.firstName} works.
         </p>

         {record.code ? (
            <div className="rp-proof">
               <p>
                  <b>
                     Shared by {record.firstName} on {formatLongDay(record.sharedOn)}.
                  </b>
                  Check it is real: open <span className="u">{recordLinkText(record.code)}</span> yourself. {record.firstName} can turn this
                  link off at any time.
               </p>
               <div className="rp-qr" aria-hidden="true">
                  <QRCodeSVG value={recordLink(record.code)} size={84} level="M" marginSize={0} fgColor="#141216" bgColor="#ffffff" />
               </div>
            </div>
         ) : null}
      </article>
   );
}
