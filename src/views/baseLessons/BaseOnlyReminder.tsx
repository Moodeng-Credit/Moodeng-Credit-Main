// Card 7: at repay, returning borrowers. One tap on BASE among three signs shows their Moodeng address
// (the real address card from the repay flow, passed in as children). Every wrong sign is explained.
import { type ReactNode, useMemo, useState } from 'react';

import { type BaseApp, type Net, shuffle, WRONG } from '@/views/baseLessons/networks';
import { useRecorder } from '@/views/baseLessons/recorder';
import { pop } from '@/views/baseLessons/sound';
import { Picker, signItems, useBaseCopy } from '@/views/baseLessons/ui';

export default function BaseOnlyReminder({
   app,
   revealed,
   onReveal,
   children
}: {
   app: BaseApp | null;
   revealed: boolean;
   onReveal: () => void;
   children: ReactNode;
}) {
   const c = useBaseCopy();
   if (revealed)
      return (
         <div className="bl bl-rp" data-i18n-skip="" data-testid="base-only-reminder">
            {children}
            <p className="bl-em">{c.sendUsdcbaseOnly}</p>
         </div>
      );
   return <Ask app={app} onReveal={onReveal} />;
}

function Ask({ app, onReveal }: { app: BaseApp | null; onReveal: () => void }) {
   const c = useBaseCopy();
   const rec = useRecorder({ kind: 'repay_reminder', where: 'repay', app, lang: c.lang });
   const [fb, setFb] = useState<{ t: string; k: '' | 'good' | 'bad' }>({ t: '', k: '' });
   const nets = useMemo(() => ['Base', ...shuffle(WRONG.slice()).slice(0, 2)] as Net[], []);
   return (
      <div className="bl bl-rp" data-i18n-skip="" data-testid="base-only-reminder">
         <h2 className="bl-t sm">{c.whichNetworkSend}</h2>
         <p className="bl-s">{c.tapToSeeAddress}</p>
         <div style={{ marginTop: 10 }}>
            <Picker
               pickKey="rp"
               pointAfterWrong
               items={signItems(nets)}
               onRight={() => {
                  pop();
                  setFb({ t: c.yesBaseOnly, k: 'good' });
                  rec.finish();
                  onReveal();
               }}
               onWrong={(it) => {
                  rec.wrong(it.id, 'badge');
                  pop('bad');
                  setFb({ t: c.notNetLost(it.id), k: 'bad' });
               }}
            />
         </div>
         {fb.t ? (
            <p className={`bl-fb ${fb.k}`} aria-live="polite">
               {fb.t}
               {fb.k === 'bad' ? <span className="bl-next">{c.tapTheArrow}</span> : null}
            </p>
         ) : null}
         <div className="bl-addr lock" aria-hidden="true">
            <small>{c.yourAddress}</small>
            <code>0x12ab…34cd</code>
            <em>{c.hiddenUntilPick}</em>
         </div>
         <div className="bl-lost">{c.lost}</div>
      </div>
   );
}
