import type { ReactNode } from 'react';

import { badgeTone } from '@/app/admin/usersDirectory/directoryFormat';

// Small pieces shared by the admin page (src/app/admin/page.tsx) and the Users list's Manage panel. Moved here
// unchanged from page.tsx.

export function Badge({ children, tone = 'default' }: { children: ReactNode; tone?: string }) {
   return (
      <span className={`inline-flex rounded-full px-4 py-2 text-sm font-black uppercase tracking-wide ${badgeTone(tone)}`}>{children}</span>
   );
}

export function DirectoryMetric({ label, value, tone = 'default' }: { label: string; value: ReactNode; tone?: string }) {
   return (
      <div
         className={`rounded-2xl border p-4 ${tone === 'danger' ? 'border-red-900 bg-red-950/60' : tone === 'warning' ? 'border-amber-900 bg-amber-950/60' : tone === 'success' ? 'border-emerald-900 bg-emerald-950/60' : 'border-[#2a1453] bg-[#241044]'}`}
      >
         <p className="text-xs font-black uppercase tracking-wide text-[#a89bb8]">{label}</p>
         <strong className="mt-1 block break-words text-lg font-black text-white">{value}</strong>
      </div>
   );
}

export function EmptyPanel({ message }: { message: string }) {
   return <div className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6 text-lg font-bold text-[#a89bb8]">{message}</div>;
}
