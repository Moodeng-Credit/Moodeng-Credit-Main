import { type ChangeEvent, useEffect, useState } from 'react';

import { Loader2, Upload, X } from 'lucide-react';
import posthog from 'posthog-js';

import { chip, ChipText, ChoiceChips, Label } from '@/components/aboutYou/moneyParts';

import { PHOTO_ACCEPT } from '@/app/documents/incomeDocUpload';
import { useLocalization } from '@/i18n/LocalizationProvider';
import { ANSWER_ICONS } from '@/lib/intake/icons';
import {
   GROUP_ROLES,
   type GroupRole,
   KEPT_FOR,
   KEPT_LAST,
   KEPT_PAYS,
   type KeptFor,
   type KeptLast,
   type KeptPay,
   type KeptPromises,
   keptPromisesShow,
   MAX_PROOF,
   POT_TURNS,
   type PotTurn,
   proofFileOk,
   saveKeptPromises,
   validKeptPromises
} from '@/lib/keptPromises';
import { ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';

// English and Filipino only, like "Your pay"; other languages read the English.
// FIL: NEEDS A NATIVE SPEAKER CHECK.
const COPY = {
   en: {
      titles: ['Your regular payments', 'Your community'],
      subs: ['What you pay every month.', 'Helping out where you live.'],
      pays: 'What do you pay every month?',
      paysHint: 'Tap all that apply.',
      pay: { rent: 'Rent', bills: 'Bills or load', family: 'Family', paluwagan: 'Paluwagan', savings: 'Savings', other: 'Something else' },
      noPays: 'Nothing every month',
      longest: 'Which one have you kept up the longest?',
      keptFor: 'For how long?',
      for: { lt6: 'Under 6 months', '6to12': '6 to 12 months', gt12: 'Over a year' },
      last: 'When did you last pay it?',
      lasts: { week: 'In the last 7 days', month: 'In the last month', older: 'Longer ago' },
      pot: 'Did you get your paluwagan turn?',
      pots: { waiting: 'Not yet', paying: 'Yes, still paying in', finished: 'Yes, and we finished' },
      helps: 'Do you help out in a local group?',
      helpsHint: 'Charity, barangay, parents’ group, church or mosque, sports club. They all count the same.',
      no: 'No',
      yes: 'Yes',
      role: 'What do you do there?',
      roles: { organise: 'Organise things', help: 'Help at events', teach: 'Teach or coach', money: 'Keep the money', join: 'Join in' },
      proof: 'Can you show it?',
      proofHint: 'A photo of you helping, a volunteer ID, or a message from the person who runs it. No proof? That’s fine.',
      add: 'Add a photo',
      added: (n: number) => `Photo ${n}`,
      remove: (n: number) => `Remove photo ${n}`,
      badFile: 'We can only take photos under 10 MB.',
      next: 'Continue',
      back: 'Back',
      error: 'Couldn’t save. Try again.'
   },
   fil: {
      titles: ['Mga binabayaran mo', 'Ang komunidad mo'],
      subs: ['Mga bayad mo buwan-buwan.', 'Pagtulong sa lugar ninyo.'],
      pays: 'Ano ang binabayaran mo buwan-buwan?',
      paysHint: 'Piliin lahat ng tugma.',
      pay: { rent: 'Upa', bills: 'Bills o load', family: 'Pamilya', paluwagan: 'Paluwagan', savings: 'Ipon', other: 'Iba pa' },
      noPays: 'Walang buwan-buwan',
      longest: 'Alin ang pinakamatagal mo nang binabayaran?',
      keptFor: 'Gaano na katagal?',
      for: { lt6: 'Wala pang 6 na buwan', '6to12': '6 hanggang 12 buwan', gt12: 'Higit isang taon' },
      last: 'Kailan ka huling nagbayad nito?',
      lasts: { week: 'Sa huling 7 araw', month: 'Sa huling buwan', older: 'Mas matagal na' },
      pot: 'Nakuha mo na ba ang sahod mo sa paluwagan?',
      pots: { waiting: 'Hindi pa', paying: 'Oo, naghuhulog pa', finished: 'Oo, at tapos na kami' },
      helps: 'Tumutulong ka ba sa isang grupo sa inyo?',
      helpsHint: 'Charity, barangay, grupo ng magulang, simbahan o mosque, sports club. Pare-pareho ang bilang nila.',
      no: 'Hindi',
      yes: 'Oo',
      role: 'Ano ang ginagawa mo doon?',
      roles: { organise: 'Nag-oorganisa', help: 'Tumutulong sa event', teach: 'Nagtuturo o coach', money: 'Humahawak ng pondo', join: 'Sumasali' },
      proof: 'May maipapakita ka ba?',
      proofHint: 'Photo mong tumutulong, volunteer ID, o message mula sa namumuno. Wala? Okay lang.',
      add: 'Mag-add ng photo',
      added: (n: number) => `Photo ${n}`,
      remove: (n: number) => `Alisin ang photo ${n}`,
      badFile: 'Photos lang na below 10 MB ang puwede.',
      next: 'Tuloy',
      back: 'Bumalik',
      error: 'Hindi na-save. Subukan ulit.'
   }
};

/** With their sizes, so the words beside them do not jump when the picture arrives. */
const HEROES = [
   { src: '/hippos/about-you/keeps-up.webp', width: 357, height: 336 },
   { src: '/hippos/about-you/helps-out.webp', width: 496, height: 336 }
];

const track = (action: 'shown' | 'answered' | 'save_failed', extra?: Record<string, unknown>) => {
   try {
      posthog.capture('kept_promises_step', { action, ...extra });
   } catch {
      // Analytics must never block the step.
   }
};

/** Should the card show for this signed-in borrower? (switch kept_promises_card, default off; once per person.) null = not known yet. */
export function useKeptPromisesCard(enabled: boolean): { show: boolean | null; done: () => void } {
   const [show, setShow] = useState<boolean | null>(null);
   useEffect(() => {
      if (!enabled) return;
      let live = true;
      void keptPromisesShow().then((s) => {
         if (live) setShow(s);
      });
      return () => {
         live = false;
      };
   }, [enabled]);
   return { show: enabled ? show : false, done: () => setShow(false) };
}

/**
 * "What you keep up" — two short screens over the loan request form, once per person: the payments they make every month,
 * then whether they help out in a local group, with a photo if they have one. We never ask which group (keptPromises.ts).
 * A failed save shows one retry, then lets them go on (the card comes back next time).
 */
export default function KeptPromisesStep({ onDone, preview }: { onDone: () => void; preview?: { lang: 'en' | 'fil' } }) {
   const { locale } = useLocalization();
   const copy = COPY[(preview?.lang ?? locale) === 'fil' ? 'fil' : 'en'];
   const [step, setStep] = useState(0);
   const [noPays, setNoPays] = useState(false);
   const [pays, setPays] = useState<KeptPay[]>([]);
   const [picked, setPicked] = useState<KeptPay | null>(null);
   const [keptFor, setKeptFor] = useState<KeptFor | null>(null);
   const [last, setLast] = useState<KeptLast | null>(null);
   const [pot, setPot] = useState<PotTurn | null>(null);
   const [helps, setHelps] = useState<boolean | null>(null);
   const [role, setRole] = useState<GroupRole | null>(null);
   const [roleFor, setRoleFor] = useState<KeptFor | null>(null);
   const [proof, setProof] = useState<File[]>([]);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [failedOnce, setFailedOnce] = useState(false);

   useEffect(() => track('shown'), []);

   const listed = KEPT_PAYS.filter((p) => pays.includes(p));
   // Only one payment: that is the one.
   const longest = listed.length === 1 ? listed[0] : picked && pays.includes(picked) ? picked : null;
   const inPaluwagan = pays.includes('paluwagan');
   const answers: KeptPromises = {
      pays: listed,
      longest,
      kept_for: listed.length ? keptFor : null,
      last_paid: listed.length ? last : null,
      pot: inPaluwagan ? pot : null,
      helps: helps === true,
      role: helps ? role : null,
      role_for: helps ? roleFor : null
   };
   const ready =
      step === 0
         ? (noPays || listed.length > 0) && validKeptPromises({ ...answers, helps: false, role: null, role_for: null })
         : helps !== null && validKeptPromises(answers);

   const toggle = (p: KeptPay) => {
      setNoPays(false);
      setPays((now) => (now.includes(p) ? now.filter((x) => x !== p) : [...now, p]));
   };

   const addProof = (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = '';
      const good = files.filter(proofFileOk);
      setError(good.length < files.length ? copy.badFile : '');
      setProof((now) => [...now, ...good].slice(0, MAX_PROOF));
   };

   const finish = async () => {
      if (!ready || busy) return;
      setError('');
      if (step === 0) return setStep(1);
      setBusy(true);
      const ok = preview ? true : await saveKeptPromises(answers, helps ? proof : []);
      setBusy(false);
      if (!ok && !failedOnce) {
         setFailedOnce(true);
         setError(copy.error);
         track('save_failed');
         return;
      }
      // Counts only: nothing about the group goes to analytics.
      if (ok) track('answered', { pays: listed.length, paluwagan: inPaluwagan });
      onDone();
   };

   return (
      // Never recorded: their photos and what they do in their community (ph-no-capture: PostHog, data-clarity-mask: Clarity).
      <div
         className="ph-no-capture fixed inset-0 z-[1000] overflow-y-auto bg-dv2-page"
         data-clarity-mask="true"
         data-step={step}
         data-testid="kept-promises-step"
         key={step}
      >
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">
            <div className="flex flex-col gap-5 overflow-hidden rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
               <ConnectHero
                  film={
                     <img
                        alt=""
                        aria-hidden="true"
                        className="h-[104px] w-auto shrink-0 select-none object-contain drop-shadow-[0_8px_12px_rgba(89,77,101,0.18)] max-[374px]:h-[64px]"
                        draggable={false}
                        {...HEROES[step]}
                     />
                  }
                  subtitle={`${step + 1}/2 · ${copy.subs[step]}`} title={copy.titles[step]} />

               {step === 0 ? (
                  <>
                     <div className="flex flex-col gap-2" data-testid="kept-pays">
                        <Label hint={copy.paysHint} text={copy.pays} />
                        <div className="grid grid-cols-2 gap-2">
                           {KEPT_PAYS.map((p) => (
                              <button
                                 aria-pressed={pays.includes(p)}
                                 className={chip(pays.includes(p))}
                                 key={p}
                                 onClick={() => toggle(p)}
                                 type="button"
                              >
                                 <ChipText picture={ANSWER_ICONS.keptPays[p]} text={copy.pay[p]} />
                              </button>
                           ))}
                           <button
                              aria-pressed={noPays}
                              className={`col-span-2 ${chip(noPays)}`}
                              onClick={() => {
                                 setNoPays(true);
                                 setPays([]);
                              }}
                              type="button"
                           >
                              <ChipText picture={ANSWER_ICONS.keptPays.none} text={copy.noPays} />
                           </button>
                        </div>
                     </div>
                     {listed.length > 1 ? (
                        <ChoiceChips
                           label={copy.longest}
                           onPick={setPicked}
                           options={listed.map((id) => ({ id, text: copy.pay[id] }))}
                           testId="kept-longest"
                           value={longest}
                        />
                     ) : null}
                     {longest ? (
                        <>
                           <ChoiceChips
                              label={copy.keptFor}
                              onPick={setKeptFor}
                              options={KEPT_FOR.map((id) => ({ id, text: copy.for[id] }))}
                              testId="kept-for"
                              value={keptFor}
                           />
                           <ChoiceChips
                              label={copy.last}
                              onPick={setLast}
                              options={KEPT_LAST.map((id) => ({ id, text: copy.lasts[id] }))}
                              testId="kept-last"
                              value={last}
                           />
                        </>
                     ) : null}
                     {inPaluwagan ? (
                        <ChoiceChips
                           label={copy.pot}
                           onPick={setPot}
                           options={POT_TURNS.map((id) => ({ id, text: copy.pots[id] }))}
                           testId="kept-pot"
                           value={pot}
                        />
                     ) : null}
                  </>
               ) : (
                  <>
                     <ChoiceChips
                        hint={copy.helpsHint}
                        label={copy.helps}
                        onPick={(v) => setHelps(v === 'yes')}
                        options={[
                           { id: 'no', text: copy.no },
                           { id: 'yes', text: copy.yes }
                        ]}
                        testId="kept-helps"
                        value={helps === null ? null : helps ? 'yes' : 'no'}
                     />
                     {helps ? (
                        <>
                           <ChoiceChips
                              icons={ANSWER_ICONS.groupRoles}
                              label={copy.role}
                              onPick={setRole}
                              options={GROUP_ROLES.map((id) => ({ id, text: copy.roles[id] }))}
                              testId="kept-role"
                              value={role}
                           />
                           <ChoiceChips
                              label={copy.keptFor}
                              onPick={setRoleFor}
                              options={KEPT_FOR.map((id) => ({ id, text: copy.for[id] }))}
                              testId="kept-role-for"
                              value={roleFor}
                           />
                           <div className="flex flex-col gap-2" data-testid="kept-proof">
                              <Label hint={copy.proofHint} picture="photo-proof" text={copy.proof} />
                              {proof.map((f, i) => (
                                 <div
                                    className="flex min-h-12 items-center justify-between rounded-[14px] bg-[#f8f1ff] pl-4 text-[15px] font-bold text-[#3b2f4a] dark:bg-[#2a1740] dark:text-[#f5f0ff]"
                                    key={`${f.name}-${f.lastModified}-${i}`}
                                 >
                                    {copy.added(i + 1)}
                                    <button
                                       aria-label={copy.remove(i + 1)}
                                       className="grid size-12 place-items-center"
                                       disabled={busy}
                                       onClick={() => setProof((now) => now.filter((_, at) => at !== i))}
                                       type="button"
                                    >
                                       <X aria-hidden="true" size={18} />
                                    </button>
                                 </div>
                              ))}
                              {proof.length < MAX_PROOF ? (
                                 <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[14px] border-2 border-[#7661f9] px-4 text-[15px] font-extrabold text-[#6b55f7] focus-within:ring-2 focus-within:ring-[#b9aef9] dark:text-[#b9aef9]">
                                    <Upload aria-hidden="true" size={18} />
                                    {copy.add}
                                    <input
                                       accept={PHOTO_ACCEPT}
                                       className="sr-only"
                                       data-testid="kept-proof-file"
                                       disabled={busy}
                                       multiple
                                       onChange={addProof}
                                       type="file"
                                    />
                                 </label>
                              ) : null}
                           </div>
                        </>
                     ) : null}
                  </>
               )}

               {error ? (
                  <p className="text-center text-[14px] font-semibold text-[#c2410c]" role="alert">
                     {error}
                  </p>
               ) : null}
               <PrimaryButton disabled={!ready || busy} onClick={() => void finish()}>
                  {busy ? <Loader2 className="mx-auto size-5 animate-spin" /> : copy.next}
               </PrimaryButton>
               {step > 0 ? (
                  <button
                     className="-mt-2 min-h-[44px] text-center text-[14px] font-bold text-[#7b6b8c]"
                     disabled={busy}
                     onClick={() => setStep(0)}
                     type="button"
                  >
                     {copy.back}
                  </button>
               ) : null}
            </div>
         </div>
      </div>
   );
}
