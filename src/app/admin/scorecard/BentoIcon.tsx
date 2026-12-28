// The admin's little pictures (public/icons/bento, 128 by 128). They only decorate: the word next to one says the same, so
// a screen reader skips it. Which page has which one: ADMIN_ICONS in adminNav.ts.

export const BENTO_ICONS = [
   'ask',
   'bank',
   'bars',
   'basket',
   'bell',
   'book',
   'brief',
   'bulb',
   'calendar',
   'card',
   'chair',
   'chat',
   'chat-bell',
   'checks',
   'clock',
   'coin-back',
   'contacts',
   'cross',
   'dice',
   'family',
   'filter',
   'flag',
   'flask',
   'folder',
   'gauge',
   'gift',
   'handshake',
   'hippo',
   'history',
   'home',
   'hourglass',
   'idcard',
   'job',
   'landing',
   'ledger',
   'letter',
   'link',
   'loan',
   'lock',
   'look',
   'loop',
   'mail',
   'medal',
   'megaphone',
   'newperson',
   'no',
   'note',
   'office',
   'paper-look',
   'papers',
   'papers-clip',
   'pay',
   'payday',
   'payslip',
   'pencil',
   'people',
   'person-flag',
   'phone',
   'phone-clock',
   'pie',
   'piggy',
   'plug',
   'question',
   'rates',
   'receipt',
   'robot',
   'scale',
   'sent',
   'shield',
   'siren',
   'sparkle',
   'sprout',
   'stopwatch',
   'target',
   'tick',
   'toolbox',
   'tray',
   'vault',
   'video',
   'wallet',
   'warning'
] as const;
export type BentoIconName = (typeof BENTO_ICONS)[number];

/** `inline` = in a line of words, before a heading: it hangs a little below the line and does not make it taller. `eager` = on
    screen at once (the menu), so it does not pop in. */
export function BentoIcon({
   name,
   size = 22,
   inline = false,
   eager = false,
   className = ''
}: {
   name: BentoIconName;
   size?: number;
   inline?: boolean;
   eager?: boolean;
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
         loading={eager ? 'eager' : 'lazy'}
         src={`/icons/bento/${name}.webp`}
         width={size}
      />
   );
}
