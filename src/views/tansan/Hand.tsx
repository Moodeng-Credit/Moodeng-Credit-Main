// On its own, so that Shark Chomp can show it without the races' pictures.
/** The hand that shows the gesture. */
export const Hand = () => (
   <span className="finger" aria-hidden="true">
      <svg viewBox="0 0 40 48" width="1em" height="1.2em">
         <path
            d="M15 4.5c2.3 0 4 1.7 4 4V21c.6-.9 1.6-1.4 2.8-1.4 1.6 0 2.9 1 3.3 2.4.6-.5 1.4-.8 2.3-.8 1.7 0 3 1.1 3.4 2.6.5-.3 1.1-.5 1.8-.5 2 0 3.4 1.5 3.4 3.5v7.4c0 6-4.6 10.3-10.9 10.3h-3.3c-4 0-6.8-1.5-9.1-4.7L4.9 28.9c-1-1.5-.7-3.4.7-4.4 1.4-1 3.3-.8 4.5.5l.9 1V8.5c0-2.3 1.7-4 4-4z"
            fill="#fff4e6"
            stroke="#4a35c9"
            strokeWidth="2.6"
            strokeLinejoin="round"
         />
         <path d="M19 21v7M25 22.5v6M30.8 24v5" stroke="#4a35c9" strokeWidth="2" strokeLinecap="round" fill="none" opacity=".55" />
      </svg>
   </span>
);
