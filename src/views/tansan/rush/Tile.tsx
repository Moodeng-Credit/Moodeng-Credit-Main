// The ways into Morning Rush from other screens. Light on purpose: no game code, no style sheet of the game.
import { Link } from 'react-router-dom';

import { ASSET } from '@/views/tansan/config';
import { Felt } from '@/views/tansan/Felt';
import { stillUrl } from '@/views/tansan/render/felt';
import type { RushToday } from '@/views/tansan/rush/api';
import type { RushT } from '@/views/tansan/rush/strings';

export const RUSH_PATH = '/play/rush';

/** Where a tile leads: to today's rush itself while it waits for her. */
export const rushTo = (today: RushToday) => (today === 'ready' ? `${RUSH_PATH}?today=1` : RUSH_PATH);

/** The second line of a tile: what the game is, or how it stands with today's rush once that is open to her. */
export const RushLine = ({ t, today }: { t: RushT; today: RushToday }) =>
   today === 'ready' ? (
      <span data-today="ready" style={{ display: 'flex', alignItems: 'flex-start', gap: 7, color: '#6b3f0c', fontWeight: 800 }}>
         <i
            aria-hidden="true"
            style={{
               flex: '0 0 11px',
               width: 11,
               height: 11,
               borderRadius: '50%',
               background: '#f2b632',
               boxShadow: 'inset 0 0 0 1.5px #b97a06'
            }}
         />
         {t('todayReady')}
      </span>
   ) : (
      <span data-today={today ?? undefined}>{t(today === 'done' ? 'todayDone' : 'tile')}</span>
   );

/** /play: a wide tile above the four. */
export const RushTile = ({ t, today = null }: { t: RushT; today?: RushToday }) => (
   <Link className="rushtile" to={rushTo(today)} data-rush="">
      <span className="shop" aria-hidden="true" style={{ backgroundImage: `url(${ASSET('rush/shop.webp')})` }}>
         <Felt name={stillUrl('baker')} />
      </span>
      <span className="tx">
         <b>{t('name')}</b>
         <RushLine t={t} today={today} />
         <small>
            {t('isNew')} · {t('free')}
         </small>
      </span>
   </Link>
);
