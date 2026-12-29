import { isDesktopBrowser } from '@/config/contactVerification';

/** Phones and tablets paying from the Moodeng wallet slide. Computers, and wallets that ask again themselves, keep the button. */
export const useMoneySlide = (moodengWallet: boolean): boolean => moodengWallet && !isDesktopBrowser();
