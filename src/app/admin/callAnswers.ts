import { AMBITION_LABEL, JOB_TIME_LABEL, jobTimeBand } from '@/app/admin/scorecard/scorecardModel';

// The call sheet's answers (public.call_screenings.answers) in words: the person page and an opened request.

export const ANSWER_LABELS: Record<string, string> = {
   fullName: 'Full name',
   role: 'Job',
   loanUse: 'Loan use',
   exchanges: 'Cash out with',
   referral: 'Referral',
   referredBy: 'Referred by',
   facebookUrl: 'Facebook',
   tiktokUrl: 'TikTok',
   showedCashInOut: 'Showed cash in/out',
   informedTerms: 'Told the terms',
   addedEmma: 'Added Emma',
   ambition: 'Ambition (1-5)',
   jobTime: 'Time in this job'
};

/** A saved answer as words: the job-time tap as its button words (not lt4), anything else as it is. */
export const answerText = (k: string, v: unknown): string => {
   const band = k === 'jobTime' ? jobTimeBand(v) : null;
   return band ? JOB_TIME_LABEL[band] : String(v);
};

/** "4 of 5: Working on it", or null when the host tapped nothing. */
export const ambitionText = (v: unknown): string | null => {
   const n = Number(v);
   return AMBITION_LABEL[n] ? `${n} of 5: ${AMBITION_LABEL[n]}` : null;
};
