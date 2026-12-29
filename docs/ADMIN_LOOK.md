# How an admin page looks

One look for all admin pages: small boxes, the answer first, little text on the screen.

## Pieces to use
- `src/app/admin/bento/BentoPage.tsx`: `BentoPageHead` (title row with the page's picture, Refresh, and what the page is for behind the "?"), `BentoChips` (filters), `BentoFold` (shut until tapped).
- `src/app/admin/bento/Bento.tsx`: `BentoState` (icon and words), `BentoPhoto`, `Peso`.
- `src/app/admin/scorecard/StatTiles.tsx`: one figure per small box, its quiet name above it.
- `src/app/admin/scorecard/BentoIcon.tsx`: the clay pictures in `public/icons/bento`. A new page needs one in `ADMIN_ICONS` (`adminNav.ts`).
- `bento.css`: `.bento` on the page's root, `.bento-tray`, `.bento-box[data-tone]`, `.bento-btn[data-kind]`, `.bento-link`, `.bento-field`, `.bento-chip`.
- Own styles of a page: one css file per group of pages in `src/app/admin/bento/`, with its own prefix.

## Rules
1. The answer first: who, what state, what to do, one clear main button. Long texts go into a `BentoFold` with a hint of what is inside.
2. A warning that can stop a wrong yes is never behind a tap: betting, another name, not read, still owes money, "paid from our own money".
3. Colour only where it means something: yellow = needs us, pink = late or wrong, one dark box per screen for the number that matters most.
4. The real name, with @username small. Loan codes behind a tap. Days in words ("3 days late").
5. No emoji in our own labels and buttons. Emoji in texts that people wrote stay.
6. Text at least 14 px, places to tap at least 44 px, nothing sideways at 375 px, meaning never by colour alone.
7. No class, id or file name with ads, banner, promo or sponsor: ad blockers hide them.
8. A flag on a note says what the note is about ("About a deal"), never that it is true.

After changing classes run `python3 scripts/gen-admin-figma-look.py`.
