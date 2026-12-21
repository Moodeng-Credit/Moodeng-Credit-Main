import type { StepState } from '@/app/admin/requestPipeline';

// What the requests table and an opened request share. Dark classes only: the light admin look remaps them
// (scripts/gen-admin-figma-look.py).
export const BAR: Record<StepState, string> = {
   done: 'bg-[#8336f0]',
   now: 'bg-amber-500',
   todo: 'border border-[#3d1f6e] bg-[#1c0a3a]',
   skip: 'border border-[#3d1f6e] bg-[#1c0a3a]',
   bad: 'bg-red-500'
};
export const FOCUS = 'focus-visible:!outline focus-visible:!outline-2 focus-visible:!-outline-offset-2 focus-visible:!outline-[#6b55f7]';
export const LINES = 'border-[#2a1453]';
export const TAP = '!min-h-11 sm:!min-h-9';
export const APPROVE = `inline-flex items-center justify-center rounded-lg bg-emerald-700 px-3 text-[13px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 ${TAP}`;
export const STOP = `inline-flex items-center justify-center rounded-lg border border-red-800 px-3 text-[13px] font-semibold text-red-300 hover:bg-red-950 disabled:opacity-50 ${TAP}`;

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));
