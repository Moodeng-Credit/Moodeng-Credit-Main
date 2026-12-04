/**
 * External links configuration
 * Centralized storage for all external URLs used in the application
 */

export const EXTERNAL_LINKS = {
   telegram: {
      bot: `https://t.me/${'moodengnewbranchbot'}`,
      channel: `https://t.me/${import.meta.env.VITE_TELEGRAM_CHANNEL_USERNAME}`
   },
   worldcoin: {
      main: 'https://worldcoin.org/',
      docs: 'https://docs.worldcoin.org/',
      findOrb: 'https://world.org/find-orb',
      downloadApp: 'https://world.org/download',
      passportHelp:
         'https://support.world.org/hc/en-us/articles/39241733838227-I-m-having-issues-verifying-my-passport-national-ID-or-My-Number-Card'
   },
   social: {
      twitter: 'https://twitter.com/begfi',
      discord: 'https://discord.gg/begfi'
   },
   support: {
      messenger: 'https://m.me/61589106561061?ref=blocked_account',
      messengerDefaulted: 'https://m.me/61589106561061?ref=defaulted_loan',
      messengerKycTries: 'https://m.me/61589106561061?ref=kyc_tries_used',
      // Code never arrived (login). Android Chrome can't open m.me links, so Android uses messenger.com/t.
      messengerLoginCode: 'https://m.me/61589106561061?ref=login_code',
      messengerLoginCodeAndroid: 'https://www.messenger.com/t/61589106561061',
      // Questions about a proof-of-income send (/documents).
      messengerDocuments: 'https://m.me/61589106561061?ref=income_docs',
      // Proof of income sent as a photo in the chat (the photo picker didn't open): they send PROOF.
      messengerProof: 'https://m.me/61589106561061?ref=proof_photo',
      // Repaid before the loan's halfway day, so no food voucher: they can ask the team to unlock it.
      messengerEarlyReward: 'https://m.me/61589106561061?ref=early_reward',
      // Moo-Spin (/spin) with no spin left: they message SPIN, which reopens Messenger's 24 hours.
      messengerSpin: 'https://m.me/61589106561061?ref=spin',
      // A claimed voucher that never arrived: they paste our ready message into the chat.
      messengerVoucherHelp: 'https://m.me/61589106561061?ref=voucher_help',
      // New sign-ups paused (maintenance screen after sign-up): they can still talk to the team.
      messengerNewUserPause: 'https://m.me/61589106561061?ref=new_user_pause'
   },
   fund: {
      coinbaseOnramp: 'https://pay.coinbase.com/buy/select-asset',
      baseSolanaBridge: 'https://superbridge.app/base'
   }
} as const;

export type ExternalLinkCategory = keyof typeof EXTERNAL_LINKS;
