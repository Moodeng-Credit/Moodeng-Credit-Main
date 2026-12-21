# Publish these when the ladder gate opens

The release's versions of static files that cannot read the ladder gate (`src/lib/ladderGate.ts`). While the gate
is closed, `public/` ships staging's exact bytes (staging 147c78503); once `app_private.ladder_mark_functions_deployed()`
has run, copy each file here back over its `public/` path (same relative path) and drop the `GATE_CLOSED_PAGES` entry
in `src/test/noFixedLadderCopy.test.ts`. The Messenger card PNGs are also rendered by `scripts/cards/render-cards.mjs`
from `scripts/cards/how-to-borrow.html` (the release's "first loan" text): do not re-render them before the gate opens.
