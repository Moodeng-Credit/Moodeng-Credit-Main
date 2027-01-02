// What the screens of the cash-out to a bank share: the peso sign, the look of fields and links, Moodeng's pictures.

export const peso = (n: number) => `₱${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

export const inputClass =
   'w-full min-h-[52px] rounded-[10px] border-2 border-[#d9d2f7] bg-[var(--surface)] px-[14px] py-[12px] text-[18px] text-[var(--ink)] outline-none placeholder:text-[var(--text-muted)] focus:border-[#6b55f7] dark:border-[var(--border-2)]';
export const linkClass =
   'flex min-h-[44px] w-full items-center justify-center text-center text-[16px] font-semibold text-[#6b55f7] underline-offset-4 hover:underline disabled:opacity-60 dark:text-[#b3a6ff]';
export const hintClass = 'text-center text-[15px] leading-[20px] text-[var(--text-muted)]';

export const SETUP_ART = {
   email: '/withdraw-setup/pandesal-1.webp',
   id: '/withdraw-setup/pandesal-2.webp',
   form: '/withdraw-setup/pandesal-3.webp'
};
