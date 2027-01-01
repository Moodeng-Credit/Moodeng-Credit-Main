// Measurement for the lessons and games (spec 6m addendum): one server row per attempt, keyed to the account.
// The client sends `start` when a step opens and `finish` / `abandon` when it ends, through
// public.base_lesson_event(p jsonb). This file builds those payloads; the server validates them again and caps
// their size, so a bad payload is dropped there, never trusted.

import type { BaseApp } from '@/views/baseLessons/networks';
import type { BaseLang } from '@/views/baseLessons/strings';

export type BaseKind = 'lesson' | 'pinball' | 'basket' | 'cashout_tick' | 'repay_reminder';
export type BaseShownAt = 'cashout' | 'repay' | 'play';
export type BaseAction = 'start' | 'finish' | 'abandon';

export const MAX_WRONG = 40;
export const MAX_ANSWERS = 40;
export const MAX_PANELS = 12;

export type BaseAttemptLog = {
   wrong: { net: string; at: string }[];
   answers: { q: number; pick: string; ok: boolean }[];
   checkTries: number;
   readAgain: number;
   panels: { i: number; ms: number }[];
   tapVersion: boolean;
};

/** Cards read so far, and the question they were on (0-2; null = still reading). */
export type LeftAt = { card: number; question: number | null };

export type BaseEventInput = {
   action: BaseAction;
   attemptId?: string | null;
   kind: BaseKind;
   where: BaseShownAt;
   app?: BaseApp | null;
   replay?: boolean;
   lang: BaseLang;
   device?: string;
   seconds?: number;
   log?: Partial<BaseAttemptLog>;
   /** Only for 'abandon': where they were. */
   left?: LeftAt;
};

export type BaseEventPayload = {
   action: BaseAction;
   attempt_id?: string;
   kind: BaseKind;
   where: BaseShownAt;
   app: BaseApp | null;
   replay: boolean;
   lang: BaseLang;
   device: string;
   seconds?: number;
   wrong?: { net: string; at: string }[];
   answers?: { q: number; pick: string; ok: boolean }[];
   check_tries?: number;
   read_again?: number;
   panels?: { i: number; ms: number }[];
   tap_version?: boolean;
   left_card?: number;
   left_question?: number | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const word = (s: unknown, max = 24) =>
   String(s ?? '')
      .replace(/[^A-Za-z0-9_]/g, '')
      .slice(0, max);
const int = (n: unknown, max: number) => {
   const v = Math.round(Number(n));
   return Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0;
};

export function newAttemptLog(): BaseAttemptLog {
   return { wrong: [], answers: [], checkTries: 0, readAgain: 0, panels: [], tapVersion: false };
}

export function buildBaseLessonEvent(input: BaseEventInput): BaseEventPayload {
   const out: BaseEventPayload = {
      action: input.action,
      kind: input.kind,
      where: input.where,
      app: input.app === 'GCrypto' || input.app === 'PDAX' ? input.app : null,
      replay: Boolean(input.replay),
      lang: input.lang === 'fil' ? 'fil' : 'en',
      device: word(input.device, 40)
   };
   if (input.attemptId && UUID.test(input.attemptId)) out.attempt_id = input.attemptId;
   if (input.action === 'start') return out;
   out.seconds = Math.round(Math.max(0, Math.min(86400, Number(input.seconds) || 0)) * 10) / 10;
   const log = input.log ?? {};
   if (log.wrong?.length) out.wrong = log.wrong.slice(0, MAX_WRONG).map((w) => ({ net: word(w.net), at: word(w.at) }));
   if (log.answers?.length) out.answers = log.answers.slice(0, MAX_ANSWERS).map((a) => ({ q: int(a.q, 9), pick: word(a.pick), ok: Boolean(a.ok) }));
   if (log.checkTries) out.check_tries = int(log.checkTries, 999);
   if (log.readAgain) out.read_again = int(log.readAgain, 999);
   if (log.panels?.length) out.panels = log.panels.slice(0, MAX_PANELS).map((p) => ({ i: int(p.i, 20), ms: int(p.ms, 3_600_000) }));
   if (log.tapVersion) out.tap_version = true;
   if (input.action === 'abandon' && input.left) {
      out.left_card = int(input.left.card, MAX_PANELS);
      out.left_question = input.left.question === null ? null : int(input.left.question, 2);
   }
   return out;
}

/** "android", "ios" or "desktop", plus the in-app browser if any (fb, messenger, instagram, tiktok). No ids. */
export function deviceHint(ua: string | undefined | null): string {
   const u = ua ?? '';
   const os = /iPhone|iPad|iPod/i.test(u) ? 'ios' : /Android/i.test(u) ? 'android' : 'desktop';
   const app = /FBAN\/Messenger|FBOP\/80|MessengerForiOS|Orca-Android/i.test(u)
      ? 'messenger'
      : /FBAN|FBAV|FB_IAB/i.test(u)
        ? 'fb'
        : /Instagram/i.test(u)
          ? 'instagram'
          : /musical_ly|TikTok|BytedanceWebview/i.test(u)
            ? 'tiktok'
            : '';
   return app ? `${os}_${app}` : os;
}
