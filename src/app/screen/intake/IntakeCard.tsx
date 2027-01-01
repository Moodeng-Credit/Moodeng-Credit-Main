// Income questions: one card's body. The card list and every rule live in src/lib/intake/cards.ts; this only
// draws the answer controls for a card's kind and hands the value back. One-tap answers go on by
// themselves (after a short highlight, IntakeFlow); answers that open more fields fold into a
// "picked · Change" line and wait for Next.
import { type ComponentType, useEffect, useRef, useState } from 'react';

import { OriginalsOnly } from '@/components/OriginalsOnly';
import RentHow from '@/components/aboutYou/RentHow';
import { useRentHow } from '@/components/aboutYou/useRentHow';
import FamilyPick from '@/app/screen/intake/FamilyPick';
import GuideSheet from '@/components/papersGuide/GuideSheet';
import GuideStrip from '@/components/papersGuide/GuideStrip';
import { usePreloadFilms } from '@/components/waiting/filmLoad';
import ReadingWait, { type WaitInfo } from '@/components/waiting/ReadingWait';
import { READING_FILMS } from '@/components/waiting/waitFilms';

import { AppsCard } from '@/app/screen/intake/AppsBits';
import { BizAskCard, BizPhotoCard } from '@/app/screen/intake/BusinessBits';
import { EVIDENCE, PROOF_COPY, UI, wholeSentences } from '@/app/screen/intake/copy';
import { boldText, GscoreCard, type GscoreStep, HowToSteps, LANDS_ICONS, SeenRecap } from '@/app/screen/intake/EvidenceBits';
import { Chips, Fold, GscoreBox, NextButton, OptionList, PesoBox, ShortText } from '@/app/screen/intake/IntakeInputs';
import type { RecorderProps } from '@/app/screen/intake/InterviewFlow';
import type { AppsOs, AppsStep } from '@/lib/intake/apps';
import { bizAskFor, bizPhotoFor, type BizSlotCard, isBizPhotoCard } from '@/lib/intake/business';
import {
   appWhyOptions,
   backupOptions,
   cardById,
   type CardId,
   fullList,
   type IntakeAnswers,
   type IntakeRead,
   type IntakeReads,
   isRentHome,
   type Lang,
   MAX_FILES,
   OPTIONS,
   paybackOptions,
   richAppCard,
   type UploadValue
} from '@/lib/intake/cards';
import type { SeenFacts } from '@/lib/intake/evidence';
import { cardIcons } from '@/lib/intake/icons';
import { photoNumberOf } from '@/lib/intake/variety';
import { firstShots, type GuideKey, guideWords, sheetFor, signupProofGuide } from '@/lib/papersGuide';
import type { HowToStep } from '@/lib/statement/howto';
import { GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

import PayAnswerAccount from '@/components/aboutYou/PayAnswerAccount';
import { usePayAnswerCard } from '@/lib/payAnswerAccount';
import { familyBand, type FamilySize } from '../../../../supabase/functions/_shared/familyChange';

export type UploadState = 'idle' | 'uploading' | 'checking' | 'done' | 'error';
type Props = {
   card: CardId;
   answers: IntakeAnswers;
   lang: Lang;
   /** Save this answer; auto = a one-tap answer (go on after the highlight), else Next was tapped. */
   onCommit: (value: unknown, auto: boolean) => void;
   onUpload: (files: File[]) => void;
   onSkipUpload: () => void;
   /** Spec 3.8 "It's in another account": upload one more proof (read, then the card's answer is saved). */
   onUploadExtra?: (files: File[]) => void;
   uploadState: UploadState;
   uploadError: string | null;
   /** While it is sent and read: files that arrived, and since when. */
   uploadWait?: WaitInfo;
   /** Proof required (switch proof_required): the skip link becomes "send it on Messenger" (never a skip). */
   skipLabel?: string;
   /** Proof required: one short line under the button (e.g. "Your GCash history also counts as proof."). */
   uploadNote?: string;
   /**
    * A payslip just read (server intakeRead.ts payslipCard): the halves received by their dates and the half still
    * to send. With `need` the main button adds that payslip to this one.
    */
   payHalves?: IntakeRead['pay_halves'] | null;
   /** Add files to this card's files (read again together), for the half still to send. */
   onAddMore?: (files: File[]) => void;
   /** EVIDENCE (switch evidence_signup): the new cards' parts. Absent = today's card, exactly. */
   evidence?: EvidenceParts;
   /** The rules stamped on the pre-screening (FULL LIST: hours a day, the GScore). Absent = as without the full list. */
   reads?: IntakeReads;
   /** The card pictures are on (switch intake_pictures): a small clay icon before each answer too. Absent = words only. */
   pictures?: boolean;
   /** What they typed on a card and did not send, by card: held by the flow, so Back loses nothing. */
   drafts?: Pick<Map<CardId, unknown>, 'get' | 'set'>;
   /** Who lives on her money, from "About you" (src/lib/earlierAnswers.ts), for "Who do you support?". undefined = still being looked up. */
   family?: FamilySize | null;
   /** She said it is right, or changed it. */
   onFamily?: (f: FamilySize) => void;
};

export type EvidenceParts = {
   /** The proof card's exact action: the app's steps, one button that repeats it, one small link (null = today's body). */
   exact?: { steps: readonly HowToStep[]; bullets: readonly string[]; button: string; link: string; onLink: () => void } | null;
   /**
    * The proof card's "Here is what I see", once a usable read is in (null = today's "Got it"). onWrong: true = pick a
    * file again; false = the tries are used up and the card has moved on.
    */
   seen?: { facts: SeenFacts; onOk: () => void; onWrong: () => boolean } | null;
   /** F-HALF: the "send the other half" payslip step in the spec's words (when both halves are named by their dates). */
   half?: boolean;
   /** EVIDENCE variety: the speech bubble already says the F-HALF line, so the card does not repeat it below. */
   halfInBubble?: boolean;
   /** S-GSCORE: a screenshot (or photo) picked; "Okay, in the call". */
   onGscoreFiles?: (files: File[]) => void;
   onGscoreCall?: () => void;
   /** S-GSCORE: the step on screen, held by the flow so the speech bubble says that step's line. */
   gscoreStep?: GscoreStep;
   onGscoreStep?: (step: GscoreStep) => void;
   /** EVIDENCE business branch (switch evidence_business): a business photo picked; its small link ("I can't"). */
   onBizFiles?: (card: BizSlotCard, files: File[]) => void;
   /** The page's own recorder, for the business "Something else" video. */
   Recorder?: ComponentType<RecorderProps>;
   onBizSkip?: (card: BizSlotCard, why: 'skip' | 'cant') => void;
   /** EVIDENCE apps recording (switch evidence_apps_recording): the recording card, its step, and what each step sends. */
   apps?: {
      os: AppsOs;
      step: AppsStep;
      onStep: (step: AppsStep) => void;
      onRecording: (files: File[]) => void;
      onShots: (files: File[]) => void;
      onCall: () => void;
   };
};

const DOC_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

/**
 * The proof card's step on screen: 'seen' = "Here is what I see" (a usable read is in, no other half to send), 'half' =
 * the other payslip half to send, else null. The card draws it; IntakeFlow gives the speech bubble the same step's line.
 */
export const proofStepOf = (p: {
   value: UploadValue | undefined;
   uploadState: UploadState;
   payHalves: IntakeRead['pay_halves'] | null | undefined;
   seen: EvidenceParts['seen'];
}): 'seen' | 'half' | null => {
   const busy = p.uploadState === 'uploading' || p.uploadState === 'checking';
   // Files already sent count, also right after one more that did not go through.
   const have = p.uploadState === 'done' || Boolean(p.value?.files?.length);
   const h = p.payHalves;
   const need = h && !h.full && h.need != null && (p.value?.files?.length ?? 0) < MAX_FILES.proof ? h.need : null;
   if (!have || busy) return null;
   if (need != null) return 'half';
   // One more file did not go through: never "is this right?" again about the paper they may just have called wrong.
   return p.seen && p.uploadState !== 'error' ? 'seen' : null;
};

/** FULL LIST: set or clear the GScore on an answer (undefined = not answered yet: the key goes, so Next waits). */
const withGscore = <T extends object>(v: T, g: number | null | undefined): T & { gscore?: number | null } => {
   const out: T & { gscore?: number | null } = { ...v };
   if (g === undefined) delete out.gscore;
   else out.gscore = g;
   return out;
};

/**
 * A line that ends in the payslip dates the AI read ("Got your payslip: Nov 1–15"). In a language the page translates, the
 * words and the dates are two pieces of text, so the words can be translated whatever the dates are.
 */
const endValue = (text: string, value: string) =>
   value && wholeSentences() && text.endsWith(value) ? (
      <>
         {text.slice(0, -value.length)}
         {value}
      </>
   ) : (
      text
   );

/** What a card with more than one field still waits for: that field's own label, or null. Exported for tests. */
// eslint-disable-next-line react-refresh/only-export-components -- a pure helper of this card
export const missingOn = (card: CardId, draft: unknown, answers: IntakeAnswers, full: boolean): { en: string; fil: string } | null => {
   const v = (draft && typeof draft === 'object' ? draft : {}) as Record<string, unknown>;
   const peso = (n: unknown) => typeof n === 'number' && n > 0;
   const list = (x: unknown) => Array.isArray(x) && x.length > 0;
   const first = (...rows: Array<[boolean, { en: string; fil: string }]>) => rows.find(([given]) => !given)?.[1] ?? null;
   const gscore: [boolean, { en: string; fil: string }] = [!full || v.gscore !== undefined, { en: 'GScore', fil: 'GScore' }];
   switch (card) {
      case 'worktime':
         return first([Boolean(v.type), UI.pickOne], [Boolean(v.days), UI.daysAWeek], [!full || Boolean(v.hours), UI.hoursADay]);
      case 'sales':
         return first([peso(draft), UI.salesMonth]);
      case 'side':
         return first([list(v.from), UI.fromWhat], [peso(v.amount), UI.aboutMonth]);
      case 'rent':
         return first([peso(v.amount), v.mode === 'share' ? UI.rentPart : UI.rentMonth]);
      case 'bills':
         return first([peso(v.amount), UI.billsMonth]);
      case 'billsby':
         return UI.who;
      case 'late':
         return first([peso(v.amount), UI.lateHowMuch]);
      case 'debts':
         return first([list(v.who), UI.whoOwe], [peso(v.monthly), UI.payMonth], [Boolean(v.late), UI.anyLate]);
      case 'mismatch':
      case 'mismatch2':
         return first([peso(v.kept), UI.keptMonth]);
      case 'appdebt':
         return first([peso(v.total), UI.appTotal], [Boolean(v.why), richAppCard(answers) ? UI.appWhyRich : UI.appWhy], gscore);
      case 'apphist':
         return first([Boolean(v.why), UI.appNowWhy], gscore);
      case 'purpose':
         return v.v === 'health' ? UI.forWho : UI.whatFor;
      default:
         return null;
   }
};

export default function IntakeCard({
   card,
   answers,
   lang,
   onCommit,
   onUpload,
   onSkipUpload,
   onUploadExtra,
   uploadState,
   uploadError,
   uploadWait,
   skipLabel,
   uploadNote,
   payHalves,
   onAddMore,
   evidence,
   reads,
   pictures,
   drafts,
   family,
   onFamily
}: Props) {
   const def = cardById(card)!;
   // The working value of this card (saved on Next or on a one-tap pick).
   const [draft, setDraft] = useState<unknown>(() => drafts?.get(card) ?? answers[card]);
   // Typed and not sent yet: still there when they come back to this card (Back used to empty it).
   useEffect(() => {
      if (draft !== undefined && draft !== answers[card]) drafts?.set(card, draft);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- what they typed, not the answer it came from
   }, [draft]);
   const [folded, setFolded] = useState(true);
   const fileRef = useRef<HTMLInputElement>(null);
   /** They picked more than this card holds: how many it holds (0 = no). */
   const [tooMany, setTooMany] = useState(0);
   // The papers guide's example sheet over the card (proof / GCash card), or null.
   const [guideSheet, setGuideSheet] = useState<Exclude<GuideKey, 'lands'> | null>(null);
   // The picker adds to this card's files (the other cut-off) instead of replacing them.
   const adding = useRef(false);
   const ok = def.valid(draft, answers, reads);
   // The cards with files: the pictures of the wait come while they pick (never beside the send itself).
   const asksFiles = def.kind === 'upload' || (Boolean(onUploadExtra) && (draft as { v?: string } | null)?.v === 'other_account');
   // "It's in another account": which one (switch pay_answer_rule).
   const namesAccount = usePayAnswerCard(card === 'mismatch' && (draft as { v?: string } | null)?.v === 'other_account');
   usePreloadFilms(READING_FILMS, asksFiles && uploadState !== 'uploading' && uploadState !== 'checking');
   const waitRow = (
      <ReadingWait
         lang={lang}
         progress={uploadWait?.progress}
         since={uploadWait?.since}
         stage={uploadState === 'uploading' ? 'sending' : 'reading'}
      />
   );
   // FULL LIST (rules.full_list stamped at the start): a few cards ask a little more.
   const full = fullList(reads);
   const set = (v: unknown) => setDraft(v);
   // An answer that opens more fields: keep it and fold the options away.
   const openWith = (v: unknown) => {
      setDraft(v);
      setFolded(true);
   };
   const pick = (v: unknown) => {
      setDraft(v);
      onCommit(v, true);
   };
   const next = () => ok && onCommit(draft, false);
   const missing = missingOn(card, draft, answers, full);
   // "How do you pay it?" under the rent amount: asked once when the rent card opens.
   const rentNow = (card === 'rent' ? (draft ?? {}) : {}) as { mode?: string; amount?: number | null };
   const rentAmountIn = (rentNow.mode === 'pay' || rentNow.mode === 'share') && Boolean(rentNow.amount);
   const rentHow = useRentHow(card === 'rent', rentAmountIn);
   const label = (list: readonly { id: string; label: { en: string; fil: string } }[], id: unknown) =>
      list.find((o) => o.id === id)?.label[lang] ?? '';

   // EVIDENCE: S-GSCORE has its own body (the screenshot, then the fallbacks).
   if (card === 'gscore' && evidence?.onGscoreFiles && evidence.onGscoreCall)
      return (
         <GscoreCard
            lang={lang}
            onCall={evidence.onGscoreCall}
            onFiles={evidence.onGscoreFiles}
            onStep={evidence.onGscoreStep}
            step={evidence.gscoreStep}
            uploadError={uploadError}
            uploadState={uploadState}
            uploadWait={uploadWait}
         />
      );

   // EVIDENCE apps recording: "Record your phone screen", then its fallbacks.
   if (card === 'apps' && evidence?.apps)
      return (
         <AppsCard
            lang={lang}
            onCall={evidence.apps.onCall}
            onRecording={evidence.apps.onRecording}
            onShots={evidence.apps.onShots}
            onStep={evidence.apps.onStep}
            os={evidence.apps.os}
            step={evidence.apps.step}
            uploadError={uploadError}
            uploadState={uploadState}
            uploadWait={uploadWait}
         />
      );

   // EVIDENCE business branch: a photo card and a question card, from the table for their kind of business.
   if (isBizPhotoCard(card) && evidence?.onBizFiles && evidence.onBizSkip) {
      const photo = bizPhotoFor(card, answers.biztype);
      const { onBizFiles, onBizSkip } = evidence;
      if (photo)
         return (
            <BizPhotoCard
               key={`${card}-${photo.id}`}
               lang={lang}
               number={photoNumberOf(card, answers)}
               onFiles={(files) => onBizFiles(card, files)}
               onSkip={(why) => onBizSkip(card, why)}
               photo={photo}
               Recorder={evidence.Recorder}
               uploadError={uploadError}
               uploadState={uploadState}
               uploadWait={uploadWait}
            />
         );
   }
   if (card === 'bizq0' || card === 'bizq1') {
      const ask = bizAskFor(card, answers.biztype);
      if (ask)
         return (
            <BizAskCard
               ask={ask}
               key={`${card}-${ask.id}`}
               lang={lang}
               onAnswer={(v, auto) => onCommit({ type: answers.biztype, ...v }, auto)}
               value={answers[card]?.type === answers.biztype ? answers[card] : null}
            />
         );
   }

   if (def.kind === 'upload') {
      const which = (answers.work === 'job' || answers.work === 'sell' || answers.work === 'family' ? answers.work : 'sell') as
         | 'job'
         | 'sell'
         | 'family';
      const proof = PROOF_COPY[which];
      const value = answers[card] as UploadValue | undefined;
      const busy = uploadState === 'uploading' || uploadState === 'checking';
      // Files already sent stay on the card, also right after one more that did not go through (never the skip link then).
      const have = uploadState === 'done' || Boolean(value?.files?.length);
      // A payslip: the halves that came, and the one still to send (asked only while the card has room for it).
      const halves = card === 'proof' ? payHalves : null;
      const need = halves && !halves.full && halves.need != null && (value?.files?.length ?? 0) < MAX_FILES.proof ? halves.need : null;
      // EVIDENCE: the exact action (proof card) and the read recap; both absent with the switch off.
      const exact = card === 'proof' ? (evidence?.exact ?? null) : null;
      const seen =
         card === 'proof' && proofStepOf({ value, uploadState, payHalves: halves, seen: evidence?.seen ?? null }) === 'seen'
            ? (evidence?.seen ?? null)
            : null;
      // EVIDENCE F-HALF: the half that came and the half to send, in one line (absent with the switch off).
      const halfLine = Boolean(card === 'proof' && evidence?.half && need && halves?.got.length && onAddMore);
      // The papers guide (same pictures as the loan form): what to send, ✓ / ✗, before anything was sent. Not on the
      // old GCash card: that is statement_required's switched-off markup (pinned), the step itself shows the photos.
      const guide = card === 'proof' ? signupProofGuide(which, answers.payday) : null;
      return (
         <>
            {exact && !have && !busy ? (
               <>
                  <HowToSteps lang={lang} steps={exact.steps} />
                  {exact.bullets.length ? (
                     <ul className="flex list-disc flex-col gap-1 pl-5 text-[15px] text-[#594d65] dark:text-[#d9cfe8]">
                        {exact.bullets.map((b) => (
                           <li key={b}>{b}</li>
                        ))}
                     </ul>
                  ) : null}
               </>
            ) : card === 'proof' && !seen && !exact ? (
               <ul className="flex list-disc flex-col gap-1 pl-5 text-[15px] text-[#594d65] dark:text-[#d9cfe8]">
                  {proof.needs.map((n) => (
                     <li key={n.en}>{n[lang]}</li>
                  ))}
               </ul>
            ) : null}
            {card !== 'gcash' && !have && !busy && !seen ? <OriginalsOnly lang={lang} /> : null}
            {guide && !have && !busy && !seen ? (
               <GuideStrip label={sheetFor(guide, lang).title} onOpen={() => setGuideSheet(guide)} shots={firstShots(guide, lang)} />
            ) : null}
            {guideSheet ? (
               <GuideSheet
                  button={proof.cta[lang]}
                  closeLabel={guideWords(lang).close}
                  onClose={() => setGuideSheet(null)}
                  onPick={() => {
                     setGuideSheet(null);
                     fileRef.current?.click();
                  }}
                  spec={sheetFor(guideSheet, lang)}
               />
            ) : null}
            <input
               accept={DOC_ACCEPT}
               className="hidden"
               multiple={MAX_FILES[card as 'proof' | 'bill' | 'gcash'] > 1}
               onChange={(e) => {
                  const most = MAX_FILES[card as 'proof' | 'bill' | 'gcash'];
                  const files = e.target.files ? Array.from(e.target.files).slice(0, most) : [];
                  setTooMany((e.target.files?.length ?? 0) > most ? most : 0);
                  if (fileRef.current) fileRef.current.value = '';
                  const add = adding.current && onAddMore;
                  adding.current = false;
                  if (files.length) (add ? onAddMore : onUpload)(files);
               }}
               ref={fileRef}
               type="file"
            />
            {uploadError ? <p className="text-center text-[14px] font-semibold text-[#c2410c]">{uploadError}</p> : null}
            {tooMany ? (
               <p className="text-center text-[14px] font-semibold text-[#8a5a00] dark:text-[#f5c542]" role="alert">
                  {UI.tooMany(tooMany)[lang]}
               </p>
            ) : null}
            {busy ? (
               waitRow
            ) : seen ? (
               <SeenRecap
                  facts={seen.facts}
                  lang={lang}
                  onContinue={() => {
                     seen.onOk();
                     onCommit(value, false);
                  }}
                  onWrong={() => {
                     if (seen.onWrong()) fileRef.current?.click();
                  }}
               />
            ) : have && !halfLine ? (
               <div
                  // A line that says it, not a green box: that one was tapped like a button (5 people).
                  className="flex items-center justify-center gap-2 text-[15px] font-bold text-[#2f7a3a] dark:text-[#8fe0a0]"
                  role="status"
               >
                  {halves?.got.length ? (
                     <span>
                        {endValue((halves.full ? UI.gotMonth(halves.got) : UI.gotPayslip(halves.got))[lang], halves.got.join(' + '))} ✓
                     </span>
                  ) : (
                     // One piece of text: "Got it" alone is the app's "I understand" button.
                     `${(uploadState === 'error' ? UI.stillHere : UI.gotIt)[lang]} ✓`
                  )}
               </div>
            ) : null}
            {have && !busy && halfLine && need && halves ? (
               // EVIDENCE F-HALF: "This payslip is Nov 1–15. Now send Nov 16–30." · "Send the other half" · a small link.
               <>
                  {evidence?.halfInBubble ? null : (
                     <p
                        className="rounded-[16px] bg-[#fff6e5] px-4 py-3 text-[15px] text-[#7a4b00] dark:bg-[#2e2412] dark:text-[#f3cd85]"
                        data-testid="proof-gap"
                        role="status"
                     >
                        {boldText(EVIDENCE.half(halves.got.join(' + '), need)[lang])}
                     </p>
                  )}
                  <PrimaryButton onClick={() => ((adding.current = true), fileRef.current?.click())}>
                     {EVIDENCE.halfButton[lang]}
                  </PrimaryButton>
                  <button
                     className="text-center text-[14px] font-semibold text-[#7661f9] underline"
                     onClick={() => onCommit(value, false)}
                     type="button"
                  >
                     {EVIDENCE.halfOnce[lang]}
                  </button>
               </>
            ) : have && !busy && need != null && onAddMore ? (
               <>
                  <p
                     className="rounded-[16px] bg-[#fff6e5] px-4 py-3 text-[15px] font-semibold text-[#7a4b00] dark:bg-[#2e2412] dark:text-[#f3cd85]"
                     data-testid="proof-gap"
                     role="status"
                  >
                     {endValue(UI.needHalf(need)[lang], need)}
                  </p>
                  <PrimaryButton onClick={() => ((adding.current = true), fileRef.current?.click())}>
                     {UI.addOtherPayslip(wholeSentences() ? '' : need)[lang]}
                  </PrimaryButton>
                  <GhostButton onClick={() => onCommit(value, false)}>{UI.noOtherPayslip[lang]}</GhostButton>
               </>
            ) : seen ? null : have && !busy ? (
               <>
                  <PrimaryButton onClick={() => onCommit(value, false)}>{UI.next[lang]}</PrimaryButton>
                  <GhostButton onClick={() => fileRef.current?.click()}>{UI.addAnother[lang]}</GhostButton>
               </>
            ) : !busy && exact ? (
               <>
                  <PrimaryButton onClick={() => fileRef.current?.click()}>{exact.button}</PrimaryButton>
                  <button className="text-center text-[14px] font-semibold text-[#7661f9] underline" onClick={exact.onLink} type="button">
                     {exact.link}
                  </button>
               </>
            ) : !busy ? (
               <>
                  <PrimaryButton onClick={() => fileRef.current?.click()}>
                     {card === 'proof'
                        ? proof.cta[lang]
                        : card === 'bill'
                          ? lang === 'fil'
                             ? 'Ilagay ang bill mo'
                             : 'Add your bill'
                          : lang === 'fil'
                            ? 'Ilagay ang screenshot mo'
                            : 'Add your screenshot'}
                  </PrimaryButton>
                  {uploadNote ? <p className="-mt-1 text-center text-[13px] text-[#8a7f99] dark:text-[#a89bb8]">{uploadNote}</p> : null}
                  <button className="text-center text-[14px] font-semibold text-[#7661f9] underline" onClick={onSkipUpload} type="button">
                     {skipLabel ?? (lang === 'fil' ? 'Hindi makapag-add ng file ngayon?' : 'Can’t add a file right now?')}
                  </button>
               </>
            ) : null}
         </>
      );
   }

   const icons = pictures ? cardIcons(card, answers) : undefined;

   switch (card) {
      case 'worktime': {
         const v = (draft ?? {}) as { type?: string; days?: number | null; hours?: number | null };
         const open = Boolean(v.type) && folded;
         return (
            <>
               <Fold
                  lang={lang}
                  onChange={() => setFolded(false)}
                  open={open}
                  options={
                     <OptionList
                        lang={lang}
                        onPick={(id) => openWith({ type: id, days: v.days ?? null, ...(full ? { hours: v.hours ?? null } : {}) })}
                        options={OPTIONS.worktime}
                        pictures={icons}
                        value={v.type}
                     />
                  }
                  picked={label(OPTIONS.worktime, v.type)}
               >
                  <Chips
                     label={UI.daysAWeek}
                     lang={lang}
                     onChange={(d) => set({ ...v, days: Number(d) })}
                     options={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), label: { en: String(n), fil: String(n) } }))}
                     value={v.days ? String(v.days) : null}
                  />
                  {full ? (
                     <Chips
                        label={UI.hoursADay}
                        lang={lang}
                        onChange={(h) => set({ ...v, hours: Number(h) })}
                        options={OPTIONS.hours}
                        value={v.hours ? String(v.hours) : null}
                     />
                  ) : null}
               </Fold>
               <NextButton lang={lang} missing={missing} ok={ok} onClick={next} />
            </>
         );
      }
      case 'side': {
         const v = (draft ?? {}) as { has?: string; from?: string[]; amount?: number | null };
         const open = v.has === 'yes' && folded;
         return (
            <>
               <Fold
                  lang={lang}
                  onChange={() => setFolded(false)}
                  open={open}
                  options={
                     <OptionList
                        lang={lang}
                        onPick={(id) =>
                           id === 'no'
                              ? pick({ has: 'no', from: [], amount: null })
                              : openWith({ has: 'yes', from: v.from ?? [], amount: v.amount ?? null })
                        }
                        options={OPTIONS.yesno}
                        value={v.has}
                     />
                  }
                  picked={label(OPTIONS.yesno, 'yes')}
               >
                  <Chips
                     label={UI.fromWhat}
                     lang={lang}
                     multi
                     onChange={(f) => set({ ...v, from: f as string[] })}
                     options={OPTIONS.sidefrom}
                     pictures={icons}
                     value={v.from ?? []}
                  />
                  <PesoBox id="intake-side" label={UI.aboutMonth} lang={lang} onChange={(n) => set({ ...v, amount: n })} value={v.amount} />
               </Fold>
               {v.has === 'yes' ? <NextButton lang={lang} missing={missing} ok={ok} onClick={next} /> : null}
            </>
         );
      }
      case 'rent': {
         const v = (draft ?? {}) as { mode?: string; amount?: number | null; home?: string };
         const pays = v.mode === 'pay' || v.mode === 'share';
         const open = pays && folded;
         return (
            <>
               <Fold
                  lang={lang}
                  onChange={() => setFolded(false)}
                  open={open}
                  options={
                     <OptionList
                        lang={lang}
                        onPick={(id) =>
                           isRentHome(id)
                              ? pick({ mode: 'none', amount: null, home: id })
                              : openWith({ mode: id, amount: v.amount ?? null })
                        }
                        options={OPTIONS.rentmode}
                        pictures={icons}
                        value={v.mode === 'none' ? v.home : v.mode}
                     />
                  }
                  picked={label(OPTIONS.rentmode, v.mode)}
               >
                  <PesoBox
                     id="intake-rent"
                     label={v.mode === 'share' ? UI.rentPart : UI.rentMonth}
                     lang={lang}
                     onChange={(n) => set({ mode: v.mode, amount: n })}
                     value={v.amount}
                  />
                  {rentAmountIn ? <RentHow lang={lang} look="signup" rent={rentHow} /> : null}
               </Fold>
               {pays ? <NextButton lang={lang} missing={missing} ok={ok} onClick={next} /> : null}
            </>
         );
      }
      case 'bills': {
         const v = (draft ?? {}) as { none?: boolean; amount?: number | null };
         const quick = [500, 1000, 2000, 3000];
         return (
            <>
               <PesoBox
                  id="intake-bills"
                  label={UI.billsMonth}
                  lang={lang}
                  onChange={(n) => set({ none: false, amount: n })}
                  value={v.none ? null : v.amount}
               />
               <Chips
                  lang={lang}
                  onChange={(id) => (id === 'none' ? pick({ none: true, amount: null }) : set({ none: false, amount: Number(id) }))}
                  options={[
                     ...quick.map((q) => ({
                        id: String(q),
                        label: { en: `₱${q.toLocaleString('en-US')}`, fil: `₱${q.toLocaleString('en-US')}` }
                     })),
                     { id: 'none', label: UI.noBills }
                  ]}
                  value={v.none ? 'none' : v.amount != null && quick.includes(v.amount) ? String(v.amount) : null}
               />
               <NextButton lang={lang} missing={missing} ok={ok} onClick={next} />
            </>
         );
      }
      case 'billsby': {
         const v = (draft ?? {}) as { who?: string; other?: string };
         const open = v.who === 'other' && folded;
         return (
            <>
               <Fold
                  lang={lang}
                  onChange={() => setFolded(false)}
                  open={open}
                  options={
                     <OptionList
                        lang={lang}
                        onPick={(id) => (id === 'other' ? openWith({ who: 'other', other: v.other ?? '' }) : pick({ who: id }))}
                        options={OPTIONS.billsby}
                        pictures={icons}
                        value={v.who}
                     />
                  }
                  picked={label(OPTIONS.billsby, 'other')}
               >
                  <ShortText
                     id="intake-billsby"
                     label={UI.who}
                     lang={lang}
                     onChange={(s) => set({ who: 'other', other: s })}
                     value={v.other ?? ''}
                  />
               </Fold>
               {v.who === 'other' ? <NextButton lang={lang} missing={missing} ok={ok} onClick={next} /> : null}
            </>
         );
      }
      case 'late': {
         const v = (draft ?? {}) as { v?: string; amount?: number | null };
         const open = (v.v === 'little' || v.v === 'more2') && folded;
         return (
            <>
               <Fold
                  lang={lang}
                  onChange={() => setFolded(false)}
                  open={open}
                  options={
                     <OptionList
                        lang={lang}
                        onPick={(id) => (id === 'no' ? pick({ v: 'no', amount: null }) : openWith({ v: id, amount: v.amount ?? null }))}
                        options={OPTIONS.late}
                        value={v.v}
                     />
                  }
                  picked={label(OPTIONS.late, v.v)}
               >
                  <PesoBox
                     id="intake-late"
                     label={UI.lateHowMuch}
                     lang={lang}
                     onChange={(n) => set({ ...v, amount: n })}
                     value={v.amount}
                  />
               </Fold>
               {v.v && v.v !== 'no' ? <NextButton lang={lang} missing={missing} ok={ok} onClick={next} /> : null}
            </>
         );
      }
      case 'debts': {
         const v = (draft ?? {}) as { has?: string; who?: string[]; monthly?: number | null; late?: string | null };
         const open = v.has === 'yes' && folded;
         return (
            <>
               <Fold
                  lang={lang}
                  onChange={() => setFolded(false)}
                  open={open}
                  options={
                     <OptionList
                        lang={lang}
                        onPick={(id) =>
                           id === 'no'
                              ? pick({ has: 'no', who: [], monthly: null, late: null })
                              : openWith({ has: 'yes', who: v.who ?? [], monthly: v.monthly ?? null, late: v.late ?? null })
                        }
                        options={OPTIONS.yesno}
                        value={v.has}
                     />
                  }
                  picked={label(OPTIONS.yesno, 'yes')}
               >
                  <Chips
                     label={UI.whoOwe}
                     lang={lang}
                     multi
                     onChange={(w) => set({ ...v, who: w as string[] })}
                     options={OPTIONS.owe}
                     pictures={icons}
                     value={v.who ?? []}
                  />
                  <PesoBox
                     id="intake-debts"
                     label={UI.payMonth}
                     lang={lang}
                     onChange={(n) => set({ ...v, monthly: n })}
                     value={v.monthly}
                  />
                  <Chips
                     label={UI.anyLate}
                     lang={lang}
                     onChange={(l) => set({ ...v, late: l as string })}
                     options={OPTIONS.ontime}
                     value={v.late}
                  />
               </Fold>
               {v.has === 'yes' ? <NextButton lang={lang} missing={missing} ok={ok} onClick={next} /> : null}
            </>
         );
      }
      case 'sales': {
         return (
            <>
               <PesoBox id="intake-sales" label={UI.salesMonth} lang={lang} onChange={(n) => set(n)} value={draft as number | null} />
               <NextButton lang={lang} missing={missing} ok={ok} onClick={next} />
            </>
         );
      }
      case 'mismatch':
      case 'mismatch2': {
         const v = (draft ?? {}) as { v?: string; kept?: number | null };
         const options = def.options?.(answers, reads) ?? [];
         const open = (v.v === 'sales' || v.v === 'other_account') && folded;
         const busy = uploadState === 'uploading' || uploadState === 'checking';
         return (
            <>
               <Fold
                  lang={lang}
                  onChange={() => setFolded(false)}
                  open={open}
                  options={
                     <OptionList
                        lang={lang}
                        onPick={(id) =>
                           id === 'sales'
                              ? openWith({ v: 'sales', kept: v.kept ?? null })
                              : id === 'other_account'
                                ? openWith({ v: 'other_account' })
                                : pick({ v: id })
                        }
                        options={options}
                        pictures={icons}
                        value={v.v}
                     />
                  }
                  picked={label(options, v.v)}
               >
                  {v.v === 'sales' ? (
                     <PesoBox
                        id="intake-kept"
                        label={UI.keptMonth}
                        lang={lang}
                        onChange={(n) => set({ v: 'sales', kept: n })}
                        value={v.kept}
                     />
                  ) : (
                     <>
                        {namesAccount ? <PayAnswerAccount lang={lang} /> : null}
                        <input
                           accept={DOC_ACCEPT}
                           className="hidden"
                           multiple
                           onChange={(e) => {
                              const files = e.target.files ? Array.from(e.target.files).slice(0, 2) : [];
                              setTooMany((e.target.files?.length ?? 0) > 2 ? 2 : 0);
                              if (fileRef.current) fileRef.current.value = '';
                              if (files.length && onUploadExtra) onUploadExtra(files);
                           }}
                           ref={fileRef}
                           type="file"
                        />
                        {uploadError ? <p className="text-center text-[14px] font-semibold text-[#c2410c]">{uploadError}</p> : null}
                        {tooMany ? (
                           <p className="text-center text-[14px] font-semibold text-[#8a5a00] dark:text-[#f5c542]" role="alert">
                              {UI.tooMany(tooMany)[lang]}
                           </p>
                        ) : null}
                        {busy ? waitRow : <PrimaryButton onClick={() => fileRef.current?.click()}>{UI.addOther[lang]}</PrimaryButton>}
                     </>
                  )}
               </Fold>
               {v.v === 'sales' ? <NextButton lang={lang} missing={missing} ok={ok} onClick={next} /> : null}
            </>
         );
      }
      case 'appdebt': {
         const v = (draft ?? {}) as { total?: number | null; why?: string | null; gscore?: number | null };
         return (
            <>
               <PesoBox id="intake-apptotal" label={UI.appTotal} lang={lang} onChange={(n) => set({ ...v, total: n })} value={v.total} />
               <Chips
                  label={richAppCard(answers) ? UI.appWhyRich : UI.appWhy}
                  lang={lang}
                  onChange={(w) => set({ ...v, why: w as string })}
                  options={appWhyOptions(answers)}
                  value={v.why}
               />
               {full ? <GscoreBox id="intake-appgscore" lang={lang} onChange={(g) => set(withGscore(v, g))} value={v.gscore} /> : null}
               <NextButton lang={lang} missing={missing} ok={ok} onClick={next} />
            </>
         );
      }
      case 'apphist': {
         // FULL LIST: lending apps used before (people who do not owe one now). "No" goes on at once.
         const v = (draft ?? {}) as { used?: string; why?: string | null; gscore?: number | null };
         const open = v.used === 'yes' && folded;
         return (
            <>
               <Fold
                  lang={lang}
                  onChange={() => setFolded(false)}
                  open={open}
                  options={
                     <OptionList
                        lang={lang}
                        onPick={(id) =>
                           id === 'no'
                              ? pick({ used: 'no', why: null, gscore: null })
                              : openWith(withGscore({ used: 'yes', why: v.used === 'yes' ? (v.why ?? null) : null }, v.used === 'yes' ? v.gscore : undefined))
                        }
                        options={OPTIONS.apphist}
                        value={v.used}
                     />
                  }
                  picked={label(OPTIONS.apphist, 'yes')}
               >
                  <Chips
                     label={UI.appNowWhy}
                     lang={lang}
                     onChange={(w) => set({ ...v, why: w as string })}
                     options={OPTIONS.apphistwhy}
                     value={v.why}
                  />
                  <GscoreBox id="intake-histgscore" lang={lang} onChange={(g) => set(withGscore(v, g))} value={v.gscore} />
               </Fold>
               {v.used === 'yes' ? <NextButton lang={lang} missing={missing} ok={ok} onClick={next} /> : null}
            </>
         );
      }
      case 'purpose': {
         const v = (draft ?? {}) as { v?: string; forWho?: string | null; other?: string };
         const open = (v.v === 'health' || v.v === 'other') && folded;
         return (
            <>
               <Fold
                  lang={lang}
                  onChange={() => setFolded(false)}
                  open={open}
                  options={
                     <OptionList
                        lang={lang}
                        onPick={(id) =>
                           id === 'health' || id === 'other'
                              ? openWith({ v: id, forWho: v.forWho ?? null, other: v.other ?? '' })
                              : pick({ v: id })
                        }
                        options={OPTIONS.purpose}
                        pictures={icons}
                        twoColumns
                        value={v.v}
                     />
                  }
                  picked={label(OPTIONS.purpose, v.v)}
               >
                  {v.v === 'health' ? (
                     <Chips
                        label={UI.forWho}
                        lang={lang}
                        onChange={(w) => set({ v: 'health', forWho: w as string })}
                        options={OPTIONS.forwho}
                        value={v.forWho}
                     />
                  ) : (
                     <ShortText
                        id="intake-purpose"
                        label={UI.whatFor}
                        lang={lang}
                        onChange={(s) => set({ v: 'other', other: s })}
                        value={v.other ?? ''}
                     />
                  )}
               </Fold>
               {v.v === 'health' || v.v === 'other' ? <NextButton lang={lang} missing={missing} ok={ok} onClick={next} /> : null}
            </>
         );
      }
      case 'people':
         return (
            <FamilyPick
               before={family}
               lang={lang}
               onDone={(f) => {
                  onFamily?.(f);
                  pick(familyBand(f));
               }}
            />
         );
      default: {
         // One-tap choices (work, family, payday, band, betting, payback, backup).
         const options =
            card === 'payback' ? paybackOptions(answers, reads) : card === 'backup' ? backupOptions(answers) : (def.options?.(answers, reads) ?? []);
         return (
            <OptionList
               // EVIDENCE: logos on "Where does your pay land?" (a card only asked with the switch on).
               icons={card === 'lands' ? LANDS_ICONS : undefined}
               lang={lang}
               onPick={(id) => pick(id)}
               options={options}
               pictures={icons}
               value={draft as string | undefined}
            />
         );
      }
   }
}
