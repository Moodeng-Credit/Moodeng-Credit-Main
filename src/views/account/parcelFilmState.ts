// The parcel opens once for each loan, on this phone. Without storage: never, it just stands there open.
const openedKey = (loanId: string) => `moodeng_parcel_opened_${loanId}`;

export const isParcelNew = (loanId: string): boolean => {
   try {
      return window.localStorage.getItem(openedKey(loanId)) === null;
   } catch {
      return false;
   }
};

export const markParcelOpened = (loanId: string) => {
   try {
      window.localStorage.setItem(openedKey(loanId), '1');
   } catch {
      // Storage full: at worst it opens once more on the next visit.
   }
};
