// The admin's little pictures (public/icons/bento, 128 by 128). They only decorate: the word next to one says the same, so
// a screen reader skips it.

export const BENTO_ICONS = [
   'ask',
   'bank',
   'brief',
   'checks',
   'clock',
   'dice',
   'family',
   'flag',
   'folder',
   'gift',
   'hippo',
   'history',
   'home',
   'idcard',
   'job',
   'landing',
   'link',
   'loan',
   'look',
   'medal',
   'note',
   'office',
   'pay',
   'payday',
   'payslip',
   'pencil',
   'piggy',
   'rates',
   'sent',
   'shield',
   'sprout',
   'video'
] as const;
export type BentoIconName = (typeof BENTO_ICONS)[number];

/** `inline` = in a line of words, before a heading: it hangs a little below the line and does not make it taller. */
export function BentoIcon({
   name,
   size = 22,
   inline = false,
   className = ''
}: {
   name: BentoIconName;
   size?: number;
   inline?: boolean;
   className?: string;
}) {
   return (
      <img
         alt=""
         aria-hidden="true"
         className={`${inline ? '-my-1 mr-1.5 inline-block align-[-0.3em]' : 'block'} shrink-0 ${className}`}
         data-art={name}
         decoding="async"
         height={size}
         loading="lazy"
         src={`/icons/bento/${name}.webp`}
         width={size}
      />
   );
}
