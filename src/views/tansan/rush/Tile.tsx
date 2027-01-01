// The ways into Morning Rush from other screens. Light on purpose: no game code, no style sheet of the game.
import { Link } from 'react-router-dom';

import { ASSET } from '@/views/tansan/config';
import { Felt } from '@/views/tansan/Felt';
import { stillUrl } from '@/views/tansan/render/felt';
import type { RushT } from '@/views/tansan/rush/strings';

export const RUSH_PATH = '/play/rush';

/** /play: a wide tile above the four. */
export const RushTile = ({ t }: { t: RushT }) => (
   <Link className="rushtile" to={RUSH_PATH} data-rush="">
      <span className="shop" aria-hidden="true" style={{ backgroundImage: `url(${ASSET('rush/shop.webp')})` }}>
         <Felt name={stillUrl('baker')} />
      </span>
      <span className="tx">
         <b>{t('name')}</b>
         <span>{t('tile')}</span>
         <small>
            {t('isNew')} · {t('free')}
         </small>
      </span>
   </Link>
);
