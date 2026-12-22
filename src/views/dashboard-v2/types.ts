import type { MyRewards } from '@/lib/friendReferrals';

export type MoodengTierId = 'rookie' | 'rising' | 'prime' | 'apex';

/** Figma "slicing" frame: waiting for a loan (or unverified) / has a loan / repaid. */
export type MoodengMood = 'waiting' | 'loan' | 'repaid';

export type DashboardV2MilestoneStatus = 'next' | 'unlocked' | 'locked';

export interface DashboardV2Milestone {
   id: string;
   title: string;
   reward: string;
   status: DashboardV2MilestoneStatus;
   /** Voucher-style reward row (yellow highlight + coupon icon in the design). */
   isVoucher: boolean;
   /** Pandesal (Trust Points) awarded; the voucher milestone also carries its points. */
   points: number;
   /** Highest-value milestone — gets the "Top Reward" badge and the yellow highlight. */
   isTopReward: boolean;
   actionLabel?: string;
   actionTo?: string;
}

export interface DashboardV2Due {
   id: string;
   amount: number;
   daysRemaining: number;
   /** When the loan becomes overdue (end of the due day in the borrower's zone), ISO. */
   deadline: string;
   /** From when paying it counts for food vouchers (the loan's halfway day), ISO; null when unknown. */
   rewardFrom?: string | null;
   /** End of the loan's FINAL due day (a two-payment loan's last part): the limit window ends here. */
   finalDeadline?: string | null;
   /** The zone its due day is measured in, for showing dates. */
   zone?: string;
   /** When the money was sent, ISO (repaying within 48h of this never raises the limit). */
   fundedAt?: string | null;
   /** Amount borrowed, USD (a full-limit loan is the one that levels up). */
   principal?: number;
   lenderName: string;
   isOverdue: boolean;
}

export interface CreditLevelHint {
   /** Rendered in the accent color, e.g. "$13.32". */
   highlight: string;
   /** Rendered muted, e.g. " left to LV.2". */
   rest: string;
}

export interface DashboardV2Model {
   firstName: string;
   daysLive: number;
   isVerified: boolean;
   pandesal: number;
   tier: MoodengTierId;
   mood: MoodengMood;
   creditLevel: number;
   /** Current borrowing limit in USD (0 until verified). The usable one: never above my_pace's limit (spec 6f). */
   creditLimit: number;
   /** my_pace's limit is below the stored one (or has not answered yet): show the limit, never a "next loan" promise. */
   paceCapped?: boolean;
   /** How much of the limit open loans and live requests are using right now, in USD. */
   creditInUse: number;
   creditHint: CreditLevelHint;
   showConnectWallet: boolean;
   /** A funded loan is waiting to be cashed out and there is no instant wallet (whose balance card owns Cash out). */
   showWithdraw: boolean;
   /** The three milestones the dashboard card shows. */
   milestones: DashboardV2Milestone[];
   /** Every borrower milestone, in order, for the All Milestones page. */
   allMilestones: DashboardV2Milestone[];
   /** Pandesal needed for the next Moodeng tier, or null at Apex. */
   pandesalGoal: number | null;
   /** The borrower's generated invite code (e.g. SDOIVU01381), or null until it loads / when signed out. */
   referralCode: string | null;
   /** True when the invite code or rewards could not be loaded (e.g. the backend is not deployed yet). */
   referralUnavailable?: boolean;
   /** True while the invite code / rewards are still loading from the database. */
   referralLoading?: boolean;
   /** Voucher rewards as computed by the database (what can be claimed, and claim statuses). */
   rewards: MyRewards;
   summary: {
      repaymentsTotal: number;
      active: number;
      pending: number;
      defaulted: number;
   };
   dues: DashboardV2Due[];
   /** A loan they already paid to someone who pretended to be us: not in `dues`, and the home says they don't have to pay it. */
   paidToScammer?: boolean;
   hasOverdue: boolean;
   insightsHref: string;
}

export type DashboardV2PreviewState =
   | 'real'
   | 'unverified'
   | 'verified'
   | 'noLoan'
   | 'defaulted'
   | 'rewarded'
   | 'voucherSent'
   | 'voucherMissing'
   | 'demo';

export type DashboardV2Language = 'en' | 'fil';
