// "It must be Base" lessons and games: every borrower string, English + Filipino (Taglish).
// Per-feature copy table read with useLocalization().locale (see src/components/mecha/mechaCopy.ts);
// any locale other than 'fil' gets English. Indonesian users never see these screens.
//
// NATIVE CHECK NEEDED: the Taglish comes from the tested prototype (scratchpad base-cards/strings.txt)
// and has not been read by a native speaker. Keys marked NEW were added in the app port (Skip for now,
// Read the lesson again) and were never in the prototype.
//
// Rules (test: src/test/baseLessonsStrings.test.ts): every key has both languages; never the word
// "wallet" (say "your Moodeng app"); the consequence line is exactly LOST_LINE.

export type BaseLang = 'en' | 'fil';

export const LOST_LINE = "Wrong network = money lost. We can't get it back.";

export const BASE_STRINGS = {
   lost: { en: LOST_LINE, fil: 'Maling network = wala na ang pera. Hindi na namin mababawi.' },
   yourApp: { en: 'Your Moodeng app', fil: 'Moodeng app mo' },
   lostShort: { en: 'lost', fil: 'wala na' },
   continue: { en: 'Continue', fil: 'Tuloy' },
   next: { en: 'Next', fil: 'Susunod' },
   done: { en: 'Done', fil: 'Tapos na' },
   readOnce: { en: 'Read this once', fil: 'Basahin muna ito' },
   onlyBaseStops: { en: 'Only the BASE jeep stops at your Moodeng app.', fil: 'BASE na jeep lang ang humihinto sa Moodeng app mo.' },
   startCheck: { en: 'Start the check', fil: 'Simulan ang check' },
   loadingCheck: { en: 'Loading the Base check…', fil: 'Nilo-load ang Base check…' },
   readAgain: { en: 'Read again', fil: 'Basahin ulit' },
   quickCheck: { en: 'Quick check', fil: 'Mabilis na check' },
   whichNetwork: { en: 'Which network?', fil: 'Aling network?' },
   tapJeepThatStops: { en: 'Tap the jeep that stops at your Moodeng app.', fil: 'I-tap ang jeep na humihinto sa Moodeng app mo.' },
   yesBase: { en: 'Yes! Base.', fil: 'Tama! Base.' },
   thisScreenIs: { en: 'This screen is…', fil: 'Ang screen na ito ay…' },
   lookNameNextToCoin: { en: 'Look at the name next to the coin.', fil: 'Tingnan ang pangalan sa tabi ng coin.' },
   lookCoinName: { en: 'Look at the coin name.', fil: 'Tingnan ang pangalan ng coin.' },
   wrongNetwork: { en: 'Wrong network', fil: 'Maling network' },
   okToUse: { en: 'OK to use', fil: 'Puwedeng gamitin' },
   zoomedIn: { en: 'Zoomed in', fil: 'Naka-zoom' },
   altPdaxWorldchain: { en: 'A PDAX screen that says USDC Worldchain', fil: 'PDAX screen na may nakasulat na USDC Worldchain' },
   lookAgainWorldchain: { en: 'Look again. It says Worldchain, not Base.', fil: 'Tingnan ulit. Worldchain ang nakasulat, hindi Base.' },
   yesWorldchainNotBase: { en: 'Yes. Worldchain is not Base. Do not use it.', fil: 'Tama. Hindi Base ang Worldchain. Huwag gamitin.' },
   lookAgainUsdcbase: { en: 'Look again. It says USDCBASE. That is Base.', fil: 'Tingnan ulit. USDCBASE ang nakasulat. Base yan.' },
   yesUsdcbaseOk: { en: 'Yes. USDCBASE is Base. OK to use.', fil: 'Tama. Base ang USDCBASE. Puwedeng gamitin.' },
   whichOnePick: { en: 'Which one do you pick?', fil: 'Alin ang pipiliin mo?' },
   yesUsdcbaseIsBase: { en: 'Yes! USDCBASE = USDC on Base.', fil: 'Tama! USDCBASE = USDC sa Base.' },
   notPlainUsdc: {
      en: 'Not plain USDC. That is Ethereum. The money gets stuck. Pick USDCBASE.',
      fil: 'Hindi yung USDC lang. Ethereum yan. Maiipit ang pera. USDCBASE ang piliin.'
   },
   gotIt: { en: 'You got it. Base only.', fil: 'Kuha mo na. Base lang.' },
   moodengHappy: { en: 'Moodeng is happy', fil: 'Masaya si Moodeng' },
   beforePayBack: { en: 'Before you pay back', fil: 'Bago ka magbayad' },
   slideToConfirm: { en: 'Slide Base to confirm', fil: 'I-slide para i-confirm' },
   tapAgainToConfirm: { en: 'Tap again to confirm', fil: 'I-tap ulit para i-confirm' },
   alwaysBase: { en: 'Base. Always Base.', fil: 'Base. Laging Base.' },
   showMyAddress: { en: 'Show my Moodeng address', fil: 'Ipakita ang Moodeng address ko' },
   beforeCashOut: { en: 'Before you cash out', fil: 'Bago ka mag-cash out' },
   missedTryAgain: { en: 'Missed. Try again.', fil: 'Sablay. Ulitin.' },
   continueToCashOut: { en: 'Continue to cash out', fil: 'Tuloy sa cash out' },
   yesOnlyBaseStops: { en: 'Yes. Only BASE stops at your Moodeng app.', fil: 'Tama. BASE lang ang humihinto sa Moodeng app mo.' },
   iUnderstand: { en: 'I understand', fil: 'Naiintindihan ko' },
   cashOut: { en: 'Cash out', fil: 'Mag-cash out' },
   checkIsItBase: { en: 'Check: is it Base?', fil: 'Check: Base ba ito?' },
   iChoseBasePdax: { en: 'I chose Base (USDCBASE)', fil: 'Base (USDCBASE) ang pinili ko' },
   iChoseBaseGcrypto: { en: 'I chose USDC (Base)', fil: 'USDC (Base) ang pinili ko' },
   payBack: { en: 'Pay back', fil: 'Magbayad' },
   whichNetworkSend: { en: 'Which network will you send on?', fil: 'Sa aling network ka magpapadala?' },
   tapToSeeAddress: { en: 'Tap it to see your Moodeng address.', fil: 'I-tap para makita ang Moodeng address mo.' },
   yesBaseOnly: { en: 'Yes. Base only.', fil: 'Tama. Base lang.' },
   yourAddress: { en: 'Your Moodeng address', fil: 'Moodeng address mo' },
   hiddenUntilPick: { en: 'Hidden until you pick', fil: 'Nakatago hanggang pumili ka' },
   sendUsdcbaseOnly: { en: 'Send USDCBASE only', fil: 'USDCBASE lang ang ipadala' },
   soundOn: { en: 'Sound on', fil: 'May tunog' },
   soundOff: { en: 'Sound off', fil: 'Walang tunog' },
   whichApp: { en: 'Which app do you use?', fil: 'Aling app ang gamit mo?' },
   tapOne: { en: 'Tap one.', fil: 'Pumili ng isa.' },
   // NEW 2026-12-23: under the answers of every question, until they tap one. Native check.
   tapToAnswer: { en: '👆 Tap one to answer', fil: '👆 Mag-tap ng isa para sumagot' },
   inGcash: { en: 'in GCash', fil: 'sa GCash' },
   usdcIsMoney: {
      en: 'USDC is your money. The network is the jeep it rides.',
      fil: 'Ang USDC ay pera mo. Ang network ang jeep na sinasakyan nito.'
   },
   gcryptoPick: { en: 'In GCrypto, pick USDC (Base).', fil: 'Sa GCrypto, USDC (Base) ang piliin.' },
   gcryptoAlsoShown: { en: 'It is also shown as USDCBASE. Same coin.', fil: 'USDCBASE din ang tawag dito. Parehong coin.' },
   altGcryptoUsdcBase: { en: 'A GCrypto screen that says USDC (Base)', fil: 'GCrypto screen na may nakasulat na USDC (Base)' },
   altGcryptoUsdcbase: { en: 'A GCrypto screen that says USDCBASE', fil: 'GCrypto screen na may nakasulat na USDCBASE' },
   pdaxMany: { en: 'PDAX shows many USDC.', fil: 'Maraming USDC sa PDAX.' },
   pdaxOnlyBase: { en: 'Only the one that says Base.', fil: 'Yung may nakasulat na Base lang.' },
   altPdaxList: { en: 'The PDAX list with four kinds of USDC', fil: 'Listahan sa PDAX na may apat na klase ng USDC' },
   thisOneWrong: { en: 'This one is wrong.', fil: 'Mali ang isang ito.' },
   saysWorldchain: { en: 'It says Worldchain. Not Base.', fil: 'Worldchain ang nakasulat. Hindi Base.' },
   readCardsHint: {
      en: 'Read the cards, then answer 3 quick questions.',
      fil: 'Basahin ang mga card, tapos sagutin ang 3 mabilis na tanong.'
   },
   swipeToRead: { en: 'Short cards. Swipe to read.', fil: 'Maiikling card. I-swipe para basahin.' },
   pinballHow: {
      en: 'Pull the plunger down. Get the coin into BASE 2 times.',
      fil: 'Hilahin ang plunger. Ipasok ang coin sa BASE, 2 beses.'
   },
   tapVersion: { en: 'Tap version', fil: 'Bersyong tap' },
   tap: { en: 'tap', fil: 'i-tap' },
   holdToLaunch: { en: 'Hold to launch', fil: 'Pindutin para i-launch' },
   drained: { en: 'Down the middle. Launch again. No problem.', fil: 'Nahulog sa gitna. I-launch ulit. Ayos lang.' },
   launchAgain: { en: 'Launch again.', fil: 'I-launch ulit.' },
   pinballOneOfTwo: { en: 'Yes! BASE. 1 of 2. The lanes moved.', fil: 'Tama! BASE. 1 sa 2. Lumipat ang mga lane.' },
   pinballTapHow: { en: 'Tap the BASE jeep. 2 times. The jeeps move.', fil: 'I-tap ang BASE na jeep. 2 beses. Lumilipat ang mga jeep.' },
   pinballAria: {
      en: 'Pinball. Left half moves the left flipper, right half the right flipper.',
      fil: 'Pinball. Kaliwang bahagi para sa kaliwang flipper, kanang bahagi para sa kanang flipper.'
   },
   basketHow: {
      en: 'Push the BASE sign off the shelf into the basket. 3 times.',
      fil: 'Itulak ang BASE na karatula mula sa istante papunta sa basket. 3 beses.'
   },
   basketAria: {
      en: 'Push game. Push the BASE sign off the shelf into the basket.',
      fil: 'Laro ng pagtulak. Itulak ang BASE na karatula mula sa istante papunta sa basket.'
   },
   basketTapHow: {
      en: 'Tap the BASE sign. 3 times. The signs move.',
      fil: 'I-tap ang BASE na karatula. 3 beses. Lumilipat ang mga karatula.'
   },
   nowConfirm: { en: 'Now confirm. Slide BASE to the right.', fil: 'Ngayon, i-confirm. I-slide ang BASE pakanan.' },
   tossHow: { en: 'Hold the coin. Let go to toss it into the BASE jeep.', fil: 'Pindutin ang coin. Bitawan para ihagis sa BASE na jeep.' },
   tossAria: { en: 'Toss game. Hold the coin, then let go.', fil: 'Laro ng paghagis. Pindutin ang coin, tapos bitawan.' },
   tossGap: { en: 'Missed. Wait for the BASE jeep.', fil: 'Sablay. Hintayin ang BASE na jeep.' },
   tossHigh: { en: 'Too far. Let go a bit sooner.', fil: 'Sobrang layo. Bitawan nang mas maaga.' },
   tossLow: { en: 'Not far enough. Hold a bit longer.', fil: 'Kulang ang layo. Pindutin nang mas matagal.' },
   tapBaseJeep: { en: 'Tap the BASE jeep.', fil: 'I-tap ang BASE na jeep.' },
   play: { en: 'Play', fil: 'Laro' },
   playAgain: { en: 'Play again', fil: 'Laro ulit' },
   back: { en: 'Back', fil: 'Bumalik' },
   tossTitle: { en: 'Toss your money onto the BASE jeep', fil: 'Ihagis ang pera mo sa BASE na jeep' },
   playTitle: { en: 'Play and stay sharp', fil: 'Maglaro para laging alerto' },
   playSub: { en: 'Three short games. Base only, every time.', fil: 'Tatlong maikling laro. Base lang, palagi.' },
   pinball: { en: 'Pinball', fil: 'Pinball' },
   pinballSub: { en: 'Get the coin into the BASE lane', fil: 'Ipasok ang coin sa BASE na lane' },
   basket: { en: 'Basket', fil: 'Basket' },
   basketSub: { en: 'Push the BASE sign into the basket', fil: 'Itulak ang BASE na karatula sa basket' },
   coinToss: { en: 'Coin toss', fil: 'Hagis-coin' },
   coinTossSub: { en: 'Land the coin in the BASE jeep', fil: 'Ihulog ang coin sa BASE na jeep' },
   // NEW in the app port (not in the prototype): native check.
   skipForNow: { en: 'Skip for now', fil: 'Laktawan muna' },
   // NEW 2026-12-02 (owner): they type the network to finish the quiz. Native check.
   typeNetworkHere: { en: 'Type the network here', fil: 'I-type dito ang network' },
   typeToFinish: { en: 'Type it to finish.', fil: 'I-type para matapos.' },
   typedNotBase: {
      en: 'Not that one. Only Base reaches your Moodeng app. Type Base.',
      fil: 'Hindi yan. Base lang ang umaabot sa Moodeng app mo. I-type ang Base.'
   },
   playRow: { en: 'Base games', fil: 'Mga Base na laro' },
   // NEW 2026-12-03 (owner): after typing Base they pick the app they will send from and see where Base is in it.
   // Native check.
   howSend: { en: 'How will you send it?', fil: 'Paano mo ipapadala?' },
   tapYourApp: { en: 'Tap the app you will pay from.', fil: 'I-tap ang app na gagamitin mo sa pagbayad.' },
   otherApp: { en: 'Other app', fil: 'Ibang app' },
   binancePick: { en: 'In Binance, pick Network: Base.', fil: 'Sa Binance, Network: Base ang piliin.' },
   binancePath: { en: 'Withdraw → USDC → Network → Base.', fil: 'Withdraw → USDC → Network → Base ang piliin.' },
   otherPick: { en: 'In your app, pick the network called Base.', fil: 'Sa app mo, ang network na Base ang piliin.' },
   noBaseStop: { en: 'No Base? Stop. Message us first.', fil: 'Walang Base? Huwag ituloy. Mag-message muna sa amin.' },
   changeApp: { en: 'Change app', fil: 'Palitan ang app' }
} as const satisfies Record<string, Record<BaseLang, string>>;

export type BaseStringKey = keyof typeof BASE_STRINGS;

// Strings with a network or app name inside (the prototype's TLR patterns).
export const BASE_PATTERNS = {
   checkNofThree: { en: (n: number) => `Check ${n} of 3`, fil: (n: number) => `Check ${n} sa 3` },
   notNetLost: {
      en: (net: string) => `Not ${net}. Money sent there is lost. Try again.`,
      fil: (net: string) => `Hindi ${net}. Mawawala ang perang ipapadala doon. Ulitin.`
   },
   notCoinIs: {
      en: (coin: string, net: string) => `Not ${coin}. That is ${net}. Pick USDCBASE.`,
      fil: (coin: string, net: string) => `Hindi ${coin}. ${net} yan. USDCBASE ang piliin.`
   },
   caughtNofThree: { en: (n: number) => `Caught ${n} of 3`, fil: (n: number) => `Nasalo: ${n} sa 3` },
   networkInName: {
      en: (app: string) => `In ${app} the network is in the name.`,
      fil: (app: string) => `Sa ${app}, nasa pangalan ang network.`
   },
   jeepIsLost: {
      en: (net: string) => `That jeep is ${net}. Money sent there is lost.`,
      fil: (net: string) => `${net} ang jeep na yan. Mawawala ang pera roon.`
   },
   pasteYourAddress: { en: (app: string) => `Paste your ${app} address`, fil: (app: string) => `I-paste ang ${app} address mo` }
} as const;

export type BaseCopy = { [K in BaseStringKey]: string } & {
   [K in keyof typeof BASE_PATTERNS]: (typeof BASE_PATTERNS)[K]['en'];
} & { lang: BaseLang };

const cache: Partial<Record<BaseLang, BaseCopy>> = {};

export function baseLangOf(locale: string | null | undefined): BaseLang {
   return locale === 'fil' ? 'fil' : 'en';
}

export function baseCopy(lang: BaseLang): BaseCopy {
   const hit = cache[lang];
   if (hit) return hit;
   const out: Record<string, unknown> = { lang };
   for (const [k, v] of Object.entries(BASE_STRINGS)) out[k] = v[lang];
   for (const [k, v] of Object.entries(BASE_PATTERNS)) out[k] = v[lang];
   cache[lang] = out as BaseCopy;
   return out as BaseCopy;
}
