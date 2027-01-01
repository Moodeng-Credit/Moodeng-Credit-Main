import { useEffect, useState } from 'react';

import { CheckCircle2, Loader2 } from 'lucide-react';
import posthog from 'posthog-js';

import { chip, ChoiceChips } from '@/components/aboutYou/moneyParts';
import { NewNumberRow } from '@/components/aboutYou/ReachStep';

import { useLocalization } from '@/i18n';
import type { DealLang, DealSign } from '@/lib/firstLoanDeal';
import {
   ANSWER_COPY,
   ANSWER_DAYS,
   ANSWER_REASONS,
   type AnswerDays,
   answerLang,
   type AnswerReason,
   answerReminder,
   ANSWERS_OFF,
   type AnswerStatus,
   type AppAnswer,
   type CantPayPreview,
   type CantPaySheet,
   type ExtensionContract,
   inAnswerWindow,
   loadExtensionContract,
   loadReminderAnswerState,
   moveDayLabel,
   moveDays,
   moveDueDate,
   type MoveResult,
   moveToLabel,
   moveUsd,
   openFor,
   PAID_KINDS,
   paidDayLabel,
   type PaidKind,
   PREVIEW_CONTRACT,
   type ReminderAnswerState,
   signExtension
} from '@/lib/reminderAnswers';
import ContractSheet from '@/views/dashboard-v2/components/ContractSheet';
import { GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

// "Can't pay on time?" under the Repay button and on the dashboard's loan card (src/lib/reminderAnswers.ts): one small
// card, two text links, each opening one sheet with one purple main button. Nothing shows while the switch is off,
// outside the 3-day window, or when the state can't be read.
// Switch move_due_date: when the server offers it for this loan (state.moves), the links are "Move my due date" (pick a
// day, moved at once) and "Call me". After the last move, or with the switch off, exactly as before.
// Switch paid_extension: when the server offers it (state.paid), the sheet has two more choices under the days, a week or
// a month for a fee; with no free move, the card's first link is "Extend my due date" (the same sheet, those choices only).
// "Read and sign" opens the contract; the date moves when they sign it, never before. A late loan the team opened
// (offer.opened): "Extend my due date" is the card's button.

type Sheet = CantPaySheet | null;

export default function CantPayCard({
   loanId,
   daysToDue,
   preview,
   testAccount = false,
   onMoved,
   className = ''
}: {
   loanId: string;
   /** Whole days to the due day: 0 = today, negative = late. */
   daysToDue: number | null;
   /** users.is_test. Only a test account asks the server outside the 3-day window (test mode: any open loan). */
   testAccount?: boolean;
   preview?: CantPayPreview;
   /** After a move: the host reloads the loans, so every date on the page shows the new day. */
   onMoved?: () => void;
   className?: string;
}) {
   const { locale } = useLocalization();
   const t = ANSWER_COPY[answerLang(locale)];
   const inWindow = inAnswerWindow(daysToDue);
   // Everyone else asks only inside the window, exactly as before; a test account asks on any open loan and shows the card
   // there only when the server says test mode (anyDay).
   const ask = inWindow || testAccount;
   const [state, setState] = useState<ReminderAnswerState>(preview?.state ?? ANSWERS_OFF);
   const [sheet, setSheet] = useState<Sheet>(preview?.sheet ?? null);
   const [days, setDays] = useState<AnswerDays | null>(preview?.days ?? null);
   const [reason, setReason] = useState<AnswerReason | null>(preview?.reason ?? null);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState(false);
   // Dev preview of the open sheet: their payday picked, as a tap on the link would.
   const [pickDay, setPickDay] = useState<string | null>(
      preview?.sheet === 'move' ? (preview.state.moves?.[loanId]?.payday ?? null) : null
   );
   const [pickPaid, setPickPaid] = useState<PaidKind | null>(preview?.pickPaid ?? null);
   const [moved, setMoved] = useState<MoveResult | null>(preview?.moved ?? null);
   const [refused, setRefused] = useState(false);
   // The contract they are reading, over the sheet.
   const [contract, setContract] = useState<ExtensionContract | null>(preview?.contract ?? null);

   useEffect(() => {
      if (preview || !ask) return;
      let live = true;
      void loadReminderAnswerState().then((s) => {
         if (live) setState(s);
      });
      return () => {
         live = false;
      };
   }, [preview, ask, loanId]);

   // Off or outside the window: nothing. Except the "Moved" screen, which stays until they close it, even when the page
   // already reloaded the loan with its new date (outside the window).
   const hidden = !state.on || !(inWindow || state.anyDay === true);
   if (hidden && sheet !== 'moved') return null;
   const open = openFor(state, loanId);
   const offer = state.moves?.[loanId] ?? null;
   const paidOffer = state.paid?.[loanId] ?? null;
   // One paid choice and no free day: nothing to choose, so the sheet asks no question (openPaid picks it).
   const onlyChoice = !offer && paidOffer != null && PAID_KINDS.filter((k) => paidOffer[k]).length === 1;
   // The paid choice picked (only one the server offers now).
   const paid = pickPaid && paidOffer ? paidOffer[pickPaid] : null;
   const lang = answerLang(locale);
   const asked = (a: AppAnswer) => state.open.some((o) => o.loan_id === loanId && o.answer === a);

   const close = () => {
      if (busy) return;
      // After a move the host reloads the loans only now: the new date can be outside the card's 3-day window, and the
      // card (with this sheet) would vanish under their finger.
      if (sheet === 'moved' && !preview) onMoved?.();
      setSheet(null);
      setError(false);
      // The server said no to a move: read the state again, so the card shows what is true now.
      if (refused && !preview) void loadReminderAnswerState().then(setState);
      setRefused(false);
   };
   const openMove = () => {
      setPickDay(offer?.payday ?? null);
      setPickPaid(null);
      setReason(null);
      setRefused(false);
      setSheet('move');
   };
   // No free move on offer: the same sheet with the paid choices only. One choice = picked, two = none picked.
   const openPaid = () => {
      const kinds = PAID_KINDS.filter((k) => paidOffer?.[k]);
      setPickDay(null);
      setPickPaid(kinds.length === 1 ? kinds[0] : null);
      setReason(null);
      setRefused(false);
      setSheet('move');
   };
   // A paid choice: the contract first. Its words and numbers are the server's, read now.
   const readContract = async () => {
      if (busy || !pickPaid || !paid || !reason) return;
      setBusy(true);
      setError(false);
      const r = preview ? { contract: PREVIEW_CONTRACT } : await loadExtensionContract(loanId, pickPaid);
      setBusy(false);
      if ('contract' in r) {
         posthog.capture('extension_contract', { step: 'opened' });
         setContract(r.contract);
      } else if (r.status === 'error') {
         setError(true);
      } else {
         setRefused(true);
      }
   };
   // Signed = extended: one step on the server.
   const sign = async (name: string, signLang: DealLang): Promise<DealSign> => {
      if (!contract || !pickPaid || !paid || !reason) return { ok: false, problem: 'other' };
      const r = preview
         ? ({ status: 'extended', dueOn: paid.newDueOn, owed: contract.owed, fee: contract.fee } as const)
         : await signExtension(loanId, pickPaid, contract, reason, name, signLang);
      if (r.status === 'name') return { ok: false, problem: 'name' };
      if (r.status === 'error') return { ok: false, problem: 'other' };
      // 'changed' with the due day it showed: only an amount changed (they paid a part, or a setting). Nothing happened:
      // a refusal, and the card reads the state again on close.
      if (r.status === 'extended' || r.status === 'already' || (r.status === 'changed' && r.dueOn && r.dueOn !== contract.dueOn)) {
         // Only that it happened goes to analytics: never the day, the reason, the name or the amount.
         if (r.status !== 'changed') {
            posthog.capture('reminder_answer', { answer: 'paid_extension' });
            posthog.capture('extension_contract', { step: 'signed' });
         }
         setMoved(r);
         setSheet('moved');
         if (!preview) void loadReminderAnswerState().then(setState);
         return { ok: true };
      }
      setRefused(true);
      return { ok: true };
   };
   const move = async () => {
      if (pickPaid) return readContract();
      if (busy || !pickDay || !reason || !offer) return;
      setBusy(true);
      setError(false);
      const r: MoveResult = preview
         ? { status: 'moved', dueOn: pickDay, movesLeft: (offer?.left ?? 1) - 1, owed: offer?.owed }
         : await moveDueDate(loanId, pickDay, reason, offer.dueOn);
      setBusy(false);
      if (r.status === 'moved' || r.status === 'already' || r.status === 'changed') {
         // Only that it happened goes to analytics: never the day, the reason or the amount. 'changed' = the team moved
         // it, not them: nothing to count.
         if (r.status !== 'changed') posthog.capture('reminder_answer', { answer: 'move_date' });
         setMoved({ ...r, owed: r.owed ?? offer?.owed });
         setSheet('moved');
         if (!preview) void loadReminderAnswerState().then(setState);
      } else if (r.status === 'error') {
         setError(true);
      } else {
         // late / used up / too far / too early / closed / off: the server said no; show the old answers again.
         setRefused(true);
      }
   };
   const send = async (answer: AppAnswer) => {
      if (busy) return;
      setBusy(true);
      setError(false);
      const status: AnswerStatus = preview ? 'saved' : await answerReminder(loanId, answer, days ?? undefined, reason ?? undefined);
      setBusy(false);
      if (status === 'saved' || status === 'already') {
         // Only the kind goes to analytics, and only once it is saved: never the reason, the days or the number.
         posthog.capture('reminder_answer', { answer });
         const mine = {
            loan_id: loanId,
            answer,
            days: answer === 'more_days' ? days : null,
            reason: answer === 'more_days' ? reason : null,
            created_at: new Date().toISOString()
         };
         setState((s) => (s.open.some((o) => o.loan_id === loanId && o.answer === answer) ? s : { ...s, open: [...s.open, mine] }));
         setSheet(answer === 'more_days' ? 'sent_days' : 'sent_call');
      } else if (status === 'limit') {
         setSheet('limit');
      } else if (status === 'closed' || status === 'off') {
         setSheet(null);
         setState(ANSWERS_OFF);
      } else {
         setError(true);
      }
   };

   const link = 'min-h-[44px] text-[15px] font-bold text-[#5a3fd6] underline underline-offset-2 dark:text-[#b9a8ff]';
   // A caller marked their number wrong: "We couldn't reach your number · Add a new number" above the card. Only then is
   // reach_state() asked (switch reach_card: the row hides itself while off); nobody else makes a new call.
   const newNumber = state.numberWrong ? <NewNumberRow className="mb-3" enabled={!preview} preview={preview ? {} : undefined} /> : null;
   const card = (
      <section
         className={`rounded-[18px] border-2 border-[#ece6f7] bg-white px-4 py-3 dark:border-[#2e2638] dark:bg-[#1a1524] ${newNumber ? '' : className}`}
         data-testid="cant-pay-card"
      >
         <h3 className="text-[16px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">{paidOffer?.opened ? t.moreTime : t.title}</h3>
         {open ? (
            <p className="mt-1 text-[15px] font-semibold text-[#5b4f6b] dark:text-[#c9bedb]" data-testid="cant-pay-state">
               {open.answer === 'more_days' ? t.askedDays(open.days) : state.numberWrong ? t.askedMessage : t.askedCall}
            </p>
         ) : null}
         {offer ? (
            // "Move my due date" offered: the card's main action is the purple button (never gold: gold is for money),
            // "Call me" stays the small link under it.
            <div className="mt-3 flex flex-col items-center">
               <PrimaryButton data-testid="cant-pay-move" onClick={openMove}>
                  {t.moveMine}
               </PrimaryButton>
               {!asked('call') && state.phone ? (
                  <button className={`${link} mt-1`} onClick={() => setSheet('call')} type="button">
                     {t.callMe}
                  </button>
               ) : null}
            </div>
         ) : paidOffer?.opened ? (
            // The team opened this late loan for them: the same place and look as "Move my due date".
            <div className="mt-3 flex flex-col items-center">
               <PrimaryButton data-testid="cant-pay-extend" onClick={openPaid}>
                  {t.extendDue}
               </PrimaryButton>
               {!asked('call') && state.phone ? (
                  <button className={`${link} mt-1`} onClick={() => setSheet('call')} type="button">
                     {t.callMe}
                  </button>
               ) : null}
            </div>
         ) : (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-5">
               {/* Paid extension offered, no free move: "Extend my due date" first. Absent otherwise (the card as before). */}
               {paidOffer ? (
                  <button className={link} data-testid="cant-pay-extend" onClick={openPaid} type="button">
                     {t.extendDue}
                  </button>
               ) : null}
               {!asked('more_days') ? (
                  <button className={link} onClick={() => setSheet('days')} type="button">
                     {t.moreDays}
                  </button>
               ) : null}
               {/* No number to call: no "Call me" (the team would have nothing to dial). */}
               {!asked('call') && state.phone ? (
                  <button className={link} onClick={() => setSheet('call')} type="button">
                     {t.callMe}
                  </button>
               ) : null}
            </div>
         )}
      </section>
   );
   return (
      <>
         {/* With the row, both sit in one box that takes the card's margin: the row hiding itself leaves the card as before. */}
         {hidden ? null : newNumber ? (
            <div className={className}>
               {newNumber}
               {card}
            </div>
         ) : (
            card
         )}
         {sheet ? (
            <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#1b1430]/40" data-testid="cant-pay-sheet" onClick={close}>
               <div
                  aria-label={
                     sheet === 'call'
                        ? t.callThis
                        : sheet === 'move'
                          ? onlyChoice
                             ? t.extendDue
                             : t.whenPay
                          : sheet === 'moved'
                            ? t.moved
                            : t.title
                  }
                  aria-modal="true"
                  // The move sheets (their due day, amount, reason) are masked whole in session recordings.
                  className={`flex w-full max-w-[440px] flex-col gap-4 rounded-t-[24px] bg-white px-5 pb-8 pt-5 shadow-[0_-6px_30px_rgba(59,47,74,0.18)] dark:bg-dv2-card${sheet === 'move' || sheet === 'moved' ? ' ph-no-capture' : ''}`}
                  data-clarity-mask={sheet === 'move' || sheet === 'moved' ? 'true' : undefined}
                  data-testid={`cant-pay-${sheet}`}
                  onClick={(e) => e.stopPropagation()}
                  role="dialog"
               >
                  {sheet === 'move' && (offer || paidOffer) ? (
                     <>
                        <div>
                           <h3 className="text-[18px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">
                              {onlyChoice ? t.extendDue : t.whenPay}
                           </h3>
                           {/* "No extra fee." while a free day is the pick (always, as before, with no paid choice offered); never
                               with a paid choice picked (its own fee line shows instead). */}
                           {offer && !pickPaid && (pickDay || !paidOffer) ? (
                              <p className="text-[15px] font-semibold text-[#5b4f6b] dark:text-[#c9bedb]" data-testid="move-no-fee">
                                 {t.noFee}
                              </p>
                           ) : null}
                        </div>
                        {offer ? (
                           <div aria-label={t.whenPay} className="grid grid-cols-4 gap-2" data-testid="move-days" role="radiogroup">
                              {moveDays(offer).map((d) => (
                                 <button
                                    aria-checked={pickDay === d}
                                    className={`${chip(pickDay === d)} flex flex-col items-center justify-center !px-1`}
                                    data-testid={`move-day-${d}`}
                                    key={d}
                                    onClick={() => {
                                       setPickDay(d);
                                       setPickPaid(null);
                                    }}
                                    role="radio"
                                    type="button"
                                 >
                                    <span className="text-[13px] font-bold opacity-80">{moveDayLabel(d, lang, 'weekday')}</span>
                                    <span className="text-[18px] tabular-nums">{moveDayLabel(d, lang, 'day')}</span>
                                    {d === offer.payday ? (
                                       <span
                                          className="text-[11px] font-extrabold uppercase tracking-wide text-[#2f9e44]"
                                          data-testid="move-payday"
                                       >
                                          {t.payday}
                                       </span>
                                    ) : null}
                                 </button>
                              ))}
                           </div>
                        ) : null}
                        {paidOffer ? (
                           <div>
                              {offer ? (
                                 <p className="mb-2 text-[15px] font-bold text-[#5b4f6b] dark:text-[#c9bedb]">{t.needLonger}</p>
                              ) : null}
                              <div
                                 aria-label={t.needLonger}
                                 className={`grid gap-2 ${onlyChoice ? 'grid-cols-1' : 'grid-cols-2'}`}
                                 data-testid="paid-choices"
                                 role="radiogroup"
                              >
                                 {PAID_KINDS.map((k) => {
                                    const c = paidOffer[k];
                                    if (!c) return null;
                                    return (
                                       <button
                                          aria-checked={pickPaid === k}
                                          className={chip(pickPaid === k)}
                                          data-testid={`paid-${k}`}
                                          key={k}
                                          onClick={() => {
                                             setPickPaid(k);
                                             setPickDay(null);
                                          }}
                                          role="radio"
                                          type="button"
                                       >
                                          {k === 'week' ? t.paidWeek(moveUsd(c.fee)) : t.paidMonth(moveUsd(c.fee))}
                                       </button>
                                    );
                                 })}
                              </div>
                           </div>
                        ) : null}
                        <ChoiceChips
                           label={t.why}
                           onPick={(r) => setReason(r)}
                           options={ANSWER_REASONS.map((r) => ({ id: r, text: t.reasons[r] }))}
                           testId="move-reason"
                           value={reason}
                        />
                        {refused ? <p className="text-[14px] font-bold text-md-red-600">{t.moveRefused}</p> : null}
                        {error ? <p className="text-[14px] font-bold text-md-red-600">{t.error}</p> : null}
                        {paid && !refused ? (
                           <p className="text-[15px] font-semibold text-[#5b4f6b] dark:text-[#c9bedb]" data-testid="paid-line">
                              {t.paidLine(moveUsd(paid.fee), moveUsd(paid.owedAfter), paidDayLabel(paid.newDueOn, lang))}
                           </p>
                        ) : null}
                        {refused ? (
                           <GhostButton onClick={close}>{t.close}</GhostButton>
                        ) : (
                           <PrimaryButton
                              data-testid="move-send"
                              busy={busy}
                              disabled={!(pickDay || paid) || !reason || busy}
                              onClick={() => void move()}
                           >
                              {busy ? (
                                 <Loader2 aria-hidden="true" className="mx-auto size-5 animate-spin" />
                              ) : paid ? (
                                 t.readSign
                              ) : pickDay ? (
                                 moveToLabel(pickDay, locale)
                              ) : (
                                 t.moveMine
                              )}
                           </PrimaryButton>
                        )}
                     </>
                  ) : sheet === 'moved' && moved?.dueOn ? (
                     <>
                        <div className="flex items-center gap-3" role="status">
                           <CheckCircle2 aria-hidden="true" className="size-8 shrink-0 text-[#2f9e44]" />
                           <p className="text-[18px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]" data-testid="moved-title">
                              {moved.fee != null
                                 ? t.extended
                                 : moved.status === 'already'
                                   ? t.alreadyMoved
                                   : moved.status === 'changed'
                                     ? t.dueChanged
                                     : t.moved}
                           </p>
                        </div>
                        <div className="ph-no-capture" data-clarity-mask="true" data-testid="moved-date">
                           {moved.owed != null ? (
                              <p className="text-[15px] font-semibold text-[#5b4f6b] dark:text-[#c9bedb]">{t.payBy(moveUsd(moved.owed))}</p>
                           ) : null}
                           <p className="text-[28px] font-extrabold leading-tight text-[#3b2f4a] dark:text-[#f5f0ff]">
                              {moveDayLabel(moved.dueOn, lang)}
                           </p>
                        </div>
                        {moved.fee != null ? (
                           <p className="text-[15px] font-semibold text-[#5b4f6b] dark:text-[#c9bedb]" data-testid="paid-fee-note">
                              {t.includesFee(moveUsd(moved.fee))}
                           </p>
                        ) : null}
                        {moved.movesLeft && moved.movesLeft > 0 ? (
                           <p className="text-[15px] font-semibold text-[#5b4f6b] dark:text-[#c9bedb]" data-testid="moves-left">
                              {t.movesLeft(moved.movesLeft)}
                           </p>
                        ) : null}
                        <PrimaryButton onClick={close}>{t.ok}</PrimaryButton>
                     </>
                  ) : sheet === 'days' ? (
                     <>
                        <ChoiceChips
                           cols={3}
                           label={t.howMany}
                           onPick={(d) => setDays(d)}
                           options={ANSWER_DAYS.map((d) => ({ id: d, text: t.days(d) }))}
                           testId="cant-pay-days"
                           value={days}
                        />
                        <ChoiceChips
                           label={t.why}
                           onPick={(r) => setReason(r)}
                           options={ANSWER_REASONS.map((r) => ({ id: r, text: t.reasons[r] }))}
                           testId="cant-pay-reason"
                           value={reason}
                        />
                        {error ? <p className="text-[14px] font-bold text-md-red-600">{t.error}</p> : null}
                        <PrimaryButton busy={busy} disabled={!days || !reason || busy} onClick={() => void send('more_days')}>
                           {busy ? <Loader2 aria-hidden="true" className="mx-auto size-5 animate-spin" /> : t.send}
                        </PrimaryButton>
                     </>
                  ) : sheet === 'call' ? (
                     <>
                        {/* Their number is marked wrong: no number to confirm; the team writes to them instead. */}
                        <h3 className="text-[18px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">
                           {state.numberWrong ? t.callMe : t.callThis}
                        </h3>
                        {/* "Add a new number" (switch reach_card): the row asks reach_state() itself and hides while off. */}
                        {state.numberWrong ? (
                           <NewNumberRow enabled={!preview} preview={preview ? {} : undefined} />
                        ) : state.phone ? (
                           <p
                              className="ph-no-capture text-[24px] font-extrabold tabular-nums text-[#3b2f4a] dark:text-[#f5f0ff]"
                              data-clarity-mask="true"
                              data-testid="cant-pay-phone"
                           >
                              {state.phone}
                           </p>
                        ) : (
                           <p className="text-[15px] font-semibold text-[#5b4f6b] dark:text-[#c9bedb]">{t.noNumber}</p>
                        )}
                        {error ? <p className="text-[14px] font-bold text-md-red-600">{t.error}</p> : null}
                        <PrimaryButton busy={busy} disabled={busy} onClick={() => void send('call')}>
                           {busy ? <Loader2 aria-hidden="true" className="mx-auto size-5 animate-spin" /> : t.yesCall}
                        </PrimaryButton>
                     </>
                  ) : (
                     <>
                        <div className="flex items-center gap-3" role="status">
                           <CheckCircle2 aria-hidden="true" className="size-8 shrink-0 text-[#2f9e44]" />
                           <p className="text-[18px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">
                              {sheet === 'sent_days'
                                 ? t.sentDays
                                 : sheet === 'sent_call'
                                   ? state.numberWrong
                                      ? t.sentMessage
                                      : t.sentCall
                                   : t.limit}
                           </p>
                        </div>
                        {sheet === 'sent_call' && state.numberWrong ? (
                           <NewNumberRow enabled={!preview} preview={preview ? {} : undefined} />
                        ) : null}
                        <GhostButton onClick={close}>{t.close}</GhostButton>
                     </>
                  )}
               </div>
            </div>
         ) : null}
         {contract ? (
            <ContractSheet
               initialLang={lang}
               masked
               onClose={() => setContract(null)}
               onSign={sign}
               testId="extension-contract"
               text={contract.text}
            />
         ) : null}
      </>
   );
}
