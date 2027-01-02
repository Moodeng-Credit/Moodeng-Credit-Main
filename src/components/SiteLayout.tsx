import type { ReactNode } from 'react';

import Footer from '@/components/Footer';
import Header from '@/components/Header/Header';

/** The old site header and footer, around a few pages (App.tsx). */
export default function SiteLayout({ children }: { children: ReactNode }) {
   return (
      <div className="flex flex-col min-h-screen">
         <Header />
         <main className="flex-grow">{children}</main>
         <Footer />
      </div>
   );
}
