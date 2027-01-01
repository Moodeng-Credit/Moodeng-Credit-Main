import { useCallback, useEffect, useRef, useState } from 'react';

import { FileText, ImagePlus, Loader2, X } from 'lucide-react';
import posthog from 'posthog-js';
import { useParams, useSearchParams } from 'react-router-dom';

import { OriginalsOnly } from '@/components/OriginalsOnly';
import DoorFault from '@/components/papersGuide/DoorFault';
import GuideBody from '@/components/papersGuide/GuideBody';
import SaysVsLands from '@/components/papersGuide/SaysVsLands';
import { TwoMonthsBody } from '@/components/papersGuide/TwoMonths';
import { SendInBrowser } from '@/components/SendInBrowser';
import DropToSend from '@/components/slide/DropToSend';
import { messengerSupportLinkProps } from '@/components/support/MessengerChatButton';
import { usePreloadFilms } from '@/components/waiting/filmLoad';
import KeepFilm from '@/components/waiting/KeepFilm';
import ReadingWait from '@/components/waiting/ReadingWait';
import { READING_FILMS } from '@/components/waiting/waitFilms';

import { ACCEPT, ACCEPTED, MAX_BYTES } from '@/app/documents/incomeDocUpload';
import { usePickerWatch } from '@/app/screen/PickerHelp';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { linkCard } from '@/lib/doorFault';
import { useLostFile } from '@/lib/keptField';
import { detectInAppBrowser } from '@/lib/inAppBrowser';
import { otherLanguage } from '@/lib/otherLanguages';
import { whyLine } from '@/lib/paperFaults';
import { needsDifferentPaper, RESEND_FIX } from '@/lib/paperRefusal';
import { guideWords, sendPageGuide, sendPageLanguage, sheetFor } from '@/lib/papersGuide';
import { fetchSendLink, type SendLink, type SendStage, sendThroughLink } from '@/lib/sendLink';
import { TWO_MONTHS_COPY } from '@/lib/twoMonths';
import { WAIT_COPY } from '@/lib/waiting/copy';
import { waitEnded } from '@/lib/waiting/waitGame';
import { CONNECT_HIPPOS, ConnectHero, GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

// moodeng.app/send/<token>: add papers with no sign-in, in any browser (George, 2026-12-16: papers come in through the
// website, never the Messenger chat). Opened from "Open in Chrome" where Facebook's browser can't open photos, or from
// the link the Messenger bot gives to somebody who sent a paper in the chat. It shows nothing about the person: only
// what happened to the files sent through it. The same send, read and team message as /documents.
// "What to send" (2026-12-20): the guide for the paper the link was made for (the whole month, not one receipt or one
// half). Since 2026-12-25 it sits UNDER the one button: on a 360x640 phone the button was below the first screen, and
// the two "What are you sending?" cards of a link for no paper in particular were tapped once in two weeks (5 of 14
// such links opened sent nothing). Those links now show the same pair picture as a payslips link, not as a question.
// Guide lines in English or Taglish (?l=fil or the phone's language). The same pictures for everyone, sample data only.

type Picked = { key: string; file: File; preview: string | null; error: string | null };
type Phase = 'loading' | 'missing' | 'offline' | 'ready';
export type SendPagePreview = { link: SendLink | null; picked?: string[]; sent?: boolean; blocked?: boolean };

const POLL_MS = 6000;
// A read takes about a minute (9 in 10 under 125 s) and our questions come after it, so we ask them to stay. Past
// this the read did not answer and they may leave: the home screen and Messenger ask later.
const CHECKING_SLOW_MS = 150_000;
// A whole month of GCash screens is often more than the 6 files /documents takes (submit_send_link: 10).
const MAX_FILES = 10;

const SAYS: Record<SendStage, { image: string; title: string; subtitle: string }> = {
   checking: {
      image: CONNECT_HIPPOS.waiting,
      title: 'Got it! I’m reading it now 👀',
      subtitle: 'Stay here about 1 minute. I may have a question for you.'
   },
   // Also a paper that waits for the next batch, or that our reader could not open: get_send_link says "got" for all three.
   got: {
      image: CONNECT_HIPPOS.approved,
      title: 'Got it, thank you! 💜',
      subtitle: 'We read new papers a few times a day. If we need anything else, we will message you on Messenger. You can close this page.'
   },
   unclear: { image: CONNECT_HIPPOS.missed, title: 'I can’t read this one 🥺', subtitle: 'Add a clearer photo, or a different paper.' },
   locked: {
      image: CONNECT_HIPPOS.missed,
      title: 'This PDF has a password 🔒',
      subtitle: 'Open it on your phone and add screenshots of the pages.'
   }
};

const track = (event: string, props: Record<string, unknown> = {}) => {
   try {
      posthog.capture(event, props);
   } catch {
      // Analytics unavailable: the page still works.
   }
};

const askLine = (n: number) =>
   `One more step: answer ${n === 1 ? 'one quick question' : `${n} quick questions`} about it. Go back to Moodeng, or open it here.`;

export default function SendPage({ preview }: { preview?: SendPagePreview }) {
   const { token = '' } = useParams<{ token: string }>();
   const [phase, setPhase] = useState<Phase>(preview ? (preview.link ? 'ready' : 'missing') : 'loading');
   const [link, setLink] = useState<SendLink | null>(preview?.link ?? null);
   const [picked, setPicked] = useState<Picked[]>(
      () => preview?.picked?.map((name) => ({ key: name, file: new File(['x'], name), preview: null, error: null })) ?? []
   );
   const [sending, setSending] = useState(0);
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState<string | null>(null);
   // "Add another one" after a send: the adding card again.
   const [more, setMore] = useState(false);
   const input = useRef<HTMLInputElement>(null);
   const camera = useRef<HTMLInputElement>(null);
   const picker = usePickerWatch();
   const told = useRef(false);
   const [params] = useSearchParams();
   const appLocale = useOptionalLocalization()?.locale ?? null;
   const language = sendPageLanguage(params.get('l'), typeof navigator === 'undefined' ? null : navigator.language, appLocale);
   const words = guideWords(language);

   const load = useCallback(async () => {
      const l = await fetchSendLink(token);
      if (l === 'error') return setPhase((p) => (p === 'ready' ? p : 'offline'));
      if (!told.current) {
         told.current = true;
         try {
            posthog.capture('send_link_opened', { found: Boolean(l), expired: l?.stage === 'expired', app: detectInAppBrowser().appName });
         } catch {
            // Analytics unavailable: the page still works.
         }
      }
      setLink(l);
      setPhase(l ? 'ready' : 'missing');
   }, [token]);
   useEffect(() => {
      if (!preview) void load();
   }, [load, preview]);

   const stage = link?.last?.stage ?? null;
   // While it is being read: look again, so "Got it" or "I can't read this one" shows by itself.
   useEffect(() => {
      if (preview || stage !== 'checking') return undefined;
      const timer = window.setInterval(() => void load(), POLL_MS);
      return () => window.clearInterval(timer);
   }, [load, preview, stage]);

   // "Got" alone may still wait to be read. Our questions only come after a read.
   const read = stage === 'got' && Boolean(link?.last?.questions);
   const stageBefore = useRef(stage);
   useEffect(() => {
      if (stageBefore.current === 'checking' && stage !== 'checking') waitEnded(read);
      stageBefore.current = stage;
   }, [read, stage]);

   const add = (list: FileList | null) => {
      const files = Array.from(list ?? []);
      if (!files.length) return;
      picker.setBlocked(false);
      // Never drop files quietly.
      setProblem(picked.length + files.length > MAX_FILES ? 'That’s 10, the most at one time. Send these first, then add the rest.' : null);
      setPicked((had) => [
         ...had,
         ...files.slice(0, MAX_FILES - had.length).map((file) => ({
            key: crypto.randomUUID(),
            file,
            preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
            error: !ACCEPTED.has(file.type) ? 'Use a photo or PDF' : file.size > MAX_BYTES ? 'Too big. Send a screenshot of it.' : null
         }))
      ]);
   };
   const remove = (key: string) =>
      setPicked((had) => {
         const gone = had.find((p) => p.key === key);
         if (gone?.preview) URL.revokeObjectURL(gone.preview);
         return had.filter((p) => p.key !== key);
      });

   // Still reading after CHECKING_SLOW_MS: the send it happened for, so a new send starts its own minute.
   const sentAt = link?.last?.sent_at ?? '';
   const [slowFor, setSlowFor] = useState<string | null>(null);
   useEffect(() => {
      if (stage !== 'checking') return undefined;
      const started = Date.parse(sentAt);
      const left = CHECKING_SLOW_MS - (Number.isNaN(started) ? 0 : Date.now() - started);
      const timer = window.setTimeout(() => setSlowFor(sentAt), Math.max(0, left));
      return () => window.clearTimeout(timer);
   }, [stage, sentAt]);
   const slow = stage === 'checking' && slowFor === sentAt;

   const good = picked.filter((p) => !p.error);
   const lostPick = useLostFile(preview ? null : 'send:picked', picked.length > 0).lost;
   // A long list pushes "Send" off the screen: after picking, it comes into view.
   const sendRef = useRef<HTMLDivElement>(null);
   const many = good.length > 2 ? good.length : 0;
   useEffect(() => {
      if (many) sendRef.current?.scrollIntoView?.({ block: 'end', behavior: 'smooth' });
   }, [many]);
   const send = async () => {
      if (!link?.folder || !good.length || busy || preview) return;
      setBusy(true);
      setSending(0);
      setProblem(null);
      const result = await sendThroughLink(
         token,
         link.folder,
         good.map((p) => p.file),
         () => setSending((n) => n + 1)
      );
      setBusy(false);
      if (result === 'ok') {
         picked.forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
         setPicked([]);
         setMore(false);
         setLink({ ...link, last: { stage: 'checking', files: good.length, sent_at: new Date().toISOString() } });
         return;
      }
      if (result === 'closed') return void load();
      setProblem(
         result === 'too_many'
            ? 'That’s a lot for one day! Please add the rest tomorrow.'
            : 'That didn’t go through. Check your internet and tap Send again.'
      );
   };

   // The page has no sign-in: only that there is a question, never the question. It is on the home screen.
   const questions = stage === 'got' && !more ? (link?.last?.questions ?? 0) : 0;
   // A clear photo of the wrong thing: the real reason, not "add a clearer photo".
   const { reason = null, why = null } = link?.last ?? {};
   const wrong = stage === 'unclear' && needsDifferentPaper(reason) ? RESEND_FIX[reason ?? ''] : null;
   // What is the matter with it, in the card's own words (the languages without cards; English here, the page translates it).
   const matter = stage === 'unclear' ? whyLine(reason, why) : null;
   const says =
      !stage || more
         ? null
         : questions
           ? { ...SAYS.got, subtitle: askLine(questions) }
           : slow
             ? SAYS.got
             : wrong
               ? { ...SAYS.unclear, title: 'I need a different paper 🥺', subtitle: matter ?? wrong }
               : matter
                 ? { ...SAYS.unclear, subtitle: matter }
                 : SAYS[stage];
   // The same card as everywhere: with no sign-in only the check's reason is known, and the paper the link is for (@/lib/doorFault).
   const refused =
      !more && (stage === 'unclear' || stage === 'locked') && !otherLanguage(appLocale)
         ? linkCard(
              stage === 'locked' ? 'password_protected' : reason,
              link?.paper ?? null,
              language,
              params.get('m') === '2',
              undefined,
              why
           )
         : null;
   // After "can't read it" / "has a password" the next file is the next step, so the adding card is right there.
   const adding = !says || stage === 'unclear' || stage === 'locked';
   usePreloadFilms(READING_FILMS, phase === 'ready' && adding && !busy);
   // Too old, or we turned them down (then /documents has the kind closing words): never ask for a file it won't take.
   const closed = phase === 'ready' && link?.stage === 'expired' && adding;
   // The guide shows while adding and before any file is picked (then the files and Send take the space).
   const known = sendPageGuide(link?.paper ?? null);
   const guideOn = phase === 'ready' && !closed && adding && !picked.length && known !== null;
   const chosen = known?.kind === 'guide' ? known.guide : null;
   // ?m=2: opened from the loan form of somebody asking for more than $20.
   const two = known?.kind === 'guide' && chosen === 'history' && params.get('m') === '2';
   const guideSpec = chosen ? { ...sheetFor(chosen, language), ...(two ? { helper: TWO_MONTHS_COPY[language].sheetHelper } : {}) } : null;
   const shownKey = guideOn ? (chosen ?? known?.kind ?? null) : null;
   useEffect(() => {
      if (shownKey) track('papers_guide_shown', { surface: 'send_page', guide: shownKey });
   }, [shownKey]);
   // A known guide says its helper in the bubble; the pair card of a payslips link says nothing more.
   const heroSub = !guideOn || known?.kind === 'chooser' ? undefined : guideSpec ? guideSpec.helper : null;

   return (
      <main className="flex min-h-screen w-full justify-center bg-dv2-page px-4 py-6">
         <div className="flex w-full max-w-[440px] flex-col gap-4">
            <section className="flex flex-col gap-4 overflow-hidden rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
               {phase === 'loading' ? (
                  <p
                     // As tall as the card that comes, so the line under it does not fall.
                     className="flex min-h-[340px] items-center justify-center gap-2 py-10 text-[16px] font-semibold text-[#594d65] dark:text-[#d9cfe8]"
                     role="status"
                  >
                     <Loader2 aria-hidden="true" className="size-5 animate-spin motion-reduce:animate-none" /> One moment…
                  </p>
               ) : phase === 'offline' ? (
                  <>
                     <ConnectHero
                        image={CONNECT_HIPPOS.missed}
                        subtitle="Check your internet, then try again."
                        title="I can’t open this page"
                     />
                     <PrimaryButton onClick={() => (setPhase('loading'), void load())}>Try again</PrimaryButton>
                  </>
               ) : phase === 'missing' || closed ? (
                  <>
                     <ConnectHero
                        image={CONNECT_HIPPOS.missed}
                        subtitle="Open Moodeng to go on."
                        title={closed ? 'This link is closed' : 'This link doesn’t work'}
                     />
                     <PrimaryButton onClick={() => window.location.assign('/documents')}>Open Moodeng</PrimaryButton>
                     {/* A link cut in two by the chat: a person can send a new one. */}
                     {phase === 'missing' ? (
                        <a
                           {...messengerSupportLinkProps('send_link_broken', 'My link to send papers does not open.')}
                           className="inline-flex min-h-[44px] items-center justify-center text-[16px] font-bold text-[#5a43ea] underline underline-offset-4 dark:text-[#b4a6ff]"
                        >
                           Message us
                        </a>
                     ) : null}
                  </>
               ) : (
                  <>
                     {refused ? (
                        <DoorFault
                           card={refused}
                           language={language}
                           onSend={() => picker.open(input.current)}
                           place="send_link"
                           preview={Boolean(preview)}
                        />
                     ) : (
                        <ConnectHero
                           // With us, and nothing to do for them. With questions it is their turn, and `says` is another one.
                           film={says === SAYS.got ? <KeepFilm /> : undefined}
                           image={says?.image ?? CONNECT_HIPPOS.hello}
                           subtitle={
                              says?.subtitle ??
                              (heroSub === undefined
                                 ? 'A photo, screenshot or PDF. Like your payslip or GCash history.'
                                 : (heroSub ?? undefined))
                           }
                           title={says?.title ?? (two && guideOn ? TWO_MONTHS_COPY[language].sheetTitle : 'Add your papers here 📄')}
                        />
                     )}
                     {stage === 'checking' && !more && !slow ? (
                        <ReadingWait lang={language} note={WAIT_COPY.again[language]} since={Date.parse(sentAt) || null} />
                     ) : null}
                     {/* /documents asks about their newest paper, which is this one. */}
                     {questions ? <PrimaryButton onClick={() => window.location.assign('/documents')}>Open Moodeng</PrimaryButton> : null}
                     {adding ? (
                        <>
                           <OriginalsOnly lang={language} slim />
                           {lostPick && !picked.length ? (
                              <p
                                 className="text-[15px] font-semibold leading-[20px] text-[#8a5a00] dark:text-[#f5c542]"
                                 data-testid="lost-file"
                                 role="status"
                              >
                                 The page was loaded again. Please pick your file again.
                              </p>
                           ) : null}
                           {picked.length ? (
                              <ul className="flex flex-col gap-2">
                                 {picked.map((p) => (
                                    <li
                                       className="flex items-center gap-3 rounded-[14px] border border-[#e5ddf0] px-3 py-2 dark:border-[#3a2d4f]"
                                       key={p.key}
                                    >
                                       {p.preview ? (
                                          <img
                                             alt=""
                                             className="ph-no-capture size-11 shrink-0 rounded-[10px] object-cover"
                                             data-clarity-mask="true"
                                             src={p.preview}
                                          />
                                       ) : (
                                          <span className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-[#f3ecff] text-[#6b55f7] dark:bg-[#2a1740] dark:text-[#b4a6ff]">
                                             <FileText aria-hidden="true" className="size-5" />
                                          </span>
                                       )}
                                       <span className="min-w-0 flex-1">
                                          <span
                                             className="ph-no-capture block truncate text-[15px] font-semibold text-[#3b2f4a] dark:text-[#f5f0ff]"
                                             data-clarity-mask="true"
                                          >
                                             {p.file.name}
                                          </span>
                                          {p.error ? (
                                             <span className="block text-[13px] font-semibold text-[#c2410c] dark:text-[#ffb38a]">
                                                {p.error}
                                             </span>
                                          ) : null}
                                       </span>
                                       <button
                                          aria-label="Remove this file"
                                          className="grid size-11 shrink-0 place-items-center text-[#8a7c9c]"
                                          disabled={busy}
                                          onClick={() => remove(p.key)}
                                          type="button"
                                       >
                                          <X aria-hidden="true" className="size-5" />
                                       </button>
                                    </li>
                                 ))}
                              </ul>
                           ) : null}
                           {picked.length < MAX_FILES && !busy ? (
                              <button
                                 className="flex min-h-[64px] w-full items-center justify-center gap-2 rounded-[16px] border-2 border-dashed border-[#b9a9f5] bg-[#f8f5ff] px-4 text-[17px] font-bold text-[#6b55f7] dark:border-[#5a4a8a] dark:bg-[#1c1430] dark:text-[#b4a6ff]"
                                 disabled={busy}
                                 onClick={() => picker.open(input.current)}
                                 type="button"
                              >
                                 {picker.checking ? (
                                    <Loader2 aria-hidden="true" className="size-5 animate-spin motion-reduce:animate-none" />
                                 ) : (
                                    <ImagePlus aria-hidden="true" className="size-5" />
                                 )}
                                 {good.length ? 'Add another one' : 'Choose photos or files'}
                              </button>
                           ) : null}
                           <input
                              accept={ACCEPT}
                              hidden
                              multiple
                              onChange={(e) => {
                                 add(e.target.files);
                                 e.target.value = '';
                              }}
                              ref={input}
                              type="file"
                           />
                           <input
                              accept="image/*"
                              capture="environment"
                              hidden
                              onChange={(e) => {
                                 add(e.target.files);
                                 e.target.value = '';
                              }}
                              ref={camera}
                              type="file"
                           />
                           {(picker.blocked || preview?.blocked) && !good.length ? (
                              <SendInBrowser address={window.location.href} onCamera={() => camera.current?.click()} place="send_page" />
                           ) : null}
                           <div className="flex scroll-mb-6 flex-col gap-4 empty:hidden" ref={sendRef}>
                           {problem ? (
                              <p className="text-[15px] font-semibold text-[#c2410c] dark:text-[#ffb38a]" role="alert">
                                 {problem}
                              </p>
                           ) : null}
                           {busy ? (
                              // The same box as after it: papers into the letter box, how many are in, "no need to send again".
                              <div ref={(box) => box?.scrollIntoView?.({ block: 'nearest' })}>
                                 <ReadingWait
                                    game={false}
                                    lang={language}
                                    progress={{ done: sending, total: good.length }}
                                    stage="sending"
                                 />
                              </div>
                           ) : good.length ? (
                              <DropToSend
                                 button="Send"
                                 count={good.length}
                                 doing="Sending your papers…"
                                 label={good.length === 1 ? 'Drag your paper into the folder' : 'Drag your papers into the folder'}
                                 onGo={send}
                                 onTry={(end) => track('papers_drop', { at: 'send_link', end, files: good.length })}
                              />
                           ) : null}
                           </div>
                           {/* Under the button: nothing here is required, and the button stays on the first screen. */}
                           {guideOn ? (
                              <div className="flex flex-col gap-2" data-testid="send-guide">
                                 {two ? (
                                    <TwoMonthsBody language={language} max={MAX_FILES} paper={{ hint: '' }} />
                                 ) : guideSpec ? (
                                    <GuideBody spec={guideSpec} />
                                 ) : (
                                    <SaysVsLands
                                       language={language}
                                       pair={{ left: 'payslip', sameAccount: false }}
                                       title={words.send.wholeMonth}
                                    />
                                 )}
                              </div>
                           ) : null}
                        </>
                     ) : (
                        <GhostButton onClick={() => setMore(true)}>Add another paper</GhostButton>
                     )}
                  </>
               )}
            </section>
            <p className="px-2 text-center text-[13px] leading-[18px] text-[#8a7c9c] dark:text-[#a99cbb]">
               🔒 Only the Moodeng team sees your papers. Never type a PIN or password here.
            </p>
         </div>
      </main>
   );
}
