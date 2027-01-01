// The money-history ask in one look: "the whole list" (many payments) next to "one receipt" (George 2026-12-16:
// "can we stop people from sending single receipts"). In the two weeks before, 8 people sent 24 of these here; two of
// them tried 5 and 12 times and gave up. Since 2026-12-20 the real (covered) photos of the papers guide when they are
// there, the same size as the drawing so the card does not move; the drawing stays as the fallback.
// Only where the history is asked for: a receipt IS right for rent, help and remittance.
import type { CSSProperties } from 'react';

import { Check, X } from 'lucide-react';

import BigPicture from '@/components/BigPicture';

import type { ILang } from '@/lib/intake/interview';
import { guidePhotoSrc } from '@/lib/papersGuide';
import { S } from '@/lib/statement/words';

// Inline so the photo fits the same box in every place this is drawn (.ivx on the statement step, .pgx in the guide):
// the box keeps the drawing's size (82 px, or taller when the other caption wraps) and the photo fills it, so the
// step is exactly as tall as before.
const PHOTO_BOX: CSSProperties = { position: 'relative', minHeight: 82, padding: 0, overflow: 'hidden' };
const PHOTO: CSSProperties = {
   position: 'absolute',
   inset: 0,
   width: '100%',
   height: '100%',
   objectFit: 'cover',
   objectPosition: 'top'
};

const ROWS: Array<[day: string, amount: string]> = [
   ['12', '+3,500'],
   ['11', '−120'],
   ['9', '+500'],
   ['7', '−1,240']
];

export default function ListNotReceipt({ lang }: { lang: ILang }) {
   const listPhoto = guidePhotoSrc('history-list');
   const receiptPhoto = guidePhotoSrc('history-one-receipt');
   return (
      <div aria-label={S('eg_both', lang)} className="lnr rise" data-testid="list-not-receipt" role="group">
         <figure className="yes">
            {listPhoto ? (
               <div className="scr" data-testid="list-photo" style={PHOTO_BOX}>
                  <BigPicture className="absolute inset-0 cursor-zoom-in" label={S('eg_list', lang)} src={listPhoto}>
                     <img alt="" decoding="async" draggable={false} loading="lazy" src={listPhoto} style={PHOTO} />
                  </BigPicture>
               </div>
            ) : (
               <div className="scr">
                  {ROWS.map(([day, amount]) => (
                     <p key={day}>
                        <i>{day}</i>
                        <u />
                        <b className={amount.startsWith('+') ? 'in' : undefined}>{amount}</b>
                     </p>
                  ))}
               </div>
            )}
            <figcaption>
               <span>
                  <Check size={14} strokeWidth={4} />
               </span>
               {S('eg_list', lang)}
            </figcaption>
         </figure>
         <figure className="no">
            {receiptPhoto ? (
               <div className="scr" data-testid="receipt-photo" style={PHOTO_BOX}>
                  <BigPicture className="absolute inset-0 cursor-zoom-in" label={S('eg_receipt', lang)} src={receiptPhoto}>
                     <img alt="" decoding="async" draggable={false} loading="lazy" src={receiptPhoto} style={PHOTO} />
                  </BigPicture>
               </div>
            ) : (
               <div className="scr">
                  <em />
                  <b>500.00</b>
                  <u />
                  <u />
               </div>
            )}
            <figcaption>
               <span>
                  <X size={14} strokeWidth={4} />
               </span>
               {S('eg_receipt', lang)}
            </figcaption>
         </figure>
      </div>
   );
}
