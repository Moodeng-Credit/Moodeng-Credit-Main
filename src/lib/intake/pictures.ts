import { useEffect, useRef } from 'react';

import type { CardId } from '@/lib/intake/cards';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Income question pictures (design 2026-11-29, "warm layer" prototype): every income card gets a painted scene
// behind its header and its own Moodeng pose. Pictures only: no words change, alt text is empty.
// Switch telegram_bot_settings 'intake_pictures' = off (default) | test | on (+ intake_pictures_test_user_ids),
// asked through intake_pictures_state() (migration 20261201213000). Off, failing or missing = today's header.

export type IntakeScene = 'steps' | 'earn' | 'lantern' | 'home' | 'dusk' | 'bay' | 'hill' | 'fiesta';
export type IntakePicture = { scene: IntakeScene; pose: string };

/**
 * The prototype's table (intake-warm/work/warm.js), keyed by the live card ids: its `income` is `band`, its
 * `payslip` is `proof`. sales / mismatch / mismatch2 are not in the prototype: sales takes the income scene with the
 * "grow" pose, the two "help us understand" cards the thinking pose on the proof scene.
 */
export const INTAKE_PICTURES: Record<CardId | 'start', IntakePicture> = {
   start: { scene: 'steps', pose: 'app-hello' },
   work: { scene: 'earn', pose: 'h-job' },
   famwho: { scene: 'lantern', pose: 'h-frames' },
   famoften: { scene: 'lantern', pose: 'h-calendar' },
   famwhen: { scene: 'lantern', pose: 'h-clock' },
   payday: { scene: 'earn', pose: 'h-calendar' },
   worktime: { scene: 'earn', pose: 'h-clock' },
   sales: { scene: 'earn', pose: 'h-grow' },
   band: { scene: 'earn', pose: 'h-income' },
   side: { scene: 'earn', pose: 'h-grow' },
   proof: { scene: 'steps', pose: 'h-paper' },
   mismatch: { scene: 'steps', pose: 'h-think' },
   mismatch2: { scene: 'steps', pose: 'h-think' },
   rent: { scene: 'home', pose: 'h-house' },
   bills: { scene: 'home', pose: 'h-bulb' },
   billsby: { scene: 'home', pose: 'h-think' },
   late: { scene: 'home', pose: 'h-calm' },
   debts: { scene: 'dusk', pose: 'h-piggy' },
   appdebt: { scene: 'dusk', pose: 'h-apps' },
   bill: { scene: 'steps', pose: 'h-camera' },
   gcash: { scene: 'steps', pose: 'h-phone' },
   // SIGN-UP PAYROLL PATH (switch signup_payroll_path): existing poses, no new art.
   jobkind: { scene: 'earn', pose: 'h-job' },
   payroute: { scene: 'earn', pose: 'h-calendar' },
   // Part 2 (20261220190000): "Who pays you?" and a client abroad, existing poses.
   payer: { scene: 'earn', pose: 'h-job' },
   abroad: { scene: 'earn', pose: 'h-phone' },
   paymatch: { scene: 'steps', pose: 'h-think' },
   famsend: { scene: 'lantern', pose: 'h-frames' },
   famname: { scene: 'lantern', pose: 'h-heart' },
   g1: { scene: 'bay', pose: 'h-calm' },
   g2: { scene: 'bay', pose: 'h-calm' },
   people: { scene: 'lantern', pose: 'h-heart' },
   purpose: { scene: 'hill', pose: 'h-list' },
   payback: { scene: 'hill', pose: 'h-step' },
   backup: { scene: 'dusk', pose: 'h-note' },
   // FULL LIST (rules.full_list): lending apps used before, the lending-app card's own picture.
   apphist: { scene: 'dusk', pose: 'h-apps' },
   // EVIDENCE cards (switch evidence_signup): existing poses only.
   jobstart: { scene: 'earn', pose: 'h-calendar' },
   lands: { scene: 'earn', pose: 'h-phone' },
   gcredit: { scene: 'dusk', pose: 'h-apps' },
   gscore: { scene: 'steps', pose: 'h-phone' },
   // EVIDENCE business branch (switch evidence_business): existing poses only.
   biztype: { scene: 'earn', pose: 'h-grow' },
   biz0: { scene: 'steps', pose: 'h-camera' },
   biz1: { scene: 'steps', pose: 'h-camera' },
   biz2: { scene: 'steps', pose: 'h-camera' },
   biz3: { scene: 'steps', pose: 'h-camera' },
   bizq0: { scene: 'earn', pose: 'h-income' },
   bizq1: { scene: 'earn', pose: 'h-think' },
   permit: { scene: 'steps', pose: 'h-paper' },
   bizp: { scene: 'steps', pose: 'h-camera' },
   bizc: { scene: 'steps', pose: 'h-note' },
   apps: { scene: 'steps', pose: 'h-phone' }
};

const DIR = '/intake-interview';
export const sceneSrc = (p: IntakePicture) => `${DIR}/bg-${p.scene}.webp`;
export const poseSrc = (p: IntakePicture) => `${DIR}/${p.pose}.webp`;
export const intakePicture = (card: CardId | 'start'): IntakePicture | null => INTAKE_PICTURES[card] ?? null;

// ── The switch ──────────────────────────────────────────────────────────────────────────────────────
// Asked once per page load; the answer is kept here. A card never changes its header while it is open (a late
// answer would move a one-tap card's options under a finger): the answer is taken when a card first appears.
let answer: boolean | null = null;
let asking: Promise<boolean> | null = null;

/** intake_pictures_state(): true only when the switch is on (or test, for this person). Error / missing → false. */
export function loadIntakePictures(): Promise<boolean> {
   if (answer !== null) return Promise.resolve(answer);
   if (!asking) {
      asking = Promise.resolve()
         .then(() => getSupabaseBrowserClient().rpc('intake_pictures_state' as never))
         .then(({ data, error }) => !error && data === true)
         .catch(() => false)
         .then((on) => {
            answer = on;
            return on;
         });
   }
   return asking;
}

/** Tests: forget the answer. */
export const resetIntakePictures = () => {
   answer = null;
   asking = null;
};

/**
 * Show pictures on this card? Starts asking when `enabled` (a pre-screening token); the answer known when the card
 * (`key`) first rendered holds until the next card.
 */
export function useIntakePictures(enabled: boolean, key: string): boolean {
   useEffect(() => {
      if (enabled) void loadIntakePictures();
   }, [enabled]);
   const held = useRef<{ key: string; on: boolean } | null>(null);
   if (held.current?.key !== key) held.current = { key, on: enabled && answer === true };
   return held.current.on;
}
