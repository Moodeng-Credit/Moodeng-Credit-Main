import { useId, useState } from 'react';

import { PrimaryButton } from '@/views/dashboard/components/connectKit';

export type PromiseLanguage = 'en' | 'fil';
export type SignResult = { ok: true; more?: boolean } | { ok: false; problem: string | null };

// FIL: native check
const COPY = {
   en: {
      name: 'Type your full name to sign',
      hint: 'Same as on your ID',
      button: 'I promise and sign',
      busy: 'Saving…',
      short: 'Please type your first and last name.',
      failed: 'Couldn’t save it. Check your connection and try again.'
   },
   fil: {
      name: 'I-type ang buong pangalan mo para pumirma',
      hint: 'Kapareho ng nasa ID mo',
      button: 'Nangangako ako at pumipirma',
      busy: 'Sine-save…',
      short: 'Paki-type ang pangalan at apelyido mo.',
      failed: 'Hindi na-save. I-check ang internet at subukan ulit.'
   }
};

/**
 * A promise they read and sign with their full name (sign_proof_promise, migration 20261223150000). The words come from
 * the database, so what is saved is exactly what they read, in the language they read it in.
 */
export function SignPromise({
   initialLanguage = 'en',
   text,
   onSign,
   onSigned
}: {
   /** The language the app is in; the two buttons still switch it. */
   initialLanguage?: PromiseLanguage;
   text: Record<PromiseLanguage, string>;
   onSign: (name: string, language: PromiseLanguage) => Promise<SignResult>;
   onSigned: (more: boolean) => void;
}) {
   const id = useId();
   const [language, setLanguage] = useState<PromiseLanguage>(initialLanguage);
   const [name, setName] = useState('');
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const copy = COPY[language];
   const sign = async () => {
      if (busy) return;
      if (name.trim().split(/\s+/).length < 2) {
         setError(copy.short);
         return;
      }
      setBusy(true);
      setError(null);
      const result = await onSign(name.trim(), language).catch((): SignResult => ({ ok: false, problem: null }));
      setBusy(false);
      if (result.ok) onSigned(result.more === true);
      else setError(result.problem ?? copy.failed);
   };
   return (
      <section className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card" data-testid="sign-promise">
         <div className="flex gap-2" role="group" aria-label="Language">
            {(['en', 'fil'] as const).map((l) => (
               <button
                  aria-pressed={language === l}
                  className={`min-h-[44px] flex-1 rounded-[14px] border-2 text-[15px] font-bold ${
                     language === l
                        ? 'border-[#6b55f7] bg-[#f3ecff] text-[#6b55f7] dark:bg-[#2a2140] dark:text-[#b4a6ff]'
                        : 'border-[#e2dcee] text-[#594d65] dark:border-[#3a2d4f] dark:text-[#d9cfe8]'
                  }`}
                  // A language is written in its own words.
                  data-i18n-skip=""
                  key={l}
                  onClick={() => {
                     setLanguage(l);
                     setError(null);
                  }}
                  type="button"
               >
                  {l === 'en' ? 'English' : 'Filipino'}
               </button>
            ))}
         </div>
         {/* Exactly the words that are saved: never swapped by the page translator. */}
         <p className="whitespace-pre-line text-[16px] leading-[24px] text-[#3b2f4a] dark:text-[#f5f0ff]" data-i18n-skip="" lang={language}>
            {text[language]}
         </p>
         <div className="flex flex-col gap-1.5">
            <label className="text-[16px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]" htmlFor={id}>
               {copy.name}
            </label>
            <input
               aria-describedby={`${id}-hint`}
               aria-invalid={error !== null}
               autoCapitalize="words"
               autoComplete="name"
               className="min-h-[52px] w-full rounded-[14px] border-2 border-[#e2dcee] bg-white px-4 text-[17px] text-[#3b2f4a] outline-none focus:border-[#6b55f7] dark:border-[#3a2d4f] dark:bg-[#1a1326] dark:text-[#f5f0ff]"
               id={id}
               maxLength={120}
               onChange={(e) => setName(e.target.value)}
               value={name}
            />
            <p className="text-[14px] text-[#7b6b8c] dark:text-[#b9abcc]" id={`${id}-hint`}>
               {copy.hint}
            </p>
         </div>
         {error ? (
            <p className="text-[15px] font-semibold text-[#c0392b] dark:text-[#ff9d92]" role="alert">
               {error}
            </p>
         ) : null}
         <PrimaryButton busy={busy} onClick={() => void sign()}>
            {busy ? copy.busy : copy.button}
         </PrimaryButton>
      </section>
   );
}
