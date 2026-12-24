import type { ReactNode } from 'react';

import { Check, X } from 'lucide-react';

import '@/components/papersGuide/papersGuide.css';

import { GUIDE_PHOTOS, guidePhotoSrc, type GuideSlot } from '@/lib/papersGuide';

// One guide picture: the photo at /papers-guide/<slot>.webp once the slot is in GUIDE_PHOTOS, a drawing until then.
// The ✓ / ✗ badge is drawn here, never in the photo; the caption is text next to it (two languages).
// Drawings: made-up sample only (Juan Dela Cruz, ₱9,300, account ••1234). No app logo. Decorative: the caption says it.

export type GuidePicSize = 'strip' | 'tall' | 'small' | 'big' | 'pair';

const NAME = 'Juan Dela Cruz';
const PAY = '₱9,300';

const Row = ({ day, amount, ring }: { day: string; amount: string; ring?: boolean }) => (
   <p className="pgx-row">
      <i>{day}</i>
      <u />
      {ring ? <b className="pgx-ring">{amount}</b> : <b className={amount.startsWith('+') ? 'in' : undefined}>{amount}</b>}
   </p>
);

const Payslip = ({
   period,
   name = NAME,
   ringName,
   ringPeriod,
   bad
}: {
   period: string;
   name?: string;
   ringName?: boolean;
   ringPeriod?: boolean;
   bad?: boolean;
}) => (
   <div className="pgx-paper">
      <p className="pgx-h">Payslip</p>
      <p className="pgx-name">{ringName ? <span className="pgx-ring bad">{name}</span> : name}</p>
      <p className="pgx-row">{ringPeriod ? <span className={`pgx-ring ${bad ? 'bad' : ''}`}>{period}</span> : <i>{period}</i>}</p>
      <p className="pgx-row">
         <i>Net pay</i>
         {ringPeriod || ringName ? <b>{PAY}</b> : <b className="pgx-ring">{PAY}</b>}
      </p>
   </div>
);

const Half = ({ period }: { period: string }) => (
   <div className="pgx-paper">
      <p className="pgx-h">Payslip</p>
      <p className="pgx-name">{NAME}</p>
      <p>
         <span className="pgx-ring">{period}</span>
      </p>
      <p className="pgx-row">
         <u />
         <b>{PAY}</b>
      </p>
   </div>
);

// One screenshot of the list: its dates on top, then a few rows (the first one with the name, as the app shows it).
const Screen = ({ dates, name, rows }: { dates: string; name?: boolean; rows: Array<[day: string, amount: string]> }) => (
   <div className="pgx-phone">
      {name ? <p className="pgx-name">Juan D.</p> : null}
      <span className="pgx-chip">{dates}</span>
      {rows.map(([day, amount]) => (
         <Row amount={amount} day={day} key={day} />
      ))}
   </div>
);

const DRAWINGS: Record<GuideSlot, () => ReactNode> = {
   'says-pay': () => <Payslip period="Dec 1–15" />,
   lands: () => (
      // The salary row last, level with the payslip's net pay (the pair card joins the two rings).
      <div className="pgx-phone c">
         <p className="pgx-h">History</p>
         <Row amount="−80" day="Dec 20" />
         <Row amount="−120" day="Dec 18" />
         <Row amount={`+${PAY}`} day="Dec 15" ring />
      </div>
   ),
   'payslip-halves': () => (
      <>
         <Half period="1–15" />
         <Half period="16–30" />
      </>
   ),
   'payslip-one-half': () => (
      <>
         <Half period="1–15" />
         <div className="pgx-missing">
            <b>?</b>
            <span>16–30</span>
         </div>
      </>
   ),
   'payslip-old': () => <Payslip bad period="Dec 2025" ringPeriod />,
   'payslip-other-name': () => <Payslip name="Maria Santos" period="Dec 1–15" ringName />,
   'history-list': () => (
      <div className="pgx-stack">
         <Screen
            dates="Dec 20–12"
            name
            rows={[
               ['20', '−80'],
               ['15', '+9,300'],
               ['12', '−120']
            ]}
         />
         <Screen
            dates="Dec 11–2"
            rows={[
               ['9', '−540'],
               ['6', '+500'],
               ['3', '−200'],
               ['2', '−90']
            ]}
         />
         <Screen
            dates="Dec 1–Nov 21"
            rows={[
               ['30', '+9,300'],
               ['27', '−150'],
               ['24', '−310'],
               ['21', '−60']
            ]}
         />
      </div>
   ),
   'history-one-receipt': () => (
      <div className="pgx-solo">
         <em />
         <small>Sent</small>
         <strong>500.00</strong>
         <u />
      </div>
   ),
   'history-balance-only': () => (
      <div className="pgx-solo">
         <small>Balance</small>
         <strong>₱1,250.00</strong>
         <span className="dots">
            <span />
            <span />
            <span />
            <span />
         </span>
      </div>
   ),
   'history-one-screen': () => (
      <div className="pgx-phone">
         <span className="pgx-chip bad">Dec 20–17</span>
         <Row amount="−120" day="20" />
         <Row amount="+500" day="18" />
         <Row amount="−80" day="17" />
      </div>
   ),
   'history-no-pay': () => (
      <div className="pgx-phone">
         <p className="pgx-h">History</p>
         <Row amount="−120" day="Dec 12" />
         <Row amount="−540" day="Dec 9" />
         <Row amount="−80" day="Dec 4" />
      </div>
   ),
   'same-account': () => (
      <>
         <div className="pgx-paper">
            <p className="pgx-h">Payslip</p>
            <p className="pgx-row">
               <i>Acct</i>
               <span className="pgx-ring">••1234</span>
            </p>
            <p className="pgx-row">
               <i>Net</i>
               <b>{PAY}</b>
            </p>
         </div>
         <span aria-hidden="true" className="pgx-arrow">
            →
         </span>
         <div className="pgx-phone">
            <p>
               <span className="pgx-ring">••1234</span>
            </p>
            <Row amount={`+${PAY}`} day="15" ring />
            <Row amount="−120" day="12" />
         </div>
      </>
   ),
   'other-account': () => (
      <>
         <div className="pgx-paper">
            <p className="pgx-h">Payslip</p>
            <p className="pgx-row">
               <i>Acct</i>
               <span className="pgx-ring">••1234</span>
            </p>
            <p className="pgx-row">
               <i>Net</i>
               <b>{PAY}</b>
            </p>
         </div>
         <span aria-hidden="true" className="pgx-arrow bad">
            ≠
         </span>
         <div className="pgx-phone">
            <p>
               <span className="pgx-ring bad">••9876</span>
            </p>
            <Row amount="−120" day="12" />
            <Row amount="−540" day="9" />
         </div>
      </>
   ),
   'earnings-month': () => (
      <div className="pgx-phone c">
         <p className="pgx-name">{NAME}</p>
         <Row amount="₱2,400" day="Dec 14–20" />
         <Row amount="₱2,300" day="Dec 7–13" />
         <p className="pgx-row">
            <i>Month</i>
            <b className="pgx-ring">{PAY}</b>
         </p>
      </div>
   ),
   'earnings-one-day': () => (
      <div className="pgx-solo">
         <small>Today</small>
         <strong>₱860</strong>
         <u />
      </div>
   ),
   'earnings-orders': () => (
      <div className="pgx-solo">
         <small>Orders</small>
         <strong>128</strong>
         <span className="dots">
            <span />
            <span />
            <span />
         </span>
      </div>
   )
};

/** Slots drawn as two things side by side (payslip → history, two payslips): they fill the frame across. */
const ACROSS: ReadonlySet<GuideSlot> = new Set(['payslip-halves', 'payslip-one-half', 'same-account', 'other-account']);

export default function GuidePic({
   slot,
   ok,
   size,
   photos = GUIDE_PHOTOS
}: {
   slot: GuideSlot;
   /** true = ✓ badge, false = ✗ badge, undefined = no badge (the pair card). */
   ok?: boolean;
   size: GuidePicSize;
   /** Tests only: which slots have a photo. */
   photos?: ReadonlySet<string>;
}) {
   const src = guidePhotoSrc(slot, photos);
   return (
      <div className="pgx-pic" data-size={size} data-slot={slot} data-testid={`guide-pic-${slot}`}>
         {/* data-i18n-skip: the page translator leaves the sample words in the drawing alone. */}
         <div aria-hidden="true" data-i18n-skip="" className={`pgx-frame ${ok === false ? 'no' : ok === undefined ? 'plain' : ''}`}>
            {src ? (
               <img alt="" decoding="async" draggable={false} loading="lazy" src={src} />
            ) : (
               <div className={`pgx-draw ${ACROSS.has(slot) ? 'mid' : ''}`}>{DRAWINGS[slot]()}</div>
            )}
         </div>
         {ok === undefined ? null : (
            <span aria-hidden="true" className={`pgx-badge ${ok ? '' : 'no'}`}>
               {ok ? <Check size={14} strokeWidth={4} /> : <X size={14} strokeWidth={4} />}
            </span>
         )}
      </div>
   );
}
