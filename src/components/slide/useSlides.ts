import { useRef } from 'react';

import { isDesktopBrowser } from '@/config/contactVerification';

/** Slides and drops are for thumbs. A computer, and a phone that asks for less motion, get the plain button. */
export const slidesHere = (): boolean => !isDesktopBrowser() && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Decided once for each control: it never changes under somebody's thumb. */
export const useSlides = (): boolean => {
   const slides = useRef<boolean | null>(null);
   slides.current ??= slidesHere();
   return slides.current;
};
