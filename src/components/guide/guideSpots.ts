// Where Moodeng's paw taps on each guide screenshot (GuideShot). All numbers are percent of the picture:
// x, y = the middle of the button the screenshot marks; rest = where the tip of the paw waits, beside or below the
// button and never on its words. moodeng.app/gcrypto and /pdax (public/*-guide.html) carry the same numbers in
// `data-spot`; guideShot.test.ts compares them.

export type GuideSpot = { x: number; y: number; rest: { x: number; y: number } };

const spot = (x: number, y: number, restX: number, restY: number): GuideSpot => ({ x, y, rest: { x: restX, y: restY } });

export const GUIDE_SPOTS: Readonly<Record<string, GuideSpot>> = {
   '/repay-guides/gcrypto/step1-topup.webp': spot(28.1, 89.7, 42, 93),
   '/repay-guides/gcrypto/step2-trade.webp': spot(84.6, 17.9, 88, 32),
   // Paste comes first on this card: the paste button at the end of the marked address box.
   '/repay-guides/gcrypto/step3-send.webp': spot(89.5, 93.5, 91, 79),
   '/repay-guides/pdax/step0a-cashin.webp': spot(12.5, 47.6, 16, 64),
   '/repay-guides/pdax/step3-markets.webp': spot(50.3, 87.7, 66, 90),
   // Two marks, search and the coin: "usdc" is already typed in the picture, and the wrong coin is the costly mistake.
   '/repay-guides/pdax/step4-usdcbase.webp': spot(50, 66.1, 56, 75),
   '/repay-guides/pdax/step5-buy.webp': spot(12.5, 41.5, 16, 52),
   '/repay-guides/pdax/step6-amount.webp': spot(50.8, 41.1, 57, 50.5),
   '/repay-guides/pdax/step7-send.webp': spot(88.6, 47.5, 90, 64),
   '/repay-guides/pdax/step8-coin.webp': spot(49.9, 54, 56, 66),
   // The paste button at the end of the marked box.
   '/repay-guides/pdax/step9-paste.webp': spot(79.8, 58.3, 88, 61.5),
   // The right end of the marked slider: that is Max.
   '/repay-guides/pdax/step10-max-send.webp': spot(84.3, 28.4, 89, 34),
   '/cashout-guides/gcrypto/step2-withdraw.webp': spot(72, 89.6, 86, 93),
   '/cashout-guides/maya/step1-crypto.webp': spot(62, 74.9, 76, 88),
   '/cashout-guides/maya/step2-more.webp': spot(87.8, 82.4, 91, 96),
   '/cashout-guides/maya/step3-receive.webp': spot(50.5, 16.8, 60, 38),
   '/cashout-guides/maya/step4-usdc.webp': spot(50.2, 80.3, 62, 86),
   '/cashout-guides/maya/step5-solana.webp': spot(50.1, 87.6, 62, 92),
   '/cashout-guides/maya/step6-copy.webp': spot(73.7, 75.8, 76, 84),
   '/cashout-guides/pdax/step0-deposit.webp': spot(63.2, 47.6, 66, 64),
   // These four are marked with a red arrow under the button, not a box.
   '/cashout-guides/pdax/step1-sell.webp': spot(29.3, 41, 43, 52),
   '/cashout-guides/pdax/step2-cashout.webp': spot(36.3, 45.5, 52, 61),
   '/cashout-guides/pdax/step4-amount.webp': spot(56, 47.8, 65, 60),
   '/cashout-guides/pdax/step5-account.webp': spot(50, 25, 64, 54),
   '/cashout-guides/pdax/step6-confirm.webp': spot(50.2, 65, 66, 75)
};

/** Pictures without a tap to show: nothing is marked, or the mark is around words to read. */
export const NO_SPOT: readonly string[] = [
   '/repay-guides/gcrypto/step4-confirm.webp',
   '/repay-guides/gcrypto/step5-processing.webp',
   '/repay-guides/pdax/step0b-instapay.webp',
   '/repay-guides/pdax/step0c-confirm.webp',
   '/cashout-guides/pdax/step3-bank.webp'
];

/** Motion off: the pressed paw stays on the button, a little towards `rest`, so more of the words can be read. */
export const STILL_SHARE = 0.25;
