import { type DiscordPayload, editDiscordMessage, postDiscord, withSilentFlag } from './discord.ts';
import { type SpendPostData, spendPostPayload } from './spendPost.ts';

// Keeps the one post a day in the Discord channel "Facebook ads" up to date: the first read of a day posts it, every
// later read edits that same post. It is remembered in admin_message_refs, kind 'spend_day', ref_id = the day.
// The words: spendPost.ts. Called by meta-ads after a read was saved.

// The site's type check reads this file too, and it does not know Deno.
declare const Deno: { env: { get(name: string): string | undefined } };

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export type SpendPostResult = 'off' | 'posted' | 'edited' | 'failed';
type Deps = {
   now?: () => number;
   env?: (key: string) => string | undefined;
   post?: typeof postDiscord;
   edit?: typeof editDiscordMessage;
};

const KEY = 'DISCORD_FACEBOOK_ADS_WEBHOOK_URL';
const KIND = 'spend_day';

const webhookId = (address: string | undefined): string | null => address?.match(/^https:\/\/\S+\/webhooks\/(\d+)\//)?.[1] ?? null;

/** Never throws. 'off' = the channel's secret is not set (or unusable): nothing is read and nothing is sent. */
export const keepSpendPost = async (svc: SupabaseClient, deps: Deps = {}): Promise<SpendPostResult> => {
   const { now = Date.now, env = (key) => Deno.env.get(key), post = postDiscord, edit = editDiscordMessage } = deps;
   try {
      const address = env(KEY)?.trim();
      if (!address) return 'off';
      // postDiscord goes on to the team channel when it does not want this address (empty, or the one of #logins).
      // This post must never land there, so such an address counts as none.
      const id = webhookId(address);
      if (!id || id === webhookId(env('DISCORD_LOGIN_WEBHOOK_URL')?.trim())) {
         console.error(`spend post: ${KEY} is not a webhook of its own channel`);
         return 'off';
      }

      const { data, error } = await svc.rpc('spend_post_data');
      const report = data as SpendPostData | null;
      if (error || !report?.today?.to || !report.all) {
         console.error('spend post: the numbers could not be read');
         return 'failed';
      }
      const day = report.today.to;
      const payload: DiscordPayload = spendPostPayload(report, now());

      const kept = await svc
         .from('admin_message_refs')
         .select('webhook_key, message_id')
         .eq('kind', KIND)
         .eq('ref_id', day)
         .eq('channel', 'discord')
         .order('created_at', { ascending: false })
         .limit(1);
      // Not knowing is not "no post yet": posting now could make a second one.
      if (kept.error) {
         console.error('spend post: could not look up the post of today');
         return 'failed';
      }
      const row = (kept.data as Array<{ webhook_key: string; message_id: string }> | null)?.[0];
      if (row && (await edit(row.webhook_key, row.message_id, payload))) return 'edited';

      // No post yet, or it was deleted by hand. Silent always: it is a board, not an alarm.
      const sent = await post(
         { ...payload, flags: withSilentFlag(payload.flags) },
         { prefer: [KEY], ref: { svc, kind: KIND, refId: day } }
      );
      return sent ? 'posted' : 'failed';
   } catch {
      // Only our own words: the message of a failed call can hold the webhook's address.
      console.error('spend post: could not be made or sent');
      return 'failed';
   }
};
