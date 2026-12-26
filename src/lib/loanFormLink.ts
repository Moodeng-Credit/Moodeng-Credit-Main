/** A link that opens someone's own loan form: a new request (?applyLoan=1) or the one they left (?continue=1). */
export const isLoanFormLink = (search: string): boolean => {
   const params = new URLSearchParams(search);
   return params.get('applyLoan') === '1' || params.get('continue') === '1';
};
