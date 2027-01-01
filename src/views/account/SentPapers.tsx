import { type ReactNode, useCallback, useEffect, useState } from 'react';

import { Check, ChevronLeft, Loader2, Minus, RotateCcw } from 'lucide-react';
import { useSelector } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { fetchInfoNeeded } from '@/lib/infoNeeded';
import { fetchSentPapers, SENT_COPY, type SentPaper, type SentState, sentWords } from '@/lib/sentPapers';
import type { RootState } from '@/store/store';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

// Account → "My papers": everything they sent us, from every door, with what became of it. Before this (2027-01-02) the app knew only the newest
// income paper, so people sent the same one again or asked us what we had.

const FIRST = 10;
const SEND_PATH = '/documents?again=1';
const CARD = 'rounded-[20px] bg-white px-5 dark:bg-dv2-card';
const TITLE = 'text-[17px] font-bold leading-[22px] text-[#3b2f4a] dark:text-[#f5f0ff]';
const SOFT = 'text-[#6b5b7c] dark:text-[#b9abcc]';
const OUTLINE =
   'min-h-[48px] w-full rounded-[16px] border-2 border-[#e2dcee] bg-white px-4 py-2 text-center text-[15px] font-bold text-[#5a43ea] active:scale-[0.99] dark:border-[#3a2d4f] dark:bg-transparent dark:text-[#b4a6ff]';

// The state is always said in words too: the colour and the sign only help.
const SIGN: Record<SentState, { icon: ReactNode; box: string; word: string }> = {
   received: {
      icon: <Check className="size-4" strokeWidth={3} />,
      box: 'bg-[#e6f6ea] text-[#25692f] dark:bg-[#123222] dark:text-[#7ee2a0]',
      word: 'text-[#25692f] dark:text-[#7ee2a0]'
   },
   reading: {
      icon: <Loader2 className="size-4 motion-safe:animate-spin" strokeWidth={2.6} />,
      box: 'bg-[#f3ecff] text-[#5a43ea] dark:bg-[#2a2140] dark:text-[#b4a6ff]',
      word: 'text-[#5a43ea] dark:text-[#b4a6ff]'
   },
   again: {
      icon: <RotateCcw className="size-4" strokeWidth={2.6} />,
      box: 'bg-[#fff1c7] text-[#7a4f00] dark:bg-[#3a2c0c] dark:text-[#f5c542]',
      word: 'text-[#7a4f00] dark:text-[#f5c542]'
   },
   not_opened: {
      icon: <Minus className="size-4" strokeWidth={3} />,
      box: 'bg-[#fff1c7] text-[#7a4f00] dark:bg-[#3a2c0c] dark:text-[#f5c542]',
      word: 'text-[#7a4f00] dark:text-[#f5c542]'
   },
   unused: {
      icon: <Minus className="size-4" strokeWidth={3} />,
      box: 'bg-[#eeebf3] text-[#6b5b7c] dark:bg-[#2a2235] dark:text-[#b9abcc]',
      word: SOFT
   }
};

// The kind of paper, in a picture (never the paper itself: a phone cannot read stored papers back). The guides' own art.
const GUIDES = '/papers-guides';
const FAULTS = '/papers-faults';
const PAGE = `${GUIDES}/photo.webp`;
export const PAPER_PICTURE: Record<SentPaper['what'], string> = {
   gcash: '/bank-logos/gcash.webp',
   maya: '/bank-logos/maya.webp',
   bank: `${GUIDES}/history.webp`,
   history: `${GUIDES}/history.webp`,
   payslip: `${GUIDES}/payslip.webp`,
   earnings: `${GUIDES}/earnings.webp`,
   coe: PAGE,
   contract: PAGE,
   permit: PAGE,
   sss: PAGE,
   remittance: `${FAULTS}/wrong_paper-lands.webp`,
   bill: `${GUIDES}/bill.webp`,
   gscore: `${GUIDES}/gscore.webp`,
   id_card: `${FAULTS}/wrong_paper-id_card.webp`,
   credit_card: `${FAULTS}/wrong_paper-credit_card.webp`,
   loan_schedule: `${FAULTS}/wrong_paper-loan_schedule.webp`,
   chat: `${FAULTS}/wrong_paper-chat.webp`,
   home_screen: `${FAULTS}/wrong_paper-home_screen.webp`,
   receipt: PAGE,
   photo: `${FAULTS}/wrong_paper-photo.webp`,
   pdf: `${FAULTS}/locked_pdf.webp`,
   paper: PAGE
};

/** `needed`: the link that waits for something from them, or null. */
export type SentPapersPreview = { papers: SentPaper[] | null; needed?: string | null; now?: number };

export default function SentPapers({ preview }: { preview?: SentPapersPreview }) {
   const lang = useOptionalLocalization()?.locale === 'fil' ? 'fil' : 'en';
   const copy = SENT_COPY[lang];
   const navigate = useNavigate();
   // Turned down: the list stays, and nothing is asked of them.
   const isClosed = useSelector((state: RootState) => state.auth?.user?.loanAccessStatus === 'rejected');
   const [papers, setPapers] = useState<SentPaper[] | null | undefined>(preview?.papers);
   const [needed, setNeeded] = useState<string | null>(preview?.needed ?? null);
   const [isAll, setIsAll] = useState(false);

   const load = useCallback(async () => {
      setPapers(undefined);
      // Both before anything shows: the line above the list never pushes it down.
      const [list, info] = await Promise.all([fetchSentPapers(), fetchInfoNeeded()]);
      setNeeded(info?.info?.token ?? null);
      setPapers(list);
   }, []);
   useEffect(() => {
      if (!preview) void load();
   }, [load, preview]);

   const link = isClosed ? null : needed;
   const list = papers ?? [];
   // One filled button on the page: the link that waits, else the first paper to send again, else (nothing sent yet) the first send.
   const filled = link ? -1 : list.findIndex((p) => p.to && !isClosed);
   const shown = isAll ? list : list.slice(0, Math.max(FIRST, filled + 1));

   return (
      <div className="min-h-screen bg-dv2-page" data-i18n-skip={lang === 'fil' ? true : undefined}>
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-5 pb-28">
            <header className="relative flex min-h-16 items-end justify-center pb-1 pt-3">
               <Link
                  aria-label={copy.back}
                  className="absolute -bottom-1.5 -left-2.5 p-2.5 text-[#594d65] dark:text-[#d9cfe6]"
                  to="/account"
               >
                  <ChevronLeft className="h-6 w-6" strokeWidth={2} />
               </Link>
               <h1 className="px-9 text-center text-[24px] font-semibold leading-[1.1] tracking-[-0.48px] text-[#594d65] dark:text-[#e6def2]">
                  {copy.title}
               </h1>
            </header>

            {papers === undefined ? (
               <div aria-busy="true" className="mt-4 h-[220px] animate-pulse rounded-[20px] bg-[#ece9f1] dark:bg-dv2-card" />
            ) : papers === null ? (
               <div className={`${CARD} flex flex-col gap-4 py-5`} role="alert">
                  <div>
                     <p className={TITLE}>{copy.failed}</p>
                     <p className={`mt-1 text-[15px] leading-[21px] ${SOFT}`}>{copy.failedHint}</p>
                  </div>
                  <PrimaryButton className="mb-1 py-2" onClick={() => void load()}>
                     {copy.retry}
                  </PrimaryButton>
               </div>
            ) : (
               <>
                  {link ? (
                     <div className={`${CARD} flex flex-col gap-3 py-5`} data-testid="papers-needed">
                        <p className={TITLE}>{copy.needed}</p>
                        <PrimaryButton className="mb-1 py-2" onClick={() => navigate(`/proof/${link}`)}>
                           {copy.neededButton}
                        </PrimaryButton>
                     </div>
                  ) : null}

                  {list.length ? (
                     <>
                        <p className={`text-center text-[15px] leading-[21px] ${SOFT}`}>{copy.intro}</p>
                        <ul className={`${CARD} divide-y divide-[#ece6f4] dark:divide-[#2f2540]`}>
                           {shown.map((paper, i) => (
                              <Row
                                 isFilled={i === filled}
                                 key={`${paper.at}-${paper.what}-${paper.state}`}
                                 onSend={navigate}
                                 paper={isClosed ? { ...paper, to: null, state: paper.state === 'again' ? 'unused' : paper.state } : paper}
                                 words={{ lang, now: preview?.now }}
                              />
                           ))}
                        </ul>
                        {shown.length < list.length ? (
                           <button className={OUTLINE} onClick={() => setIsAll(true)} type="button">
                              {copy.all(list.length)}
                           </button>
                        ) : null}
                     </>
                  ) : (
                     <div className={`${CARD} flex flex-col gap-4 py-5`}>
                        <div>
                           <p className={TITLE}>{copy.empty}</p>
                           <p className={`mt-1 text-[15px] leading-[21px] ${SOFT}`}>{copy.emptyHint}</p>
                        </div>
                        {link || isClosed ? null : (
                           <PrimaryButton className="mb-1 py-2" onClick={() => navigate(SEND_PATH)}>
                              {copy.send}
                           </PrimaryButton>
                        )}
                     </div>
                  )}

                  {list.length && !isClosed ? (
                     <button className={OUTLINE} onClick={() => navigate(SEND_PATH)} type="button">
                        {copy.send}
                     </button>
                  ) : null}
               </>
            )}
         </div>
      </div>
   );
}

function Row({
   paper,
   words: { lang, now },
   isFilled,
   onSend
}: {
   paper: SentPaper;
   words: { lang: 'en' | 'fil'; now?: number };
   isFilled: boolean;
   onSend: (to: string) => void;
}) {
   const words = sentWords(paper, lang, now);
   const sign = SIGN[paper.state];
   const send = () => paper.to && onSend(paper.to);
   return (
      <li className="flex gap-3 py-4" data-state={paper.state}>
         <img
            alt=""
            aria-hidden="true"
            className={`mt-0.5 size-14 shrink-0 object-contain ${paper.what === 'gcash' || paper.what === 'maya' ? 'rounded-[14px] p-1.5' : ''}`}
            decoding="async"
            draggable={false}
            height={56}
            loading="lazy"
            src={PAPER_PICTURE[paper.what]}
            width={56}
         />
         <div className="flex min-w-0 flex-1 flex-col">
            <p className={TITLE}>{words.title}</p>
            {words.days ? <p className="mt-0.5 text-[15px] leading-[20px] text-[#3b2f4a] dark:text-[#e6def2]">{words.days}</p> : null}
            <p className={`mt-0.5 text-[14px] leading-[19px] ${SOFT}`}>{words.sent}</p>
            <p className={`mt-1.5 flex items-center gap-2 text-[15px] font-semibold leading-[20px] ${sign.word}`}>
               <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full ${sign.box}`}>
                  {sign.icon}
               </span>
               <span>{words.state}</span>
            </p>
            {words.reason ? <p className="mt-0.5 text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]">{words.reason}</p> : null}
            {words.button ? (
               isFilled ? (
                  <PrimaryButton className="mb-1 mt-3 py-2" onClick={send}>
                     {words.button}
                  </PrimaryButton>
               ) : (
                  <button className={`${OUTLINE} mt-3`} onClick={send} type="button">
                     {words.button}
                  </button>
               )
            ) : null}
         </div>
      </li>
   );
}
