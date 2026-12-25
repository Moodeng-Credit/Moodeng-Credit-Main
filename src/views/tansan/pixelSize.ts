// How big one art pixel is on this phone, for the pictures in the HTML around the races.

/** The nearest size that fits whole device pixels: rounded down, or up for a background that must cover its box. */
export function snapUnit(unit: number, cover = false): number {
   const dpr = (typeof window === 'undefined' ? 1 : window.devicePixelRatio) || 1;
   const n = unit * dpr;
   return Math.max(1, cover ? Math.ceil(n - 0.01) : Math.floor(n + 0.01)) / dpr;
}

/** A short phone (the same line the stylesheet draws): these screens then use less height. */
export const isShortPhone = (): boolean =>
   typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-height: 700px)').matches;
