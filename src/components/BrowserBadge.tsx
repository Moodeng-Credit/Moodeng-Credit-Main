import { useId } from 'react';

/** The browser to look for: its logo in a small white circle. */
export default function BrowserBadge({ kind, className = '' }: { kind: 'chrome' | 'safari'; className?: string }) {
   // The colons of useId are not safe inside url(#…) everywhere.
   const blue = `safari-blue-${useId().replace(/[^\w-]/g, '')}`;
   return (
      <span
         aria-hidden="true"
         className={`grid size-10 place-items-center rounded-full shadow-[0_3px_10px_rgba(38,20,63,0.22)] ${className}`}
         data-browser={kind}
         // Not `bg-white`: dark mode turns that one dark.
         style={{ backgroundColor: '#fff' }}
      >
         <svg className="size-7" viewBox="0 0 48 48">
            {kind === 'chrome' ? (
               <>
                  <path d="M24 14H43.596A22 22 0 0 0 5.542 12.029L15.34 29A10 10 0 0 1 24 14Z" fill="#ea4335" />
                  <path d="M15.34 29 5.542 12.029A22 22 0 0 0 22.862 45.971L32.66 29A10 10 0 0 1 15.34 29Z" fill="#34a853" />
                  <path d="M32.66 29 22.862 45.971A22 22 0 0 0 43.596 14H24A10 10 0 0 1 32.66 29Z" fill="#fbbc04" />
                  <circle cx="24" cy="24" fill="#fff" r="10" />
                  <circle cx="24" cy="24" fill="#1a73e8" r="8" />
               </>
            ) : (
               <>
                  <defs>
                     <linearGradient id={blue} x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0" stopColor="#1fd0ff" />
                        <stop offset="1" stopColor="#1c62f0" />
                     </linearGradient>
                  </defs>
                  <circle cx="24" cy="24" fill={`url(#${blue})`} r="22" />
                  <circle cx="24" cy="24" fill="none" opacity=".9" r="18" stroke="#fff" strokeDasharray="0.8 3.9" strokeWidth="3" />
                  <path d="M35 13 21.4 21.4 26.6 26.6Z" fill="#ff3b30" />
                  <path d="M13 35 21.4 21.4 26.6 26.6Z" fill="#fff" />
               </>
            )}
         </svg>
      </span>
   );
}
