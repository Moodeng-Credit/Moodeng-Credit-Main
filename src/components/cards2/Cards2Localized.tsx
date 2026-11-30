import type { ReactNode } from 'react';

import { type Cards2Copy, cards2Copy } from '@/components/cards2/copy';

import { useLocalization } from '@/i18n';

/**
 * Gives a cards v2 card its words in the app's language. A component of its own so that screens which render
 * outside a LocalizationProvider (the fee-discount pieces) only read the language when the flag is on.
 */
export default function Cards2Localized({ render }: { render: (copy: Cards2Copy, locale: string) => ReactNode }) {
   const { locale } = useLocalization();
   return <>{render(cards2Copy(locale), locale)}</>;
}
