// The picture before a row on the Account and Account settings pages: one bold clay object on the page's lavender tile.
// Public pages keep the page's own colours (George 2026-12-29), so these files carry the app's purple (#8336f0) and not the
// plum of the other clay pictures. A new row picture gets the same purple: scripts/page-purple.mjs.

export const ROW_PICTURES = [
   'badge',
   'bell',
   'coins',
   'fingerprint',
   'gift',
   'globe',
   'headset',
   'key',
   'lock',
   'mail',
   'moon',
   'news',
   'person',
   'phone',
   'phone-lock',
   'receipt',
   'settings',
   'shield',
   'wallet',
   'warning',
   'work'
] as const;

export type RowPictureName = (typeof ROW_PICTURES)[number];

export function RowPicture({
   name,
   mark,
   tile = 'bg-md-primary-100'
}: {
   name: RowPictureName;
   /** A small logo in the corner: whose wallet it is. */
   mark?: string;
   /** Only where the tile says something itself, like yellow for "not verified yet". */
   tile?: string;
}) {
   return (
      <span className={`relative flex size-12 shrink-0 items-center justify-center rounded-md-input ${tile}`} aria-hidden="true">
         <img src={`/icons/rows/${name}.webp`} width={160} height={160} alt="" className="size-9 object-contain" />
         {mark ? <img src={mark} alt="" className="absolute -bottom-1 -right-1 size-5 rounded-md-sm ring-2 ring-md-neutral-100" /> : null}
      </span>
   );
}
