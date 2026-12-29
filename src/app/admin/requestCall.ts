// Admin → Requests, an opened request: what the video call and its call sheet said (George, 2026-12-18: "make sure the
// call sheet info is there"). Pure: the facts come from the dossier (admin_user_dossier). Nothing is shortened here.
import { ambitionText, answerText } from '@/app/admin/callAnswers';
import { bkk } from '@/app/admin/requestPipeline';
import type { Tone } from '@/app/admin/user/pageParts';
import { callMinutes } from '@/app/admin/user/personFacts';
import type { Dossier } from '@/app/admin/user/userDossierModel';
import { knownLink, SOCIAL_HOSTS } from '@/lib/teamLinks';

export type CallSheet = {
   by: string | null;
   at: string;
   /** "Lend to them?", 1 to 5. */
   score: number | null;
   flags: string | null;
   notes: string | null;
   facts: Array<{ label: string; value: string; href?: string }>;
   /** The host's yes / no ticks. */
   ticks: Array<{ label: string; yes: boolean }>;
};
export type RequestCall = { status: { words: string; tone: Tone }; detail: string | null; sheets: CallSheet[] };

type Facts = Pick<Dossier, 'call_screenings'> & {
   user: Pick<
      Dossier['user'],
      'video_call_starts_at' | 'video_call_host' | 'video_call_outcome' | 'video_call_joined_at' | 'video_call_left_at'
   >;
};

const text = (v: unknown) => (Array.isArray(v) ? v.filter(Boolean).join(', ') : typeof v === 'string' ? v.trim() : '') || null;
/** A web address they typed, only when it goes to a site we know; anything else stays plain words. */
const link = (v: string) => (/^https?:\/\/\S+$/i.test(v) ? (knownLink(v, SOCIAL_HOSTS) ?? undefined) : undefined);

const TICKS: ReadonlyArray<[string, string]> = [
   ['showedCashInOut', 'Showed cash in and out'],
   ['informedTerms', 'Told the terms'],
   ['addedEmma', 'Added Emma']
];

export function requestCall(d: Facts, now: number): RequestCall {
   const u = d.user;
   const at = u.video_call_starts_at;
   const minutes = callMinutes(u);
   const host = u.video_call_host;
   const status: RequestCall['status'] =
      u.video_call_outcome === 'attended'
         ? { words: 'Came to the call', tone: 'good' }
         : u.video_call_outcome === 'no_show'
           ? { words: 'Missed the call', tone: 'bad' }
           : at && Date.parse(at) > now
             ? { words: 'Call is booked', tone: 'warn' }
             : d.call_screenings.length
               ? { words: 'Call sheet filled in', tone: 'good' }
               : at
                 ? { words: 'Nobody marked the call', tone: 'warn' }
                 : { words: 'No call yet', tone: 'default' };
   return {
      status,
      detail: [at ? bkk(at) : '', host ? `with ${host}` : '', minutes ? `${minutes} min` : ''].filter(Boolean).join(', ') || null,
      sheets: d.call_screenings.map((s) => {
         const a = (s.answers ?? {}) as Record<string, unknown>;
         const fact = (label: string, value: string | null) => (value ? [{ label, value, href: link(value) }] : []);
         return {
            by: s.by,
            at: s.call_starts_at ?? s.created_at,
            score: s.score,
            flags: text(s.red_flags),
            notes: text(s.notes),
            facts: [
               ...fact('Job', text(a.role)),
               ...fact('In this job', a.jobTime ? answerText('jobTime', a.jobTime) : null),
               ...fact('Loan is for', text(a.loanUse)),
               ...fact('Cash out with', text(a.exchanges)),
               ...fact('Ambition', ambitionText(a.ambition)),
               ...fact('Heard of us', text(a.referral)),
               ...fact('Referred by', text(a.referredBy)),
               ...fact('Facebook', text(a.facebookUrl)),
               ...fact('TikTok', text(a.tiktokUrl))
            ],
            ticks: TICKS.flatMap(([key, label]) => (typeof a[key] === 'boolean' ? [{ label, yes: a[key] as boolean }] : []))
         };
      })
   };
}
