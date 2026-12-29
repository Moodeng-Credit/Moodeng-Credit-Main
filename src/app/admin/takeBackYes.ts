import { overrideRejectUser, type OverrideWas } from '@/app/admin/adminSupabase';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';

// "Override reject": the words and the press, the same on the person page, in Users and in Calls.

export const overrideLabel = (was: OverrideWas) => `Override reject: ${was}`;

/** What the presser agrees to. */
export const overrideAsk = (was: OverrideWas, name: string) =>
   [
      `Take back the yes for a ${was.toUpperCase()} and reject ${name}?`,
      [
         "They're told now that we can't offer them a loan.",
         'A booked call is cancelled.',
         'An open loan request is removed.',
         ...(was === 'loan' ? ['A loan they still owe stays the same.'] : [])
      ].join('\n')
   ].join('\n\n');

export const pressOverride = async (userId: string, was: OverrideWas): Promise<{ ok: boolean; summary: string }> => {
   const result = await overrideRejectUser(userId, was);
   // The open request is gone too.
   if (result.ok) homeWorkDone('requests');
   return result;
};
