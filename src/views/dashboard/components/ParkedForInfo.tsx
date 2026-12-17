import { InfoNeededRows, PdfOpenedLine, useInfoNeeded } from '@/components/InfoNeeded';
import { INFO_NEEDED_COPY, infoNeededCount } from '@/lib/infoNeeded';

/** On the borrower's own parked request: each thing we still need, by name, or that we are checking what they sent. */
export default function ParkedForInfo() {
   // undefined = checking, null = we couldn't tell; nothing needed = they sent it and the team is looking at it.
   const { info, refresh, pdfOpened, onOpened } = useInfoNeeded();
   if (!info) return <p className="text-md-b2 font-semibold text-[#8a5300]">Your request is paused</p>;
   const count = infoNeededCount(info);
   if (!count) {
      return (
         <>
            <p className="text-md-b2 font-semibold text-[#8a5300]">Our team is checking your info</p>
            <p className="text-md-b3 text-[#8a5300]">We&apos;ll message you soon.</p>
            {pdfOpened ? <PdfOpenedLine /> : null}
         </>
      );
   }
   return (
      <>
         <p className="text-md-b2 font-semibold text-[#8a5300]">{INFO_NEEDED_COPY.en.title(count)}</p>
         <p className="text-md-b3 text-[#8a5300]">
            {count === 1 ? "Moo-lenders can't see this request until you send it." : "Moo-lenders can't see this request until you send them."}
         </p>
         {pdfOpened ? <PdfOpenedLine /> : null}
         <InfoNeededRows info={info} onDone={() => void refresh()} onOpened={onOpened} />
      </>
   );
}
