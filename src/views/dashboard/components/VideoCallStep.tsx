import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { AlarmClock, CalendarPlus, CheckCircle, Globe } from 'lucide-react';

import { messengerSupportLinkProps } from '@/components/support/MessengerChatButton';
import { clarityEvent } from '@/lib/analytics/clarity';
import { FlipFace, useFloatingParticles, useReplayClass, useTapFlip } from '@/components/motion/TapDelight';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { playDing } from '@/lib/uiSounds';
import { CallReadyCard, CallReadyReminder } from '@/views/dashboard/components/CallReadyCheck';
import { GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

// The no-referral-code gate: a borrower with nobody at Moodeng to vouch for them has to SCHEDULE a
// short video call with the Moodeng team before they can post a loan request. LoanRequestModal only
// renders this step when there's no applied referral code.
//
// Free round-robin: the calcom-round-robin edge function reads both hosts' open Cal.com slots,
// merges them, and books whoever's free — so this screen shows ONE anonymous "Moodeng team" time
// list, never an individual. The booking is created and confirmed server-side (the function stamps
// users.video_call_scheduled_at), so the client can't fake it.
//
// The function also sends `recommended`: free times next to calls already booked that day (never
// the calls themselves), so new borrowers book in one block instead of across the whole day. They
// lead the list under "⭐ Recommended" and are highlighted in the day grid.

type Phase = 'loading' | 'picking' | 'scheduled' | 'error' | 'cooldown' | 'on_hold';

const RR_FN = 'calcom-round-robin';

/** Open times older than this are asked for again when they come back to the page. */
const STALE_TIMES_MS = 5 * 60_000;

export default function VideoCallStep({
   userId,
   onBack,
   onContinue,
   intro = 'No referral code — book a call.',
   continueLabel = 'Continue',
   requireUpcoming = false,
   host,
   onBooked,
   isSubmitting = false
}: {
   userId: string;
   onBack: () => void;
   onContinue: () => void;
   intro?: ReactNode;
   continueLabel?: string;
   // In the loan-request flow, Continue fires the real submission — pass this so the button disables
   // and reads "Submitting…" during the network call instead of looking inert. (In the Connect flow,
   // continueLabel already carries "Sending…", so this can stay false there.)
   isSubmitting?: boolean;
   // Call flow (ConnectStep): only a call that's still ahead counts — after a no-show the old,
   // past booking must not show as "booked", or the borrower could never pick a new time.
   requireUpcoming?: boolean;
   // Pin the call to one host — referred borrowers book Emma for their local-exchange setup.
   host?: 'emma' | 'george';
   // Called right after a successful booking (ConnectStep sends the request to the team then, so
   // closing the app straight after booking can't leave a call with no request behind it).
   onBooked?: () => void;
}) {
   const timeZone = useMemo(() => {
      try {
         return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      } catch {
         return 'UTC';
      }
   }, []);

   // A friendly label for the detected zone, e.g. "Bangkok (GMT+7)" — same reassurance Calendly
   // gives so the borrower knows the times are in THEIR local time, not ours.
   const tzLabel = useMemo(() => {
      try {
         const offset =
            new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
               .formatToParts(new Date())
               .find((part) => part.type === 'timeZoneName')?.value ?? '';
         const city = timeZone.split('/').pop()?.replace(/_/g, ' ') ?? timeZone;
         return offset ? `${city} (${offset})` : city;
      } catch {
         return timeZone;
      }
   }, [timeZone]);

   const [phase, setPhase] = useState<Phase>('loading');
   const [slots, setSlots] = useState<string[]>([]);
   const [recommended, setRecommended] = useState<string[]>([]);
   const [bookingStart, setBookingStart] = useState<string | null>(null);
   const [bookedStartsAt, setBookedStartsAt] = useState<string | null>(null);
   const [notice, setNotice] = useState('');
   // Two missed calls → no new booking until this time (calcom-round-robin enforces it).
   const [cooldownUntil, setCooldownUntil] = useState<string | null>(null);

   // Why they are on hold, for the right words (linkedHoldGate.ts): 'home' = someone in their home already applied.
   const [holdKind, setHoldKind] = useState<string | null>(null);

   const loadSlots = async () => {
      const { data, error } = await getSupabaseBrowserClient().functions.invoke(RR_FN, { body: { action: 'slots', timeZone, host } });
      if (error || !data) {
         setPhase('error');
         return;
      }
      if ((data as { error?: string }).error === 'cooldown') {
         setCooldownUntil((data as { until?: string }).until ?? null);
         setPhase('cooldown');
         return;
      }
      // One new borrower per home: someone they live with is still new (calcom-round-robin says so).
      if ((data as { error?: string }).error === 'on_hold') {
         setHoldKind((data as { hold?: string }).hold ?? null);
         setPhase('on_hold');
         return;
      }
      setSlots((data as { slots?: string[] }).slots ?? []);
      setRecommended((data as { recommended?: string[] }).recommended ?? []);
      setPhase('picking');
   };

   // On open: if the webhook/booking already confirmed a call on a previous visit, skip straight to
   // the booked state; otherwise load available times.
   useEffect(() => {
      let cancelled = false;
      (async () => {
         const { data } = await getSupabaseBrowserClient()
            .from('users')
            .select('video_call_scheduled_at, video_call_starts_at')
            .eq('id', userId)
            .maybeSingle();
         if (cancelled) return;
         const isPast = data?.video_call_starts_at ? Date.parse(data.video_call_starts_at) < Date.now() : true;
         if (data?.video_call_scheduled_at && !(requireUpcoming && isPast)) {
            setBookedStartsAt(data.video_call_starts_at);
            setPhase('scheduled');
            return;
         }
         await loadSlots();
      })();
      return () => {
         cancelled = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [userId]);

   /** The call they have ahead of them, as the server knows it (null = none, or it did not answer). */
   const readBooked = async (): Promise<string | null> => {
      try {
         const { data } = await getSupabaseBrowserClient()
            .from('users')
            .select('video_call_scheduled_at, video_call_starts_at')
            .eq('id', userId)
            .maybeSingle();
         const at = data?.video_call_scheduled_at ? data.video_call_starts_at : null;
         return at && Date.parse(at) > Date.now() ? at : null;
      } catch {
         return null;
      }
   };
   const showBooked = (at: string) => {
      setBookedStartsAt(at);
      setPhase('scheduled');
      onBooked?.();
   };
   // A notice stands above the times: bring it into view, the tap was often far below it.
   const say = (text: string) => {
      setNotice(text);
      window.requestAnimationFrame(() => timesTopRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }));
   };

   const book = async (start: string) => {
      if (bookingStart) return;
      setBookingStart(start);
      setNotice('');
      const { data, error } = await getSupabaseBrowserClient().functions.invoke(RR_FN, { body: { action: 'book', start, timeZone, host } });

      const result = data as { ok?: boolean; start?: string; error?: string; until?: string; hold?: string } | null;
      if (error || !result?.ok) {
         if (result?.error === 'cooldown') {
            setCooldownUntil(result.until ?? null);
            setPhase('cooldown');
         } else if (result?.error === 'on_hold') {
            setHoldKind(result.hold ?? null);
            setPhase('on_hold');
         } else if (result?.error === 'too_fast') {
            // They have one already: show it.
            const at = await readBooked();
            if (at) showBooked(at);
            else say('You just booked a call — give it a minute before changing the time.');
         } else if (result?.error === 'slot_taken' || result?.error === 'day_full') {
            say(result.error === 'day_full' ? 'That day just filled up — pick another, please.' : 'That time was just taken — pick another, please.');
            await loadSlots();
         } else {
            // No answer: the booking may have gone through all the same. Look before they pick again: a second booking counts
            // as moving the call, and moving it too often closes the application.
            const at = await readBooked();
            if (at) showBooked(at);
            else say("Couldn't book that time. Check your signal and try again.");
         }
         setBookingStart(null);
         return;
      }
      setBookingStart(null);
      setBookedStartsAt(result.start ?? start);
      setPhase('scheduled');
      clarityEvent('call_booked');
      playDing();
      onBooked?.();
   };

   // Back after a while: the times on the screen may be gone by now.
   const loadedAt = useRef(0);
   useEffect(() => {
      loadedAt.current = Date.now();
   }, [slots]);
   useEffect(() => {
      if (phase !== 'picking') return undefined;
      const onShow = () => {
         if (document.visibilityState === 'visible' && Date.now() - loadedAt.current > STALE_TIMES_MS) void loadSlots();
      };
      document.addEventListener('visibilitychange', onShow);
      return () => document.removeEventListener('visibilitychange', onShow);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- loadSlots reads only what does not change here
   }, [phase]);

   const dayGroups = useMemo(() => {
      const map = new Map<string, string[]>();
      for (const s of slots) {
         const key = new Date(s).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone });
         if (!map.has(key)) map.set(key, []);
         map.get(key)?.push(s);
      }
      return [...map.entries()];
   }, [slots, timeZone]);

   // The soonest few recommended times, shown first with their day.
   const recommendedSet = useMemo(() => new Set(recommended), [recommended]);
   const topPicks = useMemo(() => recommended.filter((s) => Date.parse(s) > Date.now()).slice(0, 6), [recommended]);
   const pickLabel = (iso: string) =>
      new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone });

   const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone });
   const formattedBooked = bookedStartsAt
      ? new Date(bookedStartsAt).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone })
      : null;

   // Add-to-calendar links for the booked slot, so the call lands in the borrower's own calendar
   // (with its native reminder) instead of only living in an email they might miss. Google gets a
   // prefilled template URL; everyone else gets a downloadable .ics. 15-min block matches the event.
   const calendarLinks = useMemo(() => {
      if (!bookedStartsAt) return null;
      const start = new Date(bookedStartsAt);
      if (Number.isNaN(start.getTime())) return null;
      const end = new Date(start.getTime() + 15 * 60000);
      const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
      const title = 'Moodeng video call';
      const details = 'Your short video hello with the Moodeng team — see how Moodeng works and ask anything.';
      const google =
         `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}` +
         `&dates=${stamp(start)}/${stamp(end)}&details=${encodeURIComponent(details)}`;
      const ics = `data:text/calendar;charset=utf8,${encodeURIComponent(
         ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`, `SUMMARY:${title}`, `DESCRIPTION:${details}`, 'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\n')
      )}`;
      return { google, ics };
   }, [bookedStartsAt]);

   const isScheduled = phase === 'scheduled';
   // "Before your call" checklist (be inside, bright room, look neat, Zoom, internet): one tap on
   // "I'll be ready" before the times show. Times keep loading underneath.
   const [ready, setReady] = useState(false);
   const showChecklist = !ready && !isScheduled && phase !== 'cooldown' && phase !== 'on_hold';
   const timesTopRef = useRef<HTMLDivElement>(null);

   return (
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-5 text-md-b2 text-md-heading">
         {typeof intro === 'string' ? <p className="text-[14px] font-normal leading-[20px] text-[#7b6b8c]">{intro}</p> : intro}

         <div aria-hidden="true" className="-mt-4 scroll-mt-2" ref={timesTopRef} />
         {isScheduled ? (
            <div className="flex flex-col gap-3">
               <BookedCallCard host={host} bookedStartsAt={bookedStartsAt} formattedBooked={formattedBooked} />
               <ConfirmLaterNotice />
               <CallReadyReminder />
               {calendarLinks ? (
                  <div className="grid grid-cols-2 gap-2">
                     <a
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border-2 border-[#e2dcee] bg-white px-3 text-[14px] font-semibold text-[#594d65] transition hover:border-[#7661f9] active:scale-[0.98]"
                        href={calendarLinks.google}
                        rel="noreferrer"
                        target="_blank"
                     >
                        <CalendarPlus aria-hidden="true" className="size-4 shrink-0 text-[#6b55f7]" strokeWidth={2} />
                        Google Calendar
                     </a>
                     <a
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border-2 border-[#e2dcee] bg-white px-3 text-[14px] font-semibold text-[#594d65] transition hover:border-[#7661f9] active:scale-[0.98]"
                        download="moodeng-call.ics"
                        href={calendarLinks.ics}
                     >
                        <CalendarPlus aria-hidden="true" className="size-4 shrink-0 text-[#6b55f7]" strokeWidth={2} />
                        Apple / Outlook
                     </a>
                  </div>
               ) : null}
            </div>
         ) : showChecklist ? (
            <CallReadyCard />
         ) : phase === 'loading' ? (
            <p className="text-center text-[14px] font-normal text-[#877897]">Finding open times…</p>
         ) : phase === 'cooldown' ? (
            <p className="rounded-[18px] bg-[#f8f1ff] px-4 py-4 text-center text-[15px] leading-[20px] text-[#594d65]">
               You&apos;ve missed two calls, so booking is paused for a week.
               {cooldownUntil ? (
                  <>
                     {' '}
                     You can pick a new time from{' '}
                     <b>{new Date(cooldownUntil).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</b>.
                  </>
               ) : null}
            </p>
         ) : phase === 'on_hold' ? (
            <p className="rounded-[18px] bg-[#f8f1ff] px-4 py-4 text-center text-[15px] leading-[20px] text-[#594d65]">
               <b>Not yet 🦛</b>{' '}
               {holdKind === 'home'
                  ? 'We start with one borrower per home, and someone in your home already applied. Our team will check and message you.'
                  : "We start with one borrower per home. Once the first one has repaid on time, we'll message you to book your call."}
            </p>
         ) : phase === 'error' ? (
            <div className="flex flex-col items-center gap-2">
               <p className="text-md-b3 font-normal text-md-red-500">Couldn&apos;t load available times.</p>
               <button className="min-h-[44px] px-4 text-[14px] font-semibold text-[#6b55f7] underline" onClick={loadSlots} type="button">
                  Try again
               </button>
            </div>
         ) : dayGroups.length === 0 ? (
            <p className="text-center text-[14px] font-normal text-[#877897]">
               No times are open in the next two weeks. Message us on Messenger and we&apos;ll find one.
               <a
                  {...messengerSupportLinkProps('call_no_times')}
                  className="mx-auto mt-1 flex min-h-[44px] w-fit items-center text-[15px] font-semibold text-[#6b55f7] underline underline-offset-4 dark:text-[#b4a6ff]"
                  data-testid="call-no-times"
               >
                  Message us
               </a>
            </p>
         ) : (
            <div className="flex flex-col gap-4">
               <div className="mx-auto flex w-fit items-center gap-1.5 rounded-full bg-[#f3ecff] px-3 py-1 text-[12px] font-semibold text-[#6b55f7]">
                  <Globe aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2} />
                  <span>Your time zone · {tzLabel}</span>
               </div>
               {notice ? <p className="text-center text-[15px] font-semibold leading-[20px] text-[#c2410c] dark:text-[#ffb38a]" role="alert">{notice}</p> : null}
               {topPicks.length > 0 ? (
                  <div className="flex flex-col gap-2 rounded-[18px] border-2 border-[#f2c94c] bg-[#fff8e1] p-3">
                     <span className="text-[14px] font-bold text-[#8a6100]">⭐ Recommended times</span>
                     <div className="grid grid-cols-2 gap-2">
                        {topPicks.map((s) => (
                           <button
                              className="min-h-[44px] rounded-full border-2 border-[#f2c94c] bg-white px-2 text-[14px] font-semibold text-[#594d65] transition hover:border-[#e0a800] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
                              disabled={bookingStart !== null}
                              key={s}
                              onClick={() => book(s)}
                              type="button"
                           >
                              {bookingStart === s ? 'Booking…' : pickLabel(s)}
                           </button>
                        ))}
                     </div>
                  </div>
               ) : null}
               {dayGroups.map(([day, daySlots]) => (
                  <div className="flex flex-col gap-2" key={day}>
                     <span className="text-[14px] font-bold text-[#594d65]">{day}</span>
                     <div className="grid grid-cols-3 gap-2">
                        {daySlots.map((s) => (
                           <button
                              className={`min-h-[44px] rounded-full border-2 px-2 text-[14px] font-semibold text-[#594d65] transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${
                                 recommendedSet.has(s)
                                    ? 'border-[#f2c94c] bg-[#fff8e1] hover:border-[#e0a800]'
                                    : 'border-[#e2dcee] bg-white hover:border-[#7661f9] hover:bg-[#f8f1ff]'
                              }`}
                              disabled={bookingStart !== null}
                              key={s}
                              onClick={() => book(s)}
                              type="button"
                           >
                              {bookingStart === s ? 'Booking…' : recommendedSet.has(s) ? `⭐ ${timeLabel(s)}` : timeLabel(s)}
                           </button>
                        ))}
                     </div>
                  </div>
               ))}
               {/* Only the next day is offered (calcom-round-robin preferSoonSlots), so say what to do when none fit. */}
               <p className="text-center text-[13px] font-normal text-[#877897]">
                  None of these work? New times open every day. Come back when you&apos;re free.
               </p>
            </div>
         )}

         {/* Pinned to the bottom: the checklist is taller than a phone screen, and with the button
             below it people saw no times and no way on ("I can't book a call", 2026-11-23). */}
         <div className="sticky -bottom-5 z-10 -mx-5 -mb-5 mt-auto flex flex-col gap-1 bg-white px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 shadow-[0_-10px_16px_-6px_rgba(89,77,101,0.12)] dark:bg-[#100d17]">
            {showChecklist ? (
               <PrimaryButton
                  onClick={() => {
                     setReady(true);
                     clarityEvent('call_ready_agreed');
                     // The times replace the checklist: bring them into view, not the page bottom.
                     window.requestAnimationFrame(() => timesTopRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }));
                  }}
               >
                  I&apos;ll be ready — show times
               </PrimaryButton>
            ) : (phase === 'picking' && dayGroups.length === 0) || phase === 'error' ? null : ( // No times above to pick from: no button that says so.
               <PrimaryButton
                  busy={isSubmitting}
                  disabled={!isScheduled || isSubmitting}
                  onClick={() => isScheduled && !isSubmitting && onContinue()}
               >
                  {isSubmitting ? 'Submitting…' : isScheduled ? continueLabel : phase === 'cooldown' ? 'Booking paused' : phase === 'on_hold' ? 'Not yet' : 'Pick a time above'}
               </PrimaryButton>
            )}
            <GhostButton onClick={onBack}>Back</GhostButton>
         </div>
      </div>
   );
}

// "Come back 1h before and confirm, or the call is cancelled" — on the booked screens until the
// confirm button opens. Also on ConnectStep's "See you on the call" screen.
export function ConfirmLaterNotice() {
   return (
      // Words, not a box with an outline: people tapped it to confirm (30 days to 2027-01-01).
      <div className="flex w-full items-start gap-2.5 px-1 text-left">
         <AlarmClock aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[#c27c00]" strokeWidth={2.2} />
         <span className="flex flex-col gap-0.5">
            <b className="text-[14px] leading-[19px] text-[#7a4b00] dark:text-[#ffd27a]">Confirm 1 hour before your call</b>
            <span className="text-[13px] leading-[18px] text-[#7a4b00] dark:text-[#ffd27a]">
               We&apos;ll message you 1 hour before. Tap “I&apos;ll be there” then, or the call is cancelled.
            </span>
         </span>
      </div>
   );
}

const formatCountdown = (ms: number) => {
   if (ms <= 0) return 'Starting now';
   const minutes = Math.floor(ms / 60000);
   const days = Math.floor(minutes / 1440);
   const hours = Math.floor((minutes % 1440) / 60);
   const mins = minutes % 60;
   if (days > 0) return `Starts in ${days}d ${hours}h`;
   if (hours > 0) return `Starts in ${hours}h ${mins}m`;
   return `Starts in ${mins}m`;
};

/**
 * The green "You're booked" card. 3 people tapped it with nothing happening; now the check bounces,
 * a few sparkles pop, and the date line flips in place to a live countdown for 4s.
 */
function BookedCallCard({
   host,
   bookedStartsAt,
   formattedBooked
}: {
   host: string | null | undefined;
   bookedStartsAt: string | null | undefined;
   formattedBooked: string | null;
}) {
   const { flipped, flip } = useTapFlip(4000);
   const { ref, play } = useReplayClass<HTMLSpanElement>();
   const { burst, layer } = useFloatingParticles();
   const [now, setNow] = useState(() => Date.now());

   useEffect(() => {
      if (!flipped) return;
      setNow(Date.now());
      const timer = window.setInterval(() => setNow(Date.now()), 1000);
      return () => window.clearInterval(timer);
   }, [flipped]);

   const startsAt = bookedStartsAt ? new Date(bookedStartsAt).getTime() : NaN;

   return (
      <button
         type="button"
         onClick={() => {
            play('tap-squish');
            burst(() => <span className="block size-2.5 rounded-full bg-[#4aa256]" />, { count: 5, fullCircle: true, spreadX: 36, rise: 36, originY: '50%' });
            if (formattedBooked && Number.isFinite(startsAt)) flip();
         }}
         className="flex w-full items-center gap-3 rounded-[18px] border-2 border-[#4aa256] bg-[#eefbf2] px-4 py-3 text-left active:scale-[0.99]"
      >
         <span className="relative grid size-11 shrink-0 place-items-center">
            <span ref={ref} className="grid size-11 place-items-center rounded-full bg-[#4aa256] text-white">
               <CheckCircle aria-hidden="true" className="size-6" strokeWidth={2.4} />
            </span>
            {layer}
         </span>
         <span className="flex min-w-0 flex-col text-left [perspective:300px]">
            <span className="text-[18px] font-bold leading-[22px] text-[#2f7a3a]">You&apos;re booked with George or Emma!</span>
            {formattedBooked ? (
               <span className="text-[15px] leading-[20px] text-[#3c8248]">
                  <FlipFace flipped={flipped} front={formattedBooked} back={<b>{formatCountdown(startsAt - now)}</b>} />
               </span>
            ) : null}
            <span className="text-[13px] leading-[18px] text-[#3c8248]/80">Zoom link by email · reminder on Messenger</span>
         </span>
      </button>
   );
}
