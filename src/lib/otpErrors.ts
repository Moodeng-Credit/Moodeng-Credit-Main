import type { OtpChannel } from '@/store/slices/authSlice';

export type OtpErrorView = {
   message: string;
   /** Move them to the email tab (non-PH number, or SMS not available right now). */
   switchToEmail?: boolean;
   nonPh?: boolean;
   /** Sign-in with a number/email that has no account (sign-in never creates one). */
   noAccount?: boolean;
};

export const BANNED_MESSAGE = 'This account has been closed. If you think this is a mistake, message us on Messenger.';

export const NETWORK_ERROR_MESSAGE = 'Could not reach the server. Check your connection and try again.';

/** The request never got an answer (dropped connection), so nothing they typed was judged right or wrong. */
export function isNetworkError(err: unknown): boolean {
   const message = (err as { message?: unknown } | null | undefined)?.message;
   const lower = typeof message === 'string' ? message.toLowerCase() : '';
   return lower.includes('failed to fetch') || lower.includes('load failed') || lower.includes('network');
}

/**
 * Turns a signInWithOtp / verifyOtp failure into something a borrower can act on. Messages from
 * our Send SMS hook (cooldown, daily cap, non-PH) already read well and are passed through.
 */
export function describeOtpError(err: unknown, channel: OtpChannel): OtpErrorView {
   const e = (err ?? {}) as { message?: unknown; status?: unknown; code?: unknown };
   const message = typeof e.message === 'string' ? e.message : '';
   const lower = message.toLowerCase();

   if (e.code === 'user_banned' || /\bbanned\b/.test(lower)) return { message: BANNED_MESSAGE };

   if (e.code === 'otp_disabled' || lower.includes('signups not allowed')) {
      return {
         message: channel === 'sms' ? 'No Moodeng account uses this number.' : 'No Moodeng account uses this email.',
         noAccount: true
      };
   }

   if (lower.includes('philippine numbers only')) {
      return { message: 'SMS codes work for Philippine numbers only. Use your email instead', switchToEmail: true, nonPh: true };
   }

   // The hook's overall daily brake: texts are paused for everyone, email still works.
   if (lower.startsWith('text codes are busy')) return { message, switchToEmail: true };

   // UniSMS refused a Smart/TNT/Sun number (a ported number, or the sign-up form was overridden).
   if (lower.includes("don't reach smart") || lower.includes('don’t reach smart')) return { message, switchToEmail: true };

   // Our hook's own limits: keep their wording ("Wait a minute…", "Too many codes…").
   if (lower.startsWith('wait a minute') || lower.startsWith('too many codes')) {
      return { message, switchToEmail: lower.startsWith('too many codes') && channel === 'sms' };
   }

   if (
      e.status === 429 ||
      e.code === 'over_sms_send_rate_limit' ||
      e.code === 'over_email_send_rate_limit' ||
      lower.includes('rate limit') ||
      lower.includes('for security purposes') ||
      lower.includes('too many')
   ) {
      return { message: 'Please wait a minute before asking for another code.' };
   }

   if (channel === 'sms' && lower.includes('not available right now')) return { message, switchToEmail: true };

   if (
      channel === 'sms' &&
      (e.code === 'phone_provider_disabled' ||
         e.code === 'sms_send_failed' ||
         lower.includes('phone provider') ||
         lower.includes('phone signups are disabled') ||
         lower.includes('error sending') ||
         lower.includes('hook'))
   ) {
      return { message: "We couldn't send a text right now. Use your email instead.", switchToEmail: true };
   }

   if (isNetworkError(err)) return { message: NETWORK_ERROR_MESSAGE };

   if (lower.includes('invalid') && lower.includes('email')) return { message: 'Check your email address and try again.' };
   if (lower.includes('invalid') && lower.includes('phone')) return { message: 'Check your mobile number and try again.' };

   return { message: message || 'Something went wrong. Try again in a moment.' };
}
