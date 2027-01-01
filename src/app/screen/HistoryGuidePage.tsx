// Public guide: how to get a 30-day money history out of their app and send it (moodeng.app/guide/history/TOKEN).
// The income interview's Messenger follow-up links here when someone replies to the history ask instead of
// adding it (intakeInterviewServer.ts stuckText): the ask is made once, then this guide, then a person.
// The steps are the statement step's own table (src/lib/statement/howto.ts): pick the app, follow the steps,
// then the gold button opens the upload card. Nothing about them is read or shown here; no token = no button.
import { useState } from 'react';

import { useParams, useSearchParams } from 'react-router-dom';

import { HowToSteps } from '@/app/screen/intake/EvidenceBits';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { APP_GUIDE_COPY } from '@/lib/papersHowTo';
import { FIRST_LIST, HOWTO, type HowToRoute, MORE_LIST, type ProviderId } from '@/lib/statement/howto';

type Lang = 'en' | 'fil';
export const GUIDE_COPY = {
   title: { en: 'How to send your money history', fil: 'Paano i-send ang money history mo' },
   sub: { en: 'The last 30 days. Every page.', fil: 'Huling 30 araw. Bawat page.' },
   // The same words as the guides on the loan form.
   which: { en: APP_GUIDE_COPY.en.ask.app, fil: APP_GUIDE_COPY.fil.ask.app },
   other: { en: APP_GUIDE_COPY.en.otherApp, fil: APP_GUIDE_COPY.fil.otherApp },
   more: { en: 'More apps', fil: 'Iba pang apps' },
   shots: { en: 'Screenshots', fil: 'Screenshots' },
   file: { en: 'A file (PDF)', fil: 'File (PDF)' },
   best: {
      en: 'Best: one file for the whole month. Nothing gets skipped.',
      fil: 'Pinakasigurado: isang file para sa buong buwan. Walang nalalaktawan.'
   }, // FIL: native check
   or: { en: 'Or take screenshots: every screen, no skipping.', fil: 'O screenshots: bawat screen, walang laktaw.' }, // FIL: native check
   add: { en: 'Add it now', fil: 'Ilagay na ngayon' },
   stuck: { en: APP_GUIDE_COPY.en.stuck, fil: APP_GUIDE_COPY.fil.stuck }
} as const;

/** A PDF we are sure of: it shows the whole month nearly every time, screenshots do not. */
const surePdf = (r: HowToRoute): boolean => r.verified && r.output !== 'screenshots';
/** The routes in the order shown: the PDF first, then screenshots; a PDF we could not confirm keeps its place. Pure. */
export const guideRoutes = (id: ProviderId): HowToRoute[] => {
   const routes = [...(HOWTO[id].routes as readonly HowToRoute[])];
   const rank = (r: HowToRoute) => (surePdf(r) || r.try_first ? 0 : r.output === 'screenshots' ? 1 : 2);
   return routes.sort((a, b) => rank(a) - rank(b));
};
/** The guide's language: ?lang=fil from the link, else the phone's. Pure. */
export const guideLang = (param: string | null, nav: string | undefined): Lang =>
   param === 'fil' || (param == null && /^(fil|tl)/i.test(nav ?? '')) ? 'fil' : 'en';

export default function HistoryGuidePage() {
   const { token } = useParams<{ token?: string }>();
   const [params] = useSearchParams();
   // The app is already in Filipino (picked earlier on this phone): the guide's own Filipino words, whatever the phone says.
   const appInFilipino = useOptionalLocalization()?.locale === 'fil';
   const lang = guideLang(
      params.get('lang') ?? (appInFilipino ? 'fil' : null),
      typeof navigator !== 'undefined' ? navigator.language : undefined
   );
   const [app, setApp] = useState<ProviderId>('gcash');
   const [more, setMore] = useState(false);
   const ok = typeof token === 'string' && /^[0-9a-f]{32}$/.test(token);
   const apps = [...FIRST_LIST, ...(more ? MORE_LIST : [])].filter((id) => id !== 'other');
   const routes = guideRoutes(app);
   const chip = (on: boolean) =>
      `rounded-full px-4 py-2 text-[15px] font-semibold ${
         on ? 'bg-[#6b55f7] text-white' : 'bg-white text-[#3b2f4a] dark:bg-dv2-card dark:text-[#f5f0ff]'
      }`;
   return (
      <main className="mx-auto flex min-h-screen w-full max-w-[480px] flex-col gap-4 px-4 py-6" data-testid="history-guide">
         <header className="flex flex-col gap-1">
            <h1 className="text-[24px] font-bold leading-tight text-[#3b2f4a] dark:text-[#f5f0ff]">{GUIDE_COPY.title[lang]}</h1>
            <p className="text-[16px] text-[#594d65] dark:text-[#d9cfe8]">{GUIDE_COPY.sub[lang]}</p>
         </header>
         <section className="flex flex-col gap-2">
            <h2 className="text-[15px] font-semibold text-[#594d65] dark:text-[#d9cfe8]">{GUIDE_COPY.which[lang]}</h2>
            <div className="flex flex-wrap gap-2">
               {apps.map((id) => (
                  <button aria-pressed={app === id} className={chip(app === id)} key={id} onClick={() => setApp(id)} type="button">
                     {HOWTO[id].name}
                  </button>
               ))}
               <button aria-pressed={app === 'other'} className={chip(app === 'other')} onClick={() => setApp('other')} type="button">
                  {GUIDE_COPY.other[lang]}
               </button>
               {!more ? (
                  <button
                     className="px-2 py-2 text-[15px] font-semibold text-[#6b55f7] underline"
                     onClick={() => setMore(true)}
                     type="button"
                  >
                     {GUIDE_COPY.more[lang]}
                  </button>
               ) : null}
            </div>
         </section>
         {routes.map((r, i) => (
            <section
               className="flex flex-col gap-3 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card"
               data-testid={`guide-route-${r.id}`}
               key={r.id}
            >
               <h2 className="text-[17px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">
                  {GUIDE_COPY[r.output === 'screenshots' ? 'shots' : 'file'][lang]}
               </h2>
               {surePdf(r) || (i > 0 && surePdf(routes[0])) ? (
                  <p className="-mt-2 text-[16px] font-semibold text-[#3b2f4a] dark:text-[#f5f0ff]" data-testid={`guide-say-${r.id}`}>
                     {GUIDE_COPY[surePdf(r) ? 'best' : 'or'][lang]}
                  </p>
               ) : null}
               <HowToSteps lang={lang} steps={r.steps} />
               {[r.note, r.password_note].map((n) =>
                  n ? (
                     <p
                        className="rounded-[16px] bg-[#fff6e5] px-4 py-3 text-[15px] text-[#7a4b00] dark:bg-[#2e2412] dark:text-[#f3cd85]"
                        key={n.en}
                     >
                        {n[lang]}
                     </p>
                  ) : null
               )}
            </section>
         ))}
         {ok ? (
            <a
               className="rounded-full bg-[#f5b800] px-6 py-4 text-center text-[17px] font-bold text-[#3b2f4a]"
               data-testid="guide-add"
               href={`/screen-interview/${token}`}
            >
               {GUIDE_COPY.add[lang]}
            </a>
         ) : null}
         <p className="text-center text-[15px] text-[#594d65] dark:text-[#d9cfe8]">{GUIDE_COPY.stuck[lang]}</p>
      </main>
   );
}
