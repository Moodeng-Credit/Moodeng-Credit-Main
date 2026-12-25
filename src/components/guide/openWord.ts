import type { LocaleCode } from '@/i18n';

// "Open" in front of an app's or a screen's name ("Open GCash", "Open USDC → Sell"). The page translation's own "Open" is
// the button on its own (Filipino "Buksan"); in front of a name Filipino needs "Buksan ang". The name comes last in all
// five languages.
export const OPEN_WORD: Record<LocaleCode, string> = { en: 'Open', fil: 'Buksan ang', id: 'Buka', th: 'เปิด', vi: 'Mở' };
