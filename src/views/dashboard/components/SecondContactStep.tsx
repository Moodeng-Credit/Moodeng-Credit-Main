import { type FormEvent, useState } from 'react';

import clsx from 'clsx';
import { Check } from 'lucide-react';

import { SECOND_CONTACT_START, type SecondContactApp, secondContactDigits, showSecondContact } from '@/lib/secondContact';
import { CONNECT_HIPPOS, ConnectHero, GhostButton } from '@/views/dashboard/components/connectKit';
import { GoldButton } from '@/views/indonesia/ui';

const APPS: Array<{ app: SecondContactApp; name: string; icon: string; color: string }> = [
   { app: 'whatsapp', name: 'WhatsApp', icon: 'fa-whatsapp', color: '#25D366' },
   { app: 'viber', name: 'Viber', icon: 'fa-viber', color: '#7360F2' }
];

/**
 * The last question of a loan request (George, 2026-12-30): which chat app they use most, and the number. No code and no
 * waiting; the number is checked later. `onAnswer` saves and goes on, also when saving fails.
 */
export default function SecondContactStep({
   onAnswer,
   onBack
}: {
   onAnswer: (app: SecondContactApp | 'none', digits: string | null) => Promise<void>;
   onBack: () => void;
}) {
   const [app, setApp] = useState<SecondContactApp | null>(null);
   const [number, setNumber] = useState(SECOND_CONTACT_START);
   const [checked, setChecked] = useState(false);
   const [saving, setSaving] = useState(false);
   const digits = secondContactDigits(number);
   const wrong = checked && !digits;

   const answer = async (picked: SecondContactApp | 'none', value: string | null) => {
      if (saving) return;
      setSaving(true);
      try {
         await onAnswer(picked, value);
      } finally {
         setSaving(false);
      }
   };
   const submit = (event: FormEvent) => {
      event.preventDefault();
      setChecked(true);
      if (app && digits) void answer(app, digits);
   };

   return (
      <form
         className="connect-ui flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 py-5"
         data-testid="second-contact-step"
         noValidate
         onSubmit={submit}
      >
         <ConnectHero image={CONNECT_HIPPOS.hello} title="Which do you use most?" />

         <div className="flex flex-col gap-1">
            <fieldset className="grid grid-cols-2 gap-3" disabled={saving}>
               <legend className="sr-only">Which do you use most?</legend>
               {APPS.map((a) => {
                  const picked = app === a.app;
                  return (
                     <label
                        className={clsx(
                           'relative flex min-h-[112px] cursor-pointer touch-manipulation select-none flex-col items-center justify-center gap-2 rounded-[18px] border-2 border-b-[5px] px-3 py-3 transition duration-100 ease-out active:translate-y-[3px] active:border-b-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#6b55f7] has-[:focus-visible]:ring-offset-2 dark:has-[:focus-visible]:ring-offset-[#100d17]',
                           picked
                              ? 'border-[#6b55f7] bg-[#f3ecff] dark:border-[#8f7bff] dark:bg-[#2a1f45]'
                              : 'border-[#e5ddf0] bg-white dark:border-[#3a2d4f] dark:bg-[#1b1526]'
                        )}
                        key={a.app}
                     >
                        <input
                           checked={picked}
                           className="sr-only"
                           name="second-contact-app"
                           onChange={() => setApp(a.app)}
                           type="radio"
                           value={a.app}
                        />
                        <i aria-hidden="true" className={`fab ${a.icon} text-[40px] leading-none`} style={{ color: a.color }} />
                        <span className="text-[18px] font-bold leading-[22px] text-[#3b2f4a] dark:text-[#f5f0ff]" data-i18n-skip>
                           {a.name}
                        </span>
                        {picked ? (
                           <span className="absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-[#6b55f7] text-white">
                              <Check aria-hidden="true" className="size-4" strokeWidth={3} />
                           </span>
                        ) : null}
                     </label>
                  );
               })}
            </fieldset>
            <GhostButton disabled={saving} onClick={() => void answer('none', null)}>
               I use neither
            </GhostButton>
         </div>

         {app ? (
            <div className="flex flex-col gap-2">
               <label className="text-[15px] font-bold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]" htmlFor="second-contact-number">
                  {app === 'whatsapp' ? 'Your WhatsApp number' : 'Your Viber number'}
               </label>
               <input
                  aria-describedby="second-contact-note"
                  aria-invalid={wrong}
                  autoComplete="tel"
                  autoFocus
                  className={clsx(
                     'min-h-[52px] w-full rounded-[14px] border bg-white px-3 py-2 text-[18px] tabular-nums text-md-heading focus:outline-none focus:ring-2',
                     wrong
                        ? 'border-md-red-500 focus:ring-md-red-100'
                        : 'border-[#d8d0e2] focus:border-md-primary-900 focus:ring-md-primary-100'
                  )}
                  data-ph-mask="true"
                  disabled={saving}
                  id="second-contact-number"
                  inputMode="tel"
                  maxLength={24}
                  onChange={(e) => {
                     setNumber(e.target.value);
                     setChecked(false);
                  }}
                  type="tel"
                  value={number}
               />
               {/* Always one line high, so the button does not jump while they type. */}
               <p aria-live="polite" className="min-h-[20px] text-[14px] leading-[20px]" id="second-contact-note">
                  {digits ? (
                     <span className="text-[#594d65] dark:text-[#d9cfe8]">
                        <span>We’ll save</span>{' '}
                        <b className="ph-no-capture tabular-nums" data-clarity-mask="true" data-i18n-skip>
                           {showSecondContact(digits)}
                        </b>
                     </span>
                  ) : wrong ? (
                     <span className="text-md-red-500">Check the number, like 0917 123 4567.</span>
                  ) : null}
               </p>
            </div>
         ) : null}

         <div className="flex flex-col gap-2">
            {app ? (
               <GoldButton busy={saving} type="submit">
                  Continue
               </GoldButton>
            ) : null}
            <GhostButton disabled={saving} onClick={onBack}>
               Back
            </GhostButton>
         </div>
      </form>
   );
}
