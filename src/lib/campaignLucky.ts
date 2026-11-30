// /spin and /spin/CODE after Moo-Spin was retired for borrowers (spec 6s, 2026-11-30: one wheel, one meaning).
// spin_page_state says whether the visitor is on the team (the old wheel, as before) and, for anyone else, the
// campaign of the link when its lucky try is on for them (setting campaign_lucky_try); campaign_lucky_try answers its
// question for ONE lucky try (the lucky try's own rules decide). Migration 20261201090000.
import { type LuckyTry, parseLuckyTry } from '@/lib/chompRewards';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type LuckyCampaign = {
   code: string;
   title: string;
   body: string | null;
   videoUrl: string | null;
   question: string | null;
   options: string[];
   done: boolean;
   lucky?: LuckyTry;
};
export type SpinPageState = { team: boolean; campaign: LuckyCampaign | null };
export type CampaignLuckyResult =
   { ok: true; already: boolean; lucky: LuckyTry } | { ok: false; reason: 'off' | 'campaign_over' | 'wrong_answer' | 'not_now' | 'error' };

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

/** Pure: the server's answer → the page's state. Anything odd = not the team, no campaign (the moved card). */
export const readSpinPageState = (raw: unknown): SpinPageState => {
   const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
   const c = o.campaign && typeof o.campaign === 'object' ? (o.campaign as Record<string, unknown>) : null;
   const code = c ? str(c.code) : null;
   const title = c ? str(c.title) : null;
   const lucky = c ? parseLuckyTry(c.lucky) : undefined;
   return {
      team: o.team === true,
      campaign:
         c && code && title
            ? {
                 code,
                 title,
                 body: str(c.body),
                 videoUrl: str(c.videoUrl),
                 question: str(c.question),
                 options: Array.isArray(c.options) ? c.options.filter((x): x is string => typeof x === 'string') : [],
                 done: c.done === true,
                 ...(lucky ? { lucky } : {})
              }
            : null
   };
};

/** Pure: campaign_lucky_try's answer. */
export const readCampaignLucky = (raw: unknown): CampaignLuckyResult => {
   const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
   if (o.ok === true) {
      const lucky = parseLuckyTry(o.lucky);
      return lucky ? { ok: true, already: o.already === true, lucky } : { ok: false, reason: 'error' };
   }
   const reason = o.reason;
   return {
      ok: false,
      reason: reason === 'off' || reason === 'campaign_over' || reason === 'wrong_answer' || reason === 'not_now' ? reason : 'error'
   };
};

/** Signed out or any failure: the moved card (never the wheel). */
export async function getSpinPageState(code: string | null): Promise<SpinPageState> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('spin_page_state', { p_code: code });
      if (error) return { team: false, campaign: null };
      return readSpinPageState(data);
   } catch {
      return { team: false, campaign: null };
   }
}

export async function takeCampaignLuckyTry(code: string, answer: number | null): Promise<CampaignLuckyResult> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('campaign_lucky_try', { p_code: code, p_answer: answer });
      if (error) return { ok: false, reason: 'error' };
      return readCampaignLucky(data);
   } catch {
      return { ok: false, reason: 'error' };
   }
}

/** The words for a refusal (never a reason the server did not give; never the banned words). */
export const CAMPAIGN_LUCKY_TEXT = {
   wrong_answer: 'Not quite. Read it once more and try again.',
   not_now: 'No lucky try right now. Come back another day.',
   campaign_over: 'This post’s lucky try has ended.',
   off: 'This has moved.',
   error: 'Something went wrong. Try again.'
} as const;
