// The photo booth (/dress?photo=1): her dressed Moodeng close up, in a pose, before a backdrop. The picture on the screen is the
// poster itself: it can be shared or saved as it stands. A pose that is not hers can be tried, and is not shared or saved.
import { useEffect, useMemo, useRef, useState } from 'react';

import { useQuery } from '@tanstack/react-query';

import { cards2Copy } from '@/components/cards2/copy';

import { useLocalization } from '@/i18n';
import { getMyInviteCode } from '@/lib/friendReferrals';
import { isSupabaseBrowserConfigured } from '@/lib/supabase/client';
import { buildInviteLink } from '@/views/dashboard-v2/dashboardV2Model';
import { usePandesalApi } from '@/views/pandesal/apiContext';
import { DRESS_ART } from '@/views/pandesal/dress/model';
import { Tile, TryBar } from '@/views/pandesal/dress/parts';
import { type Backdrop, BACKDROPS, drawPoster, POSTER, type PosterSpec, toPng } from '@/views/pandesal/dress/poster';
import { type PosterOutcome, savePicture, sharePoster } from '@/views/pandesal/dress/sharePoster';
import { dt } from '@/views/pandesal/dress/strings';
import type { useDress } from '@/views/pandesal/dress/useDress';
import { flyRolls, middle } from '@/views/pandesal/moo/fly';
import { bt, type PdlLang } from '@/views/pandesal/strings';
import type { DressPiece, DressState } from '@/views/pandesal/types';
import { useUserIdSafe } from '@/views/referral/safeHooks';

/** A poster goes out into the world: its address is always the real one. */
const SITE = 'https://moodeng.app';
const KEPT = 'dress-backdrop';
const keptBackdrop = (): Backdrop => {
   try {
      return BACKDROPS.find((b) => String(b) === window.localStorage.getItem(KEPT)) ?? 1;
   } catch {
      return 1;
   }
};
const keepBackdrop = (b: Backdrop) => {
   try {
      window.localStorage.setItem(KEPT, String(b));
   } catch {
      // only not remembered
   }
};

/** Her invite code, under the same key as useFriendReferrals keeps it; null = none (or not known yet). */
const useInviteCode = (): string | null => {
   const userId = useUserIdSafe();
   const { data } = useQuery({
      queryKey: ['friend-referrals', 'invite-code', userId],
      queryFn: getMyInviteCode,
      enabled: Boolean(userId) && isSupabaseBrowserConfigured(),
      staleTime: Infinity,
      retry: 1
   });
   return data || null;
};

/** The poster on the screen: drawn again at every change, and made into a file while nothing is tapped. */
function usePicture(spec: PosterSpec) {
   const canvas = useRef<HTMLCanvasElement>(null);
   const turn = useRef(0);
   const file = useRef<Promise<Blob> | null>(null);
   const [url, setUrl] = useState<string | null>(null);
   const [broken, setBroken] = useState(false);
   const key = JSON.stringify(spec);
   useEffect(() => {
      const mine = ++turn.current;
      const now = () => turn.current === mine;
      let made: string | null = null;
      let id = 0;
      setBroken(false);
      const el = canvas.current;
      if (!el) return;
      const drawn = drawPoster(el, spec, now);
      // (asked for before it is made, a share waits for it)
      file.current = drawn.then(
         (ok) =>
            new Promise<Blob>((resolve, reject) => {
               if (!ok) return reject(new Error('a newer picture'));
               setUrl(null); // the canvas shows the new one until its file is there
               id = window.setTimeout(() => toPng(el).then(resolve, reject), 180);
            })
      );
      file.current.then(
         (blob) => {
            if (!now()) return;
            made = URL.createObjectURL(blob);
            setUrl(made);
         },
         () => now() && setBroken(true)
      );
      return () => {
         turn.current++;
         window.clearTimeout(id);
         if (made) URL.revokeObjectURL(made);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` says everything about `spec`
   }, [key]);
   return { canvas, url, broken, file: () => file.current };
}

export default function Booth({ d, s, lang, still }: { d: ReturnType<typeof useDress>; s: DressState; lang: PdlLang; still: boolean }) {
   const api = usePandesalApi();
   const { locale } = useLocalization();
   const code = useInviteCode();
   const [full, setFull] = useState(false);
   const [backdrop, setBackdrop] = useState<Backdrop>(keptBackdrop);
   const [trying, setTrying] = useState<string | null>(null);
   const [ask, setAsk] = useState(false);
   const [did, setDid] = useState<PosterOutcome | null>(null);
   const [busy, setBusy] = useState(false);
   /** What this visit's share paid. */
   const [paid, setPaid] = useState(0);
   const shareButton = useRef<HTMLButtonElement>(null);
   const flying = useRef<(() => void) | null>(null);
   useEffect(() => () => flying.current?.(), []);

   const poses = s.pieces.filter((p) => p.slot === 'pose');
   const tried = trying ? poses.find((p) => p.id === trying && !p.owned) : undefined;
   const pose = tried?.id ?? s.worn.pose ?? 'pose-smile';
   const link = code ? buildInviteLink(code, SITE) : SITE;
   const spec = useMemo<PosterSpec>(
      () => ({
         worn: s.worn,
         pose,
         full,
         backdrop,
         title: s.name ?? dt(lang, 'mine'),
         line: dt(lang, 'posterLine'),
         link: link.replace(/^https?:\/\//, '')
      }),
      [s.worn, s.name, pose, full, backdrop, lang, link]
   );
   const picture = usePicture(spec);
   const closed = Boolean(tried) && !full;

   const end = () => {
      setTrying(null);
      setAsk(false);
      d.clear();
   };
   const tap = (p: DressPiece) => {
      end();
      setDid(null);
      if (p.owned) {
         if (p.id !== (s.worn.pose ?? 'pose-smile')) d.wear('pose', p.id);
         return;
      }
      if (trying === p.id) return;
      setTrying(p.id);
      api.event('dress_try', { item: p.id });
   };
   const share = async () => {
      if (busy || closed) return;
      setBusy(true);
      setDid(null);
      const caption = s.name ? dt(lang, 'caption', { name: s.name, link }) : dt(lang, 'captionNoName', { link });
      const how = await sharePoster({ picture: picture.file(), caption, link });
      setDid(how);
      if (how === 'shared' || how === 'saved') {
         const got = (await d.share()) ?? 0;
         if (got) {
            setPaid(got);
            const from = shareButton.current?.getBoundingClientRect();
            const to = document.querySelector('.drs [data-purse]')?.getBoundingClientRect();
            if (!still && from && to)
               flying.current = flyRolls({
                  from: middle(from),
                  to: middle(to),
                  n: Math.min(5, got),
                  ms: 620,
                  gap: 80,
                  size: 30,
                  lift: 40
               }).stop;
         }
      } else api.event('dress_share', { ok: false, reason: how });
      setBusy(false);
   };
   const save = async () => {
      if (closed) return;
      setDid(null);
      const blob = await picture.file()?.catch(() => null);
      if (!blob || !savePicture(blob)) setDid('failed');
      api.event('dress_save', { ok: Boolean(blob) });
   };
   const note = paid
      ? dt(lang, 'shareGot', { n: paid })
      : s.share
        ? dt(lang, s.share.done ? 'shareDone' : 'shareGet', { n: s.share.amount })
        : null;

   return (
      <div className="pdl-cell">
         <div className="ph drs-card drs-booth" data-trying={closed ? tried?.id : undefined}>
            <div className="drs-top">
               <div className="drs-pic" style={{ aspectRatio: `${POSTER.w} / ${POSTER.h}` }}>
                  <canvas ref={picture.canvas} aria-hidden="true" data-testid="booth-canvas" />
                  {picture.url ? <img src={picture.url} alt={spec.title} data-testid="booth-picture" /> : null}
               </div>
               <div className="drs-send">
                  <button
                     ref={shareButton}
                     type="button"
                     className="drs-gold"
                     disabled={closed || busy}
                     onClick={() => void share()}
                     data-testid="booth-share"
                  >
                     {dt(lang, 'share')}
                  </button>
                  <button type="button" className="drs-soft" disabled={closed || busy} onClick={() => void save()} data-testid="booth-save">
                     {dt(lang, 'savePic')}
                  </button>
               </div>
            </div>
            <div className="body">
               {/* ("5 Pandesal" stays on one line) */}
               <div role="status" className="drs-says" data-testid="booth-says">
                  {did === 'saved' || did === 'copied' ? <p>{cards2Copy(locale).copied}</p> : null}
                  {did === 'failed' || picture.broken ? <p>{bt(lang, 'failed')}</p> : null}
                  {note ? <p className={paid ? 'paid' : undefined}>{note.replace(/(\d) P/, '$1\u00A0P')}</p> : null}
               </div>
               {d.failed === 'wear' ? (
                  <p className="drs-note" role="status">
                     {dt(lang, 'notSaved')}
                  </p>
               ) : null}
               <div className="drs-two" role="group" aria-label={dt(lang, 'photo')}>
                  {[false, true].map((f) => (
                     <button
                        key={String(f)}
                        type="button"
                        aria-pressed={full === f}
                        onClick={() => {
                           end();
                           setDid(null);
                           setFull(f);
                        }}
                        data-testid={f ? 'booth-full' : 'booth-close'}
                     >
                        {dt(lang, f ? 'full' : 'close')}
                     </button>
                  ))}
               </div>
               {full ? null : (
                  <section className="drs-g">
                     <h3>{dt(lang, 'pose')}</h3>
                     <ul>
                        {poses.map((p) => (
                           <Tile
                              key={p.id}
                              p={p}
                              lang={lang}
                              on={!tried && pose === p.id}
                              trying={tried?.id === p.id}
                              onTap={() => tap(p)}
                           />
                        ))}
                     </ul>
                  </section>
               )}
               <section className="drs-g">
                  <h3>{dt(lang, 'backdrop')}</h3>
                  <div className="drs-backs">
                     {BACKDROPS.map((b) => (
                        <button
                           key={b}
                           type="button"
                           aria-pressed={backdrop === b}
                           aria-label={`${dt(lang, 'backdrop')} ${b}`}
                           onClick={() => {
                              setBackdrop(b);
                              setDid(null);
                              keepBackdrop(b);
                           }}
                           data-back={b}
                        >
                           <img src={DRESS_ART(`bg-${b}.thumb`)} alt="" draggable={false} />
                        </button>
                     ))}
                  </div>
               </section>
            </div>
         </div>
         {closed && tried !== undefined ? (
            <TryBar
               p={tried}
               lang={lang}
               have={s.spend}
               ask={ask}
               busy={d.busy.buy}
               failed={d.failed === 'buy'}
               onAsk={() => {
                  setAsk(true);
                  api.event('dress_pick', { item: tried.id });
               }}
               onYes={() => void d.buy(tried).then((ok) => ok && end())}
               onBack={() => {
                  setAsk(false);
                  d.clear();
               }}
               onOff={end}
            />
         ) : null}
      </div>
   );
}
