// Borrower invites in Pandesal (invite_reward = pandesal, migration 20261201120000; spec 6t/6u): every line the
// invite screens show INSTEAD of "$2" / "+$20" when the server says the reward is Pandesal. In cash mode none of
// these is used: the screens render exactly as before (src/test/inviteShareOff.test.ts).
// Read with useLocalization().locale; anything other than 'fil' is English.
//
// NATIVE CHECK NEEDED: the Filipino (Taglish) here was written by the app team, not by a native speaker.
//
// Numbers are {placeholders} filled from the server (get_my_interest_refunds: rewardPandesal, bonusPandesal).
// Rules (test: src/test/inviteRewardPandesal.test.ts): both languages for every key, same placeholders; never
// money words ($, ₱, USDC, cash, wallet) and never bet / gamble / jackpot / cashback / win money.
import type { AffiliateReferral } from '@/lib/affiliateDashboard';
import type { MyInterestRefunds } from '@/lib/friendReferrals';

export type InviteLang = 'en' | 'fil';
export const inviteLang = (locale?: string | null): InviteLang => (locale === 'fil' ? 'fil' : 'en');

/** Pandesal amounts when the invite reward is Pandesal for this person; null = cash (today). */
export type PandesalInvite = { perFriend: number; bonus: number };
export const pandesalInviteOf = (
   d: Pick<MyInterestRefunds, 'inviteReward' | 'rewardPandesal' | 'bonusPandesal'> | null | undefined
): PandesalInvite | null => (d?.inviteReward === 'pandesal' ? { perFriend: d.rewardPandesal, bonus: d.bonusPandesal } : null);

/**
 * /affiliate: the Pandesal a friend's row shows (null = the row stays as today, in money or "no payout").
 * Only personal-code friends who were not added by hand; a friend already rewarded in Pandesal stays Pandesal
 * whatever the switch says now; one already paid or owed money stays money.
 */
export const rowPandesalAmount = (
   r: Pick<AffiliateReferral, 'personal' | 'claimed' | 'pandesal' | 'payout_status'>,
   pdl: PandesalInvite | null
): number | null => {
   if (!r.personal || r.claimed) return null;
   return r.pandesal ?? (pdl && !r.payout_status ? pdl.perFriend : null);
};

export const INVITE_STRINGS = {
   // Shark Fighter Card (/affiliate)
   perFriendLine: { en: '{n} Pandesal per friend who pays on time', fil: '{n} Pandesal sa bawat kaibigang nagbayad on time' },
   cardEarned: { en: '{f} of {e} friends · {n} Pandesal earned', fil: '{f} sa {e} na kaibigan · {n} Pandesal na naipon' },
   cardFull: { en: 'Card full! +{b} Pandesal bonus 🎁', fil: 'Puno na ang card! +{b} Pandesal bonus 🎁' },
   cardToGo: { en: '{t} more → +{b} Pandesal bonus 🎁', fil: '{t} pa → +{b} Pandesal bonus 🎁' },
   bonusCell: { en: '+{b}', fil: '+{b}' },
   // dashboard strip
   miniEach: { en: '{f} of {e} · {n} Pandesal each', fil: '{f} sa {e} · {n} Pandesal bawat isa' },
   miniAria: {
      en: 'Shark Fighter Card: {f} of {e} friends. {n} Pandesal per friend who pays on time.',
      fil: 'Shark Fighter Card: {f} sa {e} na kaibigan. {n} Pandesal sa bawat kaibigang nagbayad on time.'
   },
   // How to invite, step 4
   stepBody: { en: 'You get a stamp + {n} Pandesal 🎉', fil: 'May stamp ka + {n} Pandesal 🎉' },
   // Paid screen card ("Spread the word")
   unlockedLine: { en: 'Friend pays on time = {n} Pandesal for you', fil: 'Kaibigang nagbayad on time = {n} Pandesal para sa iyo' },
   unlockedCount: { en: '{f} of {e} · {e}th stamp = +{b} Pandesal bonus', fil: '{f} sa {e} · ika-{e} na stamp = +{b} Pandesal bonus' },
   // the claim on the card
   claim: { en: 'Claim {n} Pandesal', fil: 'Kunin ang {n} Pandesal' },
   claiming: { en: 'One moment…', fil: 'Sandali lang…' },
   claimed: { en: '+{n} Pandesal is yours 🥖', fil: 'Sa iyo na ang +{n} Pandesal 🥖' },
   notNow: { en: 'Your Pandesal is waiting. Try again later.', fil: 'Naghihintay ang Pandesal mo. Subukan ulit mamaya.' },
   failed: { en: 'That didn’t work. Try again.', fil: 'Hindi gumana. Subukan ulit.' },
   // /affiliate hero, code ticket, friends list, add a friend (personal code only)
   heroBig: { en: 'EARN {n} PANDESAL', fil: '{n} PANDESAL PARA SA IYO' },
   heroSub: { en: 'for every friend who pays on time', fil: 'sa bawat kaibigang nagbayad on time' },
   stubUnit: { en: 'Pandesal per friend who pays on time', fil: 'Pandesal sa bawat kaibigang nagbayad on time' },
   friendsHead: {
      en: 'Signed up → Approved → Has a loan → Paid on time = {n} Pandesal for you',
      fil: 'Nag-sign up → Approved → May loan → Nagbayad on time = {n} Pandesal para sa iyo'
   },
   friendsEmpty: {
      en: 'Share your code to earn your first {n} Pandesal',
      fil: 'I-share ang code mo para makuha ang unang {n} Pandesal mo'
   },
   addFriendNote: {
      en: 'We’ll find them. If they joined in the last 30 days, you get {n} Pandesal when they pay on time.',
      fil: 'Hahanapin namin sila. Kung sumali sila sa nakaraang 30 araw, may {n} Pandesal ka kapag nagbayad sila on time.'
   },
   pill: { en: '+{n} Pandesal', fil: '+{n} Pandesal' },
   pillLocked: { en: '{n} Pandesal locked', fil: '{n} Pandesal naka-lock' },
   hintGot: { en: 'They paid on time: {n} Pandesal for you 🥖', fil: 'Nagbayad sila on time: {n} Pandesal para sa iyo 🥖' },
   hintWaiting: {
      en: 'They paid on time: claim your {n} Pandesal on your card',
      fil: 'Nagbayad sila on time: kunin ang {n} Pandesal sa card mo'
   },
   hintBorrowed: {
      en: 'You get {n} Pandesal only if they pay on time',
      fil: 'Makukuha mo lang ang {n} Pandesal kapag nagbayad sila on time'
   },
   hintEarly: {
      en: 'Paid more than 2 weeks before it was due — doesn’t count. If they pay their next loan in its last 2 weeks, you get {n} Pandesal.',
      fil: 'Nagbayad nang higit 2 linggo bago ang due — hindi bilang. Kung bayaran nila ang susunod na loan sa huling 2 linggo nito, may {n} Pandesal ka.'
   },
   hintLocked: {
      en: 'They paid on time. Repay a loan of your own to unlock your {n} Pandesal',
      fil: 'Nagbayad sila on time. Magbayad ng sarili mong loan para ma-unlock ang {n} Pandesal mo'
   },
   // Account menu / Request Board entry
   earnLabel: { en: 'Earn Pandesal per friend', fil: 'Pandesal sa bawat kaibigan' },
   // Before-approval perk line (ConnectStep)
   perk: { en: 'Pandesal for every friend who pays on time', fil: 'Pandesal sa bawat kaibigang nagbayad on time' }
} as const satisfies Record<string, { en: string; fil: string }>;

export type InviteKey = keyof typeof INVITE_STRINGS;

export const inviteText = (lang: InviteLang, key: InviteKey, vars: Record<string, string | number> = {}): string =>
   INVITE_STRINGS[key][lang].replace(/\{([a-z])\}/g, (m, k: string) => (vars[k] === undefined ? m : String(vars[k])));
