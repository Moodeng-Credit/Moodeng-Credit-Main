import { type FocusEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import { Loader2, Plus } from 'lucide-react';
import posthog from 'posthog-js';

import '@/components/paperQuestion.css';

import { PHOTO_ACCEPT } from '@/app/documents/incomeDocUpload';
import { PickerHelp, usePickerWatch } from '@/app/screen/PickerHelp';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { otherLanguage } from '@/lib/otherLanguages';
import {
   amountAnswer,
   type AmountBox,
   type CardLanguage,
   inOrder,
   type ItemSaid,
   itemsAnswer,
   itemWordsMax,
   maySkip,
   QUESTION_COPY,
   questionCard,
   type QuestionTap,
   typedPesos
} from '@/lib/paperQuestionCard';
import { keepDates, type PaperAsk, SKIPPED_ANSWER } from '@/lib/papersStep';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

// One of our questions about a paper they sent, right where they sent it, one at a time (George, 2026-12-17: the questions only showed on
// /documents, so people who used another form never saw them). Which way of answering, and which words: @/lib/paperQuestionCard.
// Amounts and names can be in the question and the answer: never in a recording, and never in an event.

export type PaperQuestionCopy = {
   answerLabel: string;
   answerHint: string;
   answerHintFile: string;
   answerSend: string;
   addScreenshot: string;
   noScreenshot: string;
   sendFailed: string;
};
type How = 'tap' | 'number' | 'words' | 'photo' | 'skip';

const big =
   'flex min-h-[54px] w-full items-center justify-center gap-2 rounded-[16px] border-2 px-3 text-center text-[16px] font-bold leading-[20px] transition duration-100 ease-out active:scale-[0.98] disabled:opacity-50';
/** An answer. */
const answerClass = `${big} border-[#6b55f7] bg-white text-[#4b36d6] dark:bg-[#171024] dark:text-[#b4a6ff]`;
/** The banks: a dozen of them have to fit on one screen. */
const smallAnswer = answerClass.replace('min-h-[54px]', 'min-h-[48px]').replace('text-[16px]', 'text-[15px]').replace('px-3', 'px-1');
/** Just as big, and quieter: leaving it is fine. */
const leaveClass = `${big} border-[#e5ddf0] bg-white text-[#594d65] dark:border-[#3a2d4f] dark:bg-[#171024] dark:text-[#d9cfe8]`;
const field =
   'w-full rounded-[12px] border-2 border-[#e5ddf0] bg-white px-3 text-[16px] text-[#3b2f4a] placeholder:text-[#70617f] dark:border-[#3a2d4f] dark:bg-[#171024] dark:text-[#f5f0ff] dark:placeholder:text-[#b9abcc]';
/** One of a few that can be on. */
const toggleClass = (on: boolean) =>
   `min-h-[48px] rounded-[12px] border-2 px-1 text-[15px] font-bold transition-colors ${
      on
         ? 'border-[#6b55f7] bg-[#f3ecff] text-[#4b36d6] dark:bg-[#2a1f45] dark:text-[#b4a6ff]'
         : 'border-[#e5ddf0] text-[#594d65] dark:border-[#3a2d4f] dark:text-[#d9cfe8]'
   }`;
const linkClass =
   'min-h-[44px] self-center text-[14px] font-semibold text-[#6b55f7] underline underline-offset-2 disabled:opacity-50 dark:text-[#b4a6ff]';

/** The keyboard comes up a moment after the tap: then the box they type in goes to the middle of what is left. */
const intoView = (e: FocusEvent<HTMLElement>) => {
   const box = e.currentTarget;
   window.setTimeout(() => box.scrollIntoView?.({ block: 'center' }), 350);
};

const Busy = ({ size = 18 }: { size?: number }) => (
   <Loader2 aria-hidden="true" className="shrink-0 animate-spin motion-reduce:animate-none" size={size} />
);

export function PaperQuestionBox({
   ask,
   copy,
   language,
   place,
   addFiles,
   onAnswer,
   onLater,
   picture = true,
   silent = false
}: {
   ask: PaperAsk;
   copy: PaperQuestionCopy;
   language: CardLanguage;
   /** Which form this is: for the events, and the photo picker's own. */
   place: string;
   /** Where to add more files for a "can you add more?" question, when the form around it has no button for that. */
   addFiles?: { onClick: () => void; label: string };
   /** Saves one answer (words, or a screenshot). False = it did not save, so they can try again. */
   onAnswer: (questionId: string, answer: string | File) => Promise<boolean>;
   /** This page can go on without the answers. */
   onLater?: () => void;
   /** The page has its own Moodeng right above. */
   picture?: boolean;
   /** A preview: no events. */
   silent?: boolean;
}) {
   const factId = useId();
   const own = QUESTION_COPY[language] ?? QUESTION_COPY.en;
   const locale = useOptionalLocalization()?.locale;
   const card = questionCard(ask, language, language !== 'en' || otherLanguage(locale) === null);
   const key = `${ask.doc}:${card?.question.id}`;
   const firstKey = useRef(key);
   const [text, setText] = useState('');
   const [typed, setTyped] = useState<Partial<Record<AmountBox['id'], string>>>({});
   const [every, setEvery] = useState<string | null>(null);
   const [items, setItems] = useState<ItemSaid[]>([]);
   /** They want to say it in their own words. */
   const [writing, setWriting] = useState(false);
   const [busy, setBusy] = useState<string | null>(null);
   const [failed, setFailed] = useState(false);
   const input = useRef<HTMLInputElement>(null);
   const camera = useRef<HTMLInputElement>(null);
   const box = useRef<HTMLTextAreaElement>(null);
   const title = useRef<HTMLHeadingElement>(null);
   const picker = usePickerWatch();
   const alive = useRef(true);
   useEffect(() => {
      alive.current = true;
      return () => {
         alive.current = false;
      };
   }, []);
   // The next question starts empty, and a screen reader starts at it.
   useEffect(() => {
      setText('');
      setTyped({});
      setEvery(null);
      setItems([]);
      setWriting(false);
      setFailed(false);
      if (firstKey.current !== key) title.current?.focus({ preventScroll: true });
   }, [key]);
   useEffect(() => {
      if (writing) box.current?.focus();
   }, [writing]);
   const shown = useRef('');
   useEffect(() => {
      if (!card || silent || shown.current === ask.doc) return;
      shown.current = ask.doc;
      posthog.capture('paper_questions_shown', { place, open: ask.open.length, about: card.about, way: card.way, n: card.n, of: card.of });
   });
   if (!card) return null;

   const send = async (id: string, how: How, answer: string | File) => {
      if (busy !== null || (typeof answer === 'string' && !answer.trim())) return;
      setBusy(id);
      setFailed(false);
      const ok = await onAnswer(card.question.id, typeof answer === 'string' ? answer.trim() : answer).catch(() => false);
      if (!silent)
         posthog.capture('paper_questions_answer', { place, about: card.about, how, photo: how === 'photo', n: card.n, of: card.of, ok });
      if (!alive.current) return;
      setBusy(null);
      setFailed(!ok);
   };
   const onFile = (list: FileList | null) => {
      const file = list?.[0];
      picker.setBlocked(false);
      if (file) void send('photo', 'photo', file);
   };
   const tapped = (t: QuestionTap, className = answerClass) => (
      <button
         aria-busy={busy === t.id || undefined}
         className={className}
         data-testid={`paper-answer-${t.id}`}
         disabled={busy !== null}
         key={t.id}
         onClick={() => void send(t.id, 'tap', t.say)}
         type="button"
      >
         {busy === t.id ? <Busy /> : null}
         {t.label}
      </button>
   );
   const sendButton = (ready: boolean, onClick: () => void) => (
      <PrimaryButton busy={busy === 'send'} disabled={!ready || busy !== null} onClick={onClick} type="button">
         {copy.answerSend}
      </PrimaryButton>
   );
   const many = card.way === 'choice' && card.taps.length > 6;
   const words = card.way === 'words' || writing;
   const quick = 'quick' in card && !writing ? card.quick : null;
   const amount =
      card.way === 'amount'
         ? amountAnswer(card, typed, every, language)
         : card.way === 'items'
           ? itemsAnswer(card.items, items, language)
           : null;
   const onItemKey = (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== 'Enter') return;
      if (amount !== null) return void send('send', 'number', amount);
      const boxes = [...(e.currentTarget.closest('ul')?.querySelectorAll('input') ?? [])];
      boxes[boxes.indexOf(e.currentTarget) + 1]?.focus();
   };
   const sayItem = (i: number, more: ItemSaid) =>
      setItems((now) => {
         const next = [...now];
         next[i] = { ...now[i], ...more };
         return next;
      });
   // Sent twice instead of answered: said once, above the first question.
   const mustAnswer = inOrder(ask.open).filter((q) => !maySkip(q)).length;
   const again = ask.again && firstKey.current === key && !card.skip ? own.again(mustAnswer) : null;

   return (
      <>
         <div
            className="pq-card ph-no-capture flex flex-col gap-3 py-1"
            data-clarity-mask="true"
            data-first={firstKey.current === key || undefined}
            data-i18n-skip={language === 'en' ? undefined : true}
            data-testid="paper-question"
            data-way={card.way}
            key={key}
         >
            {again ? (
               <p
                  className="text-pretty text-[16px] font-semibold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]"
                  data-testid="paper-question-again"
               >
                  {again}
               </p>
            ) : null}
            {/* The server's words are in their own language: never half-translated in place. */}
            {card.fact ? (
               <p
                  className="text-pretty break-words text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]"
                  data-i18n-skip
                  data-testid="paper-question-fact"
                  id={factId}
               >
                  {keepDates(card.fact)}
               </p>
            ) : null}
            <div className="flex items-center gap-3">
               {picture ? (
                  <img
                     alt=""
                     className="size-20 shrink-0 select-none object-contain"
                     decoding="async"
                     draggable={false}
                     height={80}
                     src={card.picture}
                     width={80}
                  />
               ) : null}
               <div className="min-w-0 flex-1">
                  <h3
                     // A screen reader starts here at the next question: what we saw is read with it.
                     aria-describedby={card.fact ? factId : undefined}
                     className="text-pretty break-words text-[18px] font-bold leading-[22px] tracking-[-0.01em] text-[#3b2f4a] outline-none dark:text-[#f5f0ff]"
                     data-i18n-skip
                     ref={title}
                     tabIndex={-1}
                  >
                     {keepDates(card.title)}
                  </h3>
                  {card.of > 1 ? (
                     <p
                        className="mt-1 text-[14px] font-semibold leading-[18px] text-[#6b55f7] dark:text-[#b4a6ff]"
                        data-testid="paper-question-count"
                     >
                        {own.of(card.n, card.of)}
                     </p>
                  ) : null}
               </div>
            </div>
            {card.help ? (
               <p className="text-pretty break-words text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]" data-i18n-skip>
                  {keepDates(card.help)}
               </p>
            ) : null}

            {card.way === 'yes_no' ? (
               <div aria-label={card.title} className="grid grid-cols-2 gap-2" role="group">
                  {card.taps.map((t) => tapped(t))}
               </div>
            ) : null}

            {card.way === 'choice' && !writing ? (
               <div
                  aria-label={card.title}
                  // As many beside each other as the words have room for: measured in the text's own size, so big text gets fewer.
                  className={`grid gap-2 ${many ? 'grid-cols-[repeat(auto-fill,minmax(5.7em,1fr))] text-[15px]' : 'grid-cols-[repeat(auto-fill,minmax(7em,1fr))] text-[16px]'}`}
                  role="group"
               >
                  {card.taps.map((t) => tapped(t, many ? smallAnswer : answerClass))}
                  <button
                     className={many ? smallAnswer : `${answerClass} ${card.taps.length % 2 ? '' : 'col-span-full'}`}
                     data-testid="paper-answer-other"
                     disabled={busy !== null}
                     onClick={() => setWriting(true)}
                     type="button"
                  >
                     {card.other}
                  </button>
               </div>
            ) : null}

            {card.way === 'amount' && !writing ? (
               <>
                  <div
                     className={
                        card.boxes.length > 1 ? 'grid grid-cols-[repeat(auto-fit,minmax(7.4em,1fr))] items-end gap-2 text-[14px]' : ''
                     }
                  >
                     {card.boxes.map((b) => (
                        <label
                           className="flex flex-col gap-1 text-[14px] font-semibold leading-[18px] text-[#3b2f4a] dark:text-[#f5f0ff]"
                           key={b.id}
                        >
                           {b.label}
                           <span className="relative block">
                              <span
                                 aria-hidden="true"
                                 className="absolute inset-y-0 left-3 grid place-items-center text-[18px] font-bold text-[#594d65] dark:text-[#d9cfe8]"
                              >
                                 ₱
                              </span>
                              <input
                                 aria-label={b.label ?? own.amount}
                                 autoComplete="off"
                                 className={`${field} min-h-[54px] !pl-8 !text-[18px] font-bold tabular-nums`}
                                 data-ph-mask="true"
                                 data-testid={`paper-amount-${b.id}`}
                                 disabled={busy !== null}
                                 // The keyboard can lie over "Send answer": its own key sends too.
                                 enterKeyHint="send"
                                 inputMode="numeric"
                                 onFocus={intoView}
                                 onKeyDown={(e) => {
                                    if (e.key === 'Enter' && amount !== null) void send('send', 'number', amount);
                                 }}
                                 onChange={(e) => setTyped((now) => ({ ...now, [b.id]: typedPesos(e.target.value) }))}
                                 type="text"
                                 value={typed[b.id] ?? ''}
                              />
                           </span>
                        </label>
                     ))}
                  </div>
                  {card.every.length ? (
                     <div
                        aria-label={own.often}
                        className="grid grid-cols-[repeat(auto-fit,minmax(5.6em,1fr))] gap-2 text-[15px]"
                        role="radiogroup"
                     >
                        {card.every.map((e) => (
                           <button
                              aria-checked={every === e.id}
                              className={toggleClass(every === e.id)}
                              data-testid={`paper-every-${e.id}`}
                              disabled={busy !== null}
                              key={e.id}
                              onClick={() => setEvery(e.id)}
                              role="radio"
                              type="button"
                           >
                              {e.label}
                           </button>
                        ))}
                     </div>
                  ) : null}
                  {sendButton(amount !== null, () => amount && void send('send', 'number', amount))}
               </>
            ) : null}

            {card.way === 'items' && !writing ? (
               <>
                  <ul className="flex flex-col gap-4">
                     {card.items.map((item, i) => {
                        const said = items[i] ?? {};
                        const owes = item.want === 'left' || said.is === 'loan';
                        return (
                           <li className="flex flex-col gap-2" data-testid={`paper-item-${i}`} key={`${i}-${item.label}`}>
                              {card.items.length > 1 ? (
                                 <p className="flex items-baseline justify-between gap-3 text-[16px] font-semibold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]">
                                    <span className="min-w-0 break-words" data-i18n-skip>
                                       {item.label}
                                    </span>
                                    <span className="shrink-0 text-[14px] tabular-nums text-[#594d65] dark:text-[#d9cfe8]" data-i18n-skip>
                                       {`₱${item.amount.toLocaleString('en-US')}`}
                                    </span>
                                 </p>
                              ) : null}
                              {item.want === 'what' ? (
                                 <div
                                    aria-label={item.label}
                                    className="grid grid-cols-[repeat(auto-fit,minmax(7em,1fr))] gap-2 text-[16px]"
                                    role="radiogroup"
                                 >
                                    {(['loan', 'other'] as const).map((is) => (
                                       <button
                                          aria-checked={said.is === is}
                                          className={toggleClass(said.is === is)}
                                          data-testid={`paper-item-${i}-${is}`}
                                          disabled={busy !== null}
                                          key={is}
                                          onClick={() => sayItem(i, { is })}
                                          role="radio"
                                          type="button"
                                       >
                                          {is === 'loan' ? own.loan : own.notLoan}
                                       </button>
                                    ))}
                                 </div>
                              ) : null}
                              {owes && item.want === 'what' ? (
                                 <p className="text-[14px] font-semibold leading-[18px] text-[#3b2f4a] dark:text-[#f5f0ff]">{own.left}</p>
                              ) : null}
                              {owes ? (
                                 <div className="grid grid-cols-[repeat(auto-fit,minmax(7em,1fr))] gap-2 text-[16px]">
                                    <span className="relative block">
                                       <span
                                          aria-hidden="true"
                                          className="absolute inset-y-0 left-3 grid place-items-center text-[18px] font-bold text-[#594d65] dark:text-[#d9cfe8]"
                                       >
                                          ₱
                                       </span>
                                       <input
                                          aria-label={`${item.label}: ${own.left}`}
                                          autoComplete="off"
                                          className={`${field} min-h-[54px] !pl-8 !text-[18px] font-bold tabular-nums`}
                                          data-ph-mask="true"
                                          data-testid={`paper-item-${i}-left`}
                                          disabled={busy !== null}
                                          // The keyboard's own key: the next box, and with all of them filled it sends.
                                          enterKeyHint={amount === null ? 'next' : 'send'}
                                          inputMode="numeric"
                                          onFocus={intoView}
                                          onKeyDown={onItemKey}
                                          onChange={(e) => sayItem(i, { left: typedPesos(e.target.value), paid: false })}
                                          type="text"
                                          value={said.left ?? ''}
                                       />
                                    </span>
                                    <button
                                       aria-pressed={said.paid === true}
                                       className={`${toggleClass(said.paid === true)} !px-4`}
                                       data-testid={`paper-item-${i}-paid`}
                                       disabled={busy !== null}
                                       onClick={() => sayItem(i, { paid: !said.paid, left: '' })}
                                       type="button"
                                    >
                                       {own.paid}
                                    </button>
                                 </div>
                              ) : null}
                              {item.want === 'what' && said.is === 'other' ? (
                                 <input
                                    aria-label={`${item.label}: ${own.what}`}
                                    autoComplete="off"
                                    className={`${field} min-h-[54px]`}
                                    data-ph-mask="true"
                                    data-testid={`paper-item-${i}-what`}
                                    disabled={busy !== null}
                                    enterKeyHint={amount === null ? 'next' : 'send'}
                                    maxLength={itemWordsMax(card.items.length)}
                                    onFocus={intoView}
                                    onKeyDown={onItemKey}
                                    onChange={(e) => sayItem(i, { what: e.target.value })}
                                    placeholder={own.what}
                                    type="text"
                                    value={said.what ?? ''}
                                 />
                              ) : null}
                           </li>
                        );
                     })}
                  </ul>
                  {sendButton(amount !== null, () => amount && void send('send', 'number', amount))}
               </>
            ) : null}

            {card.way === 'photo' ? (
               <>
                  <PrimaryButton
                     busy={busy === 'photo'}
                     className="flex items-center justify-center gap-2"
                     disabled={busy !== null}
                     onClick={() => picker.open(input.current)}
                     type="button"
                  >
                     {busy === 'photo' || picker.checking ? <Busy /> : <Plus aria-hidden="true" size={18} strokeWidth={2.5} />}
                     {copy.addScreenshot}
                  </PrimaryButton>
                  {[input, camera].map((ref, i) => (
                     <input
                        accept={i ? 'image/*' : PHOTO_ACCEPT}
                        capture={i ? 'environment' : undefined}
                        data-testid={i ? undefined : 'paper-question-photo'}
                        hidden
                        key={i ? 'camera' : 'photos'}
                        onChange={(e) => {
                           onFile(e.target.files);
                           e.target.value = '';
                        }}
                        ref={ref}
                        type="file"
                     />
                  ))}
                  {card.skip ? null : tapped({ id: 'none', label: copy.noScreenshot, say: copy.noScreenshot }, leaveClass)}
               </>
            ) : null}

            {words ? (
               <>
                  {card.way === 'words' && card.files && addFiles ? (
                     <button className={answerClass} disabled={busy !== null} onClick={addFiles.onClick} type="button">
                        <Plus aria-hidden="true" size={18} strokeWidth={2.5} /> {addFiles.label}
                     </button>
                  ) : null}
                  <textarea
                     aria-label={copy.answerLabel}
                     className={`${field} min-h-[64px] resize-none py-2 leading-[21px]`}
                     data-ph-mask="true"
                     disabled={busy !== null}
                     maxLength={500}
                     onChange={(e) => setText(e.target.value)}
                     onFocus={intoView}
                     placeholder={
                        card.way === 'words' && card.files
                           ? copy.answerHintFile
                           : ((card.way === 'choice' ? card.hint : null) ?? copy.answerHint)
                     }
                     ref={box}
                     rows={2}
                     value={text}
                  />
                  {sendButton(Boolean(text.trim()), () => void send('send', 'words', text))}
               </>
            ) : null}

            {quick ? tapped(quick, leaveClass) : null}
            {card.skip ? (
               <button
                  aria-busy={busy === 'skip' || undefined}
                  className={leaveClass}
                  data-testid="paper-question-skip"
                  disabled={busy !== null}
                  onClick={() => void send('skip', 'skip', SKIPPED_ANSWER)}
                  type="button"
               >
                  {busy === 'skip' ? <Busy /> : null}
                  {own.skip}
               </button>
            ) : null}
            {(card.way === 'amount' || card.way === 'items') && !writing ? (
               <button
                  className={`${linkClass} -my-2`}
                  data-testid="paper-answer-words"
                  disabled={busy !== null}
                  onClick={() => setWriting(true)}
                  type="button"
               >
                  {own.inWords}
               </button>
            ) : null}
            {onLater && !card.skip ? (
               <button
                  className={`${linkClass} -my-2`}
                  data-testid="paper-question-later"
                  disabled={busy !== null}
                  onClick={onLater}
                  type="button"
               >
                  {own.later}
               </button>
            ) : null}
            {failed ? (
               <p className="text-[14px] font-semibold text-[#c0392b] dark:text-[#ff9b8f]" role="alert">
                  {copy.sendFailed}
               </p>
            ) : null}
         </div>
         {/* Outside the card: this box is written in English and the page translates it. The card's own words are not to be touched. */}
         {picker.blocked ? <PickerHelp onCamera={() => camera.current?.click()} place={place} secondaryCamera /> : null}
      </>
   );
}
