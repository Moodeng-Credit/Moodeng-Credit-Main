// The seven places, drawn in one line weight.
import type { DressPlace } from '@/views/pandesal/types';

const D: Record<DressPlace, string> = {
   // a salakot
   head: 'M3 18.5c3.4-1 6-3 7.6-5.6L14 7.5l3.4 5.4c1.600 2.600 4.200 4.600 7.600 5.600M3 18.5c6.500 2.200 15.500 2.200 22 0M14 7.5V5',
   // a blouse
   top: 'M10 5.500 4 9l2.500 5L9 12.800V23h10V12.800l2.500 1.200L24 9l-6-3.500c-1 1.800-2.400 2.700-4 2.700s-3-.9-4-2.700Z',
   // a wrapped skirt
   bottom: 'M8 5h12l3.500 18h-19L8 5ZM7.400 8.500h13.200M15.500 8.500c.4 5 1.800 9.800 4.500 14.500',
   // a slipper
   feet: 'M4 18c0 2.200 1.800 3.500 4.500 3.500h12c2.300 0 3.500-1.200 3.500-3s-1.400-3-3.600-3.500c-3-.7-4.600-2.500-5.900-5C12 13 8.500 15.500 4 18ZM14.500 10c-1.500 3.200-1.300 5.700.5 8',
   // a necklace with its medal
   neck: 'M5 5c.6 7 4 11 9 11s8.400-4 9-11M14 16v1.500M14 24a3.200 3.200 0 1 0 0-6.400 3.200 3.200 0 0 0 0 6.400Z',
   // a ring with a stone
   hands: 'M14 24.500a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM10.800 4h6.400l2 2.800-5.200 3.900-5.200-3.900 2-2.800Z',
   // a fan
   held: 'M14 23 4.500 13.500C7 9 10.200 7 14 7s7 2 9.500 6.500L14 23ZM14 23V7M14 23 9 8.700M14 23l5-14.300'
};

export const SlotIcon = ({ slot }: { slot: DressPlace }) => (
   <svg viewBox="0 0 28 28" aria-hidden="true">
      <path d={D[slot]} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
   </svg>
);
