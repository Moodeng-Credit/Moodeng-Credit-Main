import { useEffect, useState } from 'react';

const up = () => Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));

/** A sheet or dialog stands over the page (they all hang on <body>): her purse, the spin. */
export const useDialogUp = (): boolean => {
   const [open, setOpen] = useState(false);
   useEffect(() => {
      const look = () => setOpen(up());
      look();
      const seen = new MutationObserver(look);
      seen.observe(document.body, { childList: true });
      return () => seen.disconnect();
   }, []);
   return open;
};
