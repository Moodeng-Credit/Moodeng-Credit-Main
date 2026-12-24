import type { ReactNode } from 'react';

import { GoldButton, GoldLink, SoftButton, SoftLink } from '@/views/indonesia/ui';

/**
 * One screen, one state: a hippo, a short title, one short line, a few facts, one main button and
 * one quiet second action. Used on /account-restricted; made for any "here is where you stand, tap
 * this" screen. Cream/gold repay look, light and dark.
 */

export type StatusCardAction = {
   label: ReactNode;
   /** A link (opens `href`) when given, else a button. */
   href?: string;
   target?: string;
   onClick?: () => void;
   icon?: ReactNode;
};

export type StatusCardProps = {
   /** Hippo picture, e.g. CONNECT_HIPPOS.missed. Decorative. */
   image?: string;
   /** Tiny label above the title. */
   eyebrow?: ReactNode;
   title: ReactNode;
   /** One short line under the title. */
   line?: ReactNode;
   /** The facts block: StatusFact rows and/or a StatusProgress bar. */
   children?: ReactNode;
   /** The one main action. Gold is for money actions; 'plain' (purple) for anything else. */
   primary?: StatusCardAction & { tone?: 'gold' | 'plain' };
   /** The quiet second action: a small text link under the main button, or a soft button when it stands alone. */
   secondary?: StatusCardAction;
};

const plainClass =
   'flex min-h-[56px] w-full items-center justify-center gap-2 rounded-[18px] bg-[#6010D2] px-5 text-[18px] font-extrabold tracking-[-0.01em] text-white transition active:translate-y-[2px] dark:bg-[#7c3aed]';
const quietClass =
   'mx-auto flex min-h-11 items-center justify-center gap-2 px-3 text-[15px] font-bold text-[#8a7a5a] underline underline-offset-2 dark:text-[#c9b98f]';

const linkRel = (target?: string) => (target === '_blank' ? 'noopener noreferrer' : undefined);

function PrimaryAction({ label, href, target, onClick, icon, tone = 'gold' }: NonNullable<StatusCardProps['primary']>) {
   const content = (
      <>
         {icon}
         {label}
      </>
   );
   if (tone === 'gold') {
      return href ? (
         <GoldLink href={href} target={target} rel={linkRel(target)} onClick={onClick}>
            {content}
         </GoldLink>
      ) : (
         <GoldButton onClick={onClick}>{content}</GoldButton>
      );
   }
   return href ? (
      <a href={href} target={target} rel={linkRel(target)} onClick={onClick} className={plainClass}>
         {content}
      </a>
   ) : (
      <button type="button" onClick={onClick} className={plainClass}>
         {content}
      </button>
   );
}

/** Also used by itself on /account-restricted, under the old loan offer. */
export function SecondaryAction({ label, href, target, onClick, icon, alone }: StatusCardAction & { alone: boolean }) {
   const content = (
      <>
         {icon}
         {label}
      </>
   );
   if (alone) {
      return href ? (
         <SoftLink href={href} target={target} rel={linkRel(target)} onClick={onClick}>
            {content}
         </SoftLink>
      ) : (
         <SoftButton onClick={onClick}>{content}</SoftButton>
      );
   }
   return href ? (
      <a href={href} target={target} rel={linkRel(target)} onClick={onClick} className={quietClass}>
         {content}
      </a>
   ) : (
      <button type="button" onClick={onClick} className={quietClass}>
         {content}
      </button>
   );
}

export function StatusCard({ image, eyebrow, title, line, children, primary, secondary }: StatusCardProps) {
   return (
      <section className="flex flex-col gap-4 rounded-[24px] border border-[#f0e6c8] bg-white px-5 pb-5 pt-6 text-[#2b2116] shadow-[0_2px_0_#f0e6c8] dark:border-[#2e2638] dark:bg-[#1a1524] dark:text-[#f5efe3] dark:shadow-none">
         <div className="flex flex-col items-center text-center">
            {image ? (
               <img
                  alt=""
                  aria-hidden="true"
                  className="mb-2 h-[120px] w-[120px] select-none object-contain"
                  draggable={false}
                  src={image}
               />
            ) : null}
            {eyebrow ? (
               <p className="mb-1 text-[13px] font-extrabold uppercase tracking-[0.08em] text-[#a07a1c] dark:text-[#ffd36b]">{eyebrow}</p>
            ) : null}
            <h1 className="text-[28px] font-extrabold leading-[32px] tracking-[-0.02em]">{title}</h1>
            {line ? <p className="mt-2 text-[16px] font-semibold leading-[22px] text-[#7a6a4f] dark:text-[#bfb29a]">{line}</p> : null}
         </div>
         {children ? <div className="flex flex-col gap-3 rounded-[16px] bg-[#fff6dc] px-4 py-3 dark:bg-[#2a220f]">{children}</div> : null}
         {primary || secondary ? (
            <div className="flex flex-col gap-2">
               {primary ? <PrimaryAction {...primary} /> : null}
               {secondary ? <SecondaryAction {...secondary} alone={!primary} /> : null}
            </div>
         ) : null}
      </section>
   );
}

/** One fact: a label on the left, its value (usually money) on the right. */
export function StatusFact({
   label,
   value,
   tone = 'default'
}: {
   label: ReactNode;
   value: ReactNode;
   tone?: 'default' | 'good' | 'muted';
}) {
   const valueColor =
      tone === 'good'
         ? 'text-[#1f7a3d] dark:text-[#8fe3a8]'
         : tone === 'muted'
           ? 'text-[#a3927a] dark:text-[#8f836f]'
           : 'text-[#2b2116] dark:text-[#f5efe3]';
   return (
      <div className="flex items-baseline justify-between gap-3">
         <span className="text-[15px] font-bold text-[#6b4a00] dark:text-[#ffd36b]">{label}</span>
         <span className={`text-[22px] font-extrabold tracking-[-0.01em] tabular-nums ${valueColor}`}>{value}</span>
      </div>
   );
}

/** A green bar for "this much is in". `value` is 0 to 1. */
export function StatusProgress({ value, label }: { value: number; label: string }) {
   const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
   return (
      <div
         role="progressbar"
         aria-label={label}
         aria-valuemin={0}
         aria-valuemax={100}
         aria-valuenow={percent}
         className="h-2.5 w-full overflow-hidden rounded-full bg-[#efe1b4] dark:bg-[#3a3018]"
      >
         <div className="h-full rounded-full bg-[#2f9e44] transition-all duration-500" style={{ width: `${percent}%` }} />
      </div>
   );
}
