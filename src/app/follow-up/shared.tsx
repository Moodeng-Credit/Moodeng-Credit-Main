import { type ReactNode, useEffect, useState } from 'react';

import clsx from 'clsx';
import { Check, ChevronLeft, Copy, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';

import { loadTeamFonts } from '@/app/admin/adminLook';
import '@/app/follow-up/followUp.css';
import {
   type ContractBlock,
   contractBlocks,
   type FollowUpContract,
   signedWhen,
   signErrorKind,
   signNameProblem,
   tidyName
} from '@/lib/followUpBoard';

/**
 * The parts /follow-up and /recruit share: the look, the page around it, copying a text, and a contract that is read
 * and signed on the page.
 */
export const MUTED = 'text-[#7b6b8c] dark:text-[#a99cba]';
export const WARN = 'text-[#c2410c] dark:text-[#fb923c]';
export const INK = 'text-[#271d40] dark:text-[#efe8fa]';
/** White cards with air between them: one per person. */
export const CARD = 'rounded-[20px] bg-dv2-card shadow-[var(--dv2-shadow)]';
export const PURPLE = 'bg-[#613def] dark:bg-[#6f4df5]';
export const SECTION_TITLE = 'fu-title text-[21px] leading-6 text-[#271d40] dark:text-[#efe8fa]';
export const PILL = 'inline-block rounded-full px-3 py-1 text-[13px] font-semibold leading-4';
export const PILL_TONE = {
   late: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
   soon: 'bg-[#ece9ff] text-[#6b55f7] dark:bg-[#2a2448] dark:text-[#b3a6ff]',
   quiet: 'bg-[#f1eff4] text-[#7b6b8c] dark:bg-[#2a2235] dark:text-[#cfc4dd]',
   good: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
} as const;
export const SOFT_PANEL = 'rounded-[14px] bg-[#f6f3ff] p-3 dark:bg-[#241e33]';
export const TAG = 'inline-block rounded-full bg-[#e6dcff] px-2.5 py-0.5 text-[13px] font-bold text-[#5126cb]';

export const BUTTON = 'fu-press inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full px-4 text-[16px] font-bold';
/** The first contact button on a card is purple. The others are quiet. */
export const BUTTON_MAIN = `text-white ${PURPLE}`;
export const BUTTON_QUIET = 'bg-[#ece4ff] text-[#5126cb] dark:bg-[#33295a] dark:text-[#cbbcff]';

/** The page around everything: the short purple header with a hippo looking over its edge. */
export function HelperShell({
   title,
   line,
   hippo,
   children,
   banner,
   onRefresh,
   refreshing
}: {
   title: string;
   line: string;
   /** The picture and its real size. */
   hippo: { src: string; width: number; height: number; /** Where she sits: at the bottom edge, unless said otherwise. */ place?: string };
   children: ReactNode;
   banner?: ReactNode;
   onRefresh?: () => void;
   refreshing?: boolean;
}) {
   useEffect(loadTeamFonts, []);
   return (
      // Other people's names, numbers and debts: never in session replays or tap tracking
      // (ph-no-capture: PostHog, data-clarity-mask: Clarity). The RPC bodies are dropped in replayMasking.
      <div className="fu ph-no-capture min-h-screen overflow-x-hidden bg-dv2-page" data-clarity-mask="true">
         <div className="mx-auto max-w-[440px] px-4 pb-20">
            {banner}
            <header className="relative -mx-4 h-[112px] overflow-hidden rounded-b-[28px] bg-gradient-to-r from-[#5a34e8] to-[#7a56fa] text-white">
               <Link
                  to="/"
                  className="absolute left-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center"
                  aria-label="Home"
               >
                  <ChevronLeft className="h-7 w-7" strokeWidth={2.4} />
               </Link>
               <div className="absolute left-12 top-1/2 z-10 -translate-y-1/2">
                  <h1 className="fu-title text-[31px] leading-8">{title}</h1>
                  <p className="mt-0.5 text-[14px] font-semibold leading-5 text-white/90">{line}</p>
               </div>
               {/* Decorative, so no words for screen readers. */}
               <img
                  src={hippo.src}
                  alt=""
                  width={hippo.width}
                  height={hippo.height}
                  className={clsx(
                     'fu-peek absolute max-[349px]:hidden',
                     hippo.place ?? '-bottom-px right-9 w-[128px] min-[380px]:w-[150px]'
                  )}
               />
               {onRefresh ? (
                  <button
                     type="button"
                     onClick={onRefresh}
                     disabled={refreshing}
                     className="absolute right-0.5 top-1 z-10 flex h-11 w-11 items-center justify-center disabled:opacity-60"
                     aria-label="Refresh"
                  >
                     <RefreshCw className={clsx('h-5 w-5', refreshing && 'animate-spin')} strokeWidth={2.4} />
                  </button>
               ) : null}
            </header>
            <div className="mt-3.5">{children}</div>
         </div>
      </div>
   );
}

/**
 * Copies text: the clipboard API first, then a hidden textarea (in-app browsers such as Messenger often block the
 * API). False when both fail.
 */
/** The old way to copy (a hidden text box). It must run inside the tap itself, so it is tried first. */
function copyWithTextBox(text: string): boolean {
   try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      // Outside the page wrapper: mask it for session replays too.
      area.className = 'ph-no-capture';
      area.setAttribute('data-clarity-mask', 'true');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.focus();
      area.select();
      // iOS often selects nothing with select() alone.
      area.setSelectionRange(0, text.length);
      const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
      area.remove();
      return ok;
   } catch {
      return false;
   }
}

export async function copyText(text: string): Promise<boolean> {
   // In-app browsers (Messenger, Facebook) often refuse the clipboard API, and by the time it refuses the tap
   // no longer counts. So the text-box way goes first, while the tap is still live.
   if (copyWithTextBox(text)) return true;
   try {
      if (navigator.clipboard?.writeText) {
         await navigator.clipboard.writeText(text);
         return true;
      }
   } catch {
      // Both ways failed: the caller tells her to press and hold the text.
   }
   return false;
}

export function CopyButton({ copied, onCopy }: { copied: boolean; onCopy: () => void }) {
   return (
      <button
         type="button"
         onClick={onCopy}
         className="inline-flex min-h-[44px] min-w-[84px] items-center justify-center gap-1.5 rounded-full bg-white px-4 text-[14px] font-extrabold text-[#6b55f7] shadow-[0_2px_0_rgba(107,85,247,0.18)] active:scale-[0.98] dark:bg-[#2a2448] dark:text-[#b3a6ff]"
      >
         {copied ? (
            <Check className="fu-tick h-4 w-4 shrink-0" strokeWidth={3} aria-hidden />
         ) : (
            <Copy className="h-4 w-4 shrink-0" aria-hidden />
         )}
         <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>
   );
}

/** The contract text. Part titles, section titles, paragraphs and lists; never HTML from the text. */
function ContractText({ contract }: { contract: FollowUpContract }) {
   const blocks: { id: string; block: ContractBlock }[] = [];
   for (const block of contractBlocks(contract.body)) blocks.push({ id: `b${blocks.length}`, block });
   return (
      <div className="text-[15px] leading-[23px] text-[#3d3347] dark:text-[#e6def2]">
         {blocks.map(({ id, block }) => {
            if (block.kind === 'part') {
               return (
                  <h3 key={id} className="mt-6 fu-title text-[20px] leading-6 text-[#5126cb] dark:text-[#b3a6ff]">
                     {block.text}
                  </h3>
               );
            }
            if (block.kind === 'section') {
               return (
                  <h4 key={id} className="mt-5 text-[16px] font-extrabold leading-[22px] text-[#2f2540] dark:text-white">
                     {block.text}
                  </h4>
               );
            }
            if (block.kind === 'list') {
               const items: { id: string; text: string }[] = [];
               for (const text of block.items) items.push({ id: `${id}-${items.length}`, text });
               return (
                  <ul key={id} className="mt-2 list-disc space-y-2 pl-5">
                     {items.map((item) => (
                        <li key={item.id}>{item.text}</li>
                     ))}
                  </ul>
               );
            }
            return (
               <p key={id} className="mt-3">
                  {block.text}
               </p>
            );
         })}
      </div>
   );
}

const SIGN_FAILED = {
   changed: 'The contract changed. Read it again, then sign.',
   name: 'Type your first name and last name',
   other: 'Not saved. Check your internet and try again.'
} as const;

/**
 * First visit: the whole contract, then "I agree" + her typed full name. Nothing else on the page until she
 * signs (the server sends no lists before that).
 */
export function ContractGate({
   contract,
   onSign,
   onChanged
}: {
   contract: FollowUpContract;
   onSign: (name: string) => Promise<void>;
   onChanged: () => void;
}) {
   const [agree, setAgree] = useState(false);
   const [name, setName] = useState('');
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);

   const submit = async () => {
      if (busy) return;
      if (!agree) {
         setError('Tick the box first');
         return;
      }
      const problem = signNameProblem(name);
      if (problem) {
         setError(problem);
         return;
      }
      setBusy(true);
      setError(null);
      try {
         await onSign(tidyName(name));
      } catch (e) {
         const kind = signErrorKind(e);
         setError(SIGN_FAILED[kind]);
         if (kind === 'changed') {
            setAgree(false);
            onChanged();
         }
      } finally {
         setBusy(false);
      }
   };

   return (
      <section className="rounded-[18px] bg-dv2-card p-5 shadow-[0_8px_24px_rgba(107,85,247,0.12)]" aria-label="Your contract">
         <span className={TAG}>Before you start</span>
         <h2 className="mt-2 fu-title text-[25px] leading-7 text-[#2f2540] dark:text-white">{contract.title}</h2>
         <p className={clsx('mt-1 text-[15px] leading-[21px]', MUTED)}>Read it all. Then sign at the bottom.</p>
         <ContractText contract={contract} />
         {contract.company_signer ? (
            <p className={clsx('mt-6 text-[14px] leading-5', MUTED)}>For Moodeng: {contract.company_signer}</p>
         ) : null}
         <form
            className={clsx(SOFT_PANEL, 'mt-5 p-4')}
            onSubmit={(e) => {
               e.preventDefault();
               void submit();
            }}
         >
            <h3 className="fu-title text-[19px] leading-6 text-[#2f2540] dark:text-white">Sign</h3>
            <label className="mt-3 flex min-h-[44px] cursor-pointer items-start gap-3 text-[15px] font-semibold leading-[21px] text-[#3d3347] dark:text-[#e6def2]">
               <input
                  type="checkbox"
                  checked={agree}
                  onChange={(e) => {
                     setAgree(e.target.checked);
                     setError(null);
                  }}
                  className="mt-0.5 h-6 w-6 shrink-0 accent-[#6b55f7]"
               />
               <span>I have read this contract and I agree to it.</span>
            </label>
            <label className="mt-4 block text-[14px] font-bold text-[#594d65] dark:text-[#d9cfe6]" htmlFor="follow-up-sign-name">
               Type your full name to sign
            </label>
            <input
               id="follow-up-sign-name"
               type="text"
               value={name}
               onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
               }}
               maxLength={80}
               autoComplete="name"
               autoCapitalize="words"
               spellCheck={false}
               placeholder="First name and last name"
               className="mt-1.5 block min-h-[50px] w-full rounded-[12px] border border-[#d9d2ee] bg-white px-3.5 text-[18px] font-semibold italic text-[#2f2540] placeholder:font-normal placeholder:not-italic placeholder:text-[#a79bb8] focus:border-[#6b55f7] focus:outline-none dark:border-[#3a3150] dark:bg-[#1b1626] dark:text-white"
            />
            {error ? (
               <p role="alert" className={clsx('mt-2 text-[14px] font-semibold leading-5', WARN)}>
                  {error}
               </p>
            ) : null}
            <button type="submit" disabled={busy} className={clsx(BUTTON, BUTTON_MAIN, 'mt-4 w-full disabled:opacity-60')}>
               {busy ? 'Signing…' : 'Sign and start'}
            </button>
            <p className={clsx('mt-3 text-[13px] leading-[18px]', MUTED)}>
               We save your name, the date and this text. You can read it any time in the Contract tab.
            </p>
         </form>
      </section>
   );
}

/** The Contract tab: who signed and when, then the text she signed. */
export function ContractPanel({ contract }: { contract: FollowUpContract }) {
   const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
   const signedLine =
      contract.signed && contract.signed_name && contract.signed_at
         ? `Signed by ${contract.signed_name} on ${signedWhen(contract.signed_at)} (Philippine time)`
         : null;
   const onCopy = () => {
      const parts = [contract.title, contract.body];
      if (contract.company_signer) parts.push(`For Moodeng: ${contract.company_signer}`);
      if (signedLine) parts.push(signedLine);
      void copyText(parts.join('\n\n')).then((ok) => setCopied(ok ? 'yes' : 'failed'));
   };
   return (
      <section className="mt-5 rounded-[18px] bg-dv2-card p-5" aria-label="Your contract">
         {signedLine ? (
            <div className={clsx(SOFT_PANEL, 'flex items-start gap-2.5')}>
               <span
                  className={clsx('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white', PURPLE)}
                  aria-hidden
               >
                  <Check className="h-4 w-4" strokeWidth={3} />
               </span>
               <p className="text-[15px] font-semibold leading-[21px] text-[#3d3347] dark:text-[#e6def2]">
                  Signed by <span className="italic">{contract.signed_name}</span>
                  <span className={clsx('block text-[13px] font-normal', MUTED)}>
                     {signedWhen(contract.signed_at ?? '')} (Philippine time)
                  </span>
               </p>
            </div>
         ) : (
            <p className={clsx(SOFT_PANEL, 'text-[15px] font-semibold', WARN)}>Not signed yet</p>
         )}
         <h2 className="mt-4 fu-title text-[23px] leading-7 text-[#2f2540] dark:text-white">{contract.title}</h2>
         <ContractText contract={contract} />
         {contract.company_signer ? (
            <p className={clsx('mt-6 text-[14px] leading-5', MUTED)}>For Moodeng: {contract.company_signer}</p>
         ) : null}
         <div className="mt-4 flex items-center gap-3">
            <CopyButton copied={copied === 'yes'} onCopy={onCopy} />
            {copied === 'failed' ? (
               <p className={clsx('text-[13px] leading-[18px]', MUTED)}>Could not copy. Press and hold the text.</p>
            ) : null}
         </div>
      </section>
   );
}

/** /follow-up-preview?contract=sign: the made-up contract, not signed yet. */
