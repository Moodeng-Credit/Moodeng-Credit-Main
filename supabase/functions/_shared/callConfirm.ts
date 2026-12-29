// "I'll be there", saved once: the ✅ button (video-call-confirm) and a typed ✅ / "yes, I'll be there" on Messenger
// (messengerBookingBot.handleKeepSpotReply) both end here, so they do exactly the same.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { postDiscord } from './discord.ts';
import { getAdminChatId } from './loanAccess.ts';
import { sendTelegramMessage } from './telegram.ts';
import { formatCallTime, sendConfirmedMessenger } from './videoCall.ts';

export type CallToConfirm = {
   id: string;
   username?: string | null;
   display_name?: string | null;
   email?: string | null;
   messenger_psid: string | null;
   video_call_starts_at: string;
   video_call_timezone?: string | null;
   video_call_join_url?: string | null;
};

/**
 * Stamps the call as confirmed, tells the team and answers them on Messenger. 'already' = it was confirmed (or
 * moved / cancelled) a moment ago: nothing is sent twice. 'failed' = not saved, so never tell them it is.
 */
export const confirmCall = async (svc: SupabaseClient, user: CallToConfirm): Promise<'confirmed' | 'already' | 'failed'> => {
   const { data: stamped, error } = await svc
      .from('users')
      .update({ video_call_confirmed_at: new Date().toISOString() })
      .eq('id', user.id)
      .eq('video_call_starts_at', user.video_call_starts_at)
      .is('video_call_confirmed_at', null)
      .select('id');
   if (error) {
      console.error('call-confirm: update failed', error.message);
      return 'failed';
   }
   if (!stamped?.length) return 'already';

   const who = [user.display_name, user.username ? `@${user.username}` : null, user.email].filter(Boolean).join(' · ') || user.id;
   const joinLine = user.video_call_join_url ? `\nJoin: ${user.video_call_join_url}` : '';
   const text = `✅ ${who} confirmed they'll attend their call — ${formatCallTime(user.video_call_starts_at, 'Asia/Bangkok')}${joinLine}`;
   try {
      const chat = await getAdminChatId(svc);
      if (chat) await sendTelegramMessage(chat, text);
   } catch (err) {
      console.error('call-confirm: telegram failed', err instanceof Error ? err.message : err);
   }
   await postDiscord({ content: text }, { prefer: ['DISCORD_BOOKINGS_WEBHOOK_URL'] });
   // Reply in their Messenger chat so the tap (or their typed yes) visibly "did something" there.
   const ack = await sendConfirmedMessenger(user).catch((err) => ({ ok: false, reason: err instanceof Error ? err.message : String(err) }));
   if (!ack.ok && ack.reason !== 'no_contact') console.log('call-confirm: messenger ack skipped for', user.id, ack.reason);
   return 'confirmed';
};
