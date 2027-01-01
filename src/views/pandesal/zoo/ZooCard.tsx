// The card: her Moodeng fed the real Moo Deng. It comes up by itself once for a new gift, and again from the keepsake on the
// trophy shelf. "Share" hands over the picture as it stands, with the words and her link; nothing is paid for it.
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

import { createPortal } from 'react-dom';

import { cards2Copy } from '@/components/cards2/copy';

import { useLocalization } from '@/i18n';
import { buildInviteLink } from '@/views/dashboard-v2/dashboardV2Model';
import { usePandesalApi, useStill } from '@/views/pandesal/apiContext';
import { SITE, useInviteCode } from '@/views/pandesal/dress/inviteLink';
import { toPng } from '@/views/pandesal/dress/poster';
import { type PosterOutcome, sharePoster } from '@/views/pandesal/dress/sharePoster';
import { bt, type PdlLang } from '@/views/pandesal/strings';
import type { ZooGift } from '@/views/pandesal/types';
import { zt } from '@/views/pandesal/zoo/strings';
import '@/views/pandesal/zoo/zoo.css';

export const ZOO_ART = '/pandesal/zoo-card.webp';
const W = 1080;
const H = 720;

/** The picture as a file the phone's share sheet takes. */
const pictureFile = async (img: HTMLImageElement): Promise<Blob> => {
   await img.decode();
   const canvas = document.createElement('canvas');
   canvas.width = W;
   canvas.height = H;
   const ctx = canvas.getContext('2d');
   if (!ctx) throw new Error('no canvas');
   ctx.drawImage(img, 0, 0, W, H);
   return toPng(canvas);
};

export default function ZooCard({ zoo, lang, from, onClose }: { zoo: ZooGift; lang: PdlLang; from: string; onClose: () => void }) {
   const api = usePandesalApi();
   const { locale } = useLocalization();
   const still = useStill();
   const code = useInviteCode();
   const box = useRef<HTMLDivElement>(null);
   // Made while she reads, so the share sheet opens straight from the tap.
   const file = useRef<Promise<Blob> | null>(null);
   const [did, setDid] = useState<PosterOutcome | null>(null);
   const [busy, setBusy] = useState(false);
   const g = zoo.newest;
   const step = g?.step;

   useEffect(() => {
      api.event('zoo_card', { from, count: step });
   }, [api, from, step]);
   useEffect(() => {
      const before = document.activeElement as HTMLElement | null;
      const el = document.documentElement;
      const was = el.style.overflow;
      el.style.overflow = 'hidden';
      box.current?.focus({ preventScroll: true });
      return () => {
         el.style.overflow = was;
         before?.focus?.({ preventScroll: true });
      };
   }, []);
   if (!g || typeof document === 'undefined') return null;

   const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
         e.stopPropagation();
         onClose();
      }
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll<HTMLElement>('button')];
      const last = all[all.length - 1];
      const at = document.activeElement;
      if (e.shiftKey ? at === all[0] || at === box.current : at === last) {
         e.preventDefault();
         (e.shiftKey ? last : all[0])?.focus();
      }
   };
   const share = async () => {
      if (busy) return;
      setBusy(true);
      setDid(null);
      const link = code ? buildInviteLink(code, SITE) : SITE;
      const how = await sharePoster({ picture: file.current, caption: zt(lang, 'caption', { link }), link });
      setDid(how);
      api.event('zoo_share', { ok: how === 'shared' || how === 'saved' || how === 'copied', reason: how });
      setBusy(false);
   };
   const whose = g.name ? zt(lang, 'named', { name: g.name }) : zt(lang, 'unnamed');

   return createPortal(
      <div
         className={`zoo${still ? ' still' : ''}`}
         lang={lang}
         data-i18n-skip=""
         data-testid="zoo-card"
         onKeyDown={onKey}
         onClick={(e) => {
            e.stopPropagation(); // (a portal's events still climb to where the keepsake stands)
            if (e.target === e.currentTarget) onClose();
         }}
      >
         <div ref={box} className="zoo-box" role="dialog" aria-modal="true" aria-labelledby="zoo-t" aria-describedby="zoo-p" tabIndex={-1}>
            <img
               src={ZOO_ART}
               width={W}
               height={H}
               alt=""
               draggable={false}
               onLoad={(e) => {
                  file.current = pictureFile(e.currentTarget);
                  file.current.catch(() => undefined); // the words and the link go alone then
               }}
            />
            <div className="zoo-in">
               <h2 id="zoo-t">{zt(lang, 'title')}</h2>
               <p id="zoo-p">{zt(lang, g.status === 'sent' ? 'sent' : 'owed', { every: zoo.every, usd: g.usd, whose })}</p>
               <button type="button" className="zoo-gold" onClick={onClose} data-testid="zoo-thanks">
                  {zt(lang, 'thanks')}
               </button>
               <button type="button" className="zoo-quiet" onClick={() => void share()} disabled={busy} data-testid="zoo-share">
                  {zt(lang, 'share')}
               </button>
               <div role="status" className="zoo-says">
                  {did === 'saved' || did === 'copied' ? cards2Copy(locale).copied : did === 'failed' ? bt(lang, 'failed') : null}
               </div>
            </div>
         </div>
      </div>,
      document.body
   );
}
