// Final check before funding (migration 20261202210000): other accounts that share a WhatsApp, Facebook, phone,
// wallet, cash-out address or ID with this borrower. Shown on the team's new-request card, in the Fund window,
// and once more in the team chat if a loan is funded anyway.

// deno-lint-ignore no-explicit-any
type Svc = any;

export type FundingLink = {
   user_id: string;
   username: string | null;
   name: string | null;
   status: string | null;
   via: string[];
   loans: number;
   owed: number;
};

/** Null = the lookup failed (say so, never pretend it's clean). */
export const loadFundingLinks = async (svc: Svc, userId: string | null | undefined): Promise<FundingLink[] | null> => {
   if (!userId) return [];
   const { data, error } = await svc.rpc('funding_links', { p_user: userId });
   if (error) {
      console.error('funding_links failed', error.message);
      return null;
   }
   return Array.isArray(data) ? (data as FundingLink[]) : [];
};

const usd = (n: number) => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;

/** "@x (Name) · approved · 1 loan · owes $16.50 — same WhatsApp number, same phone/device". Pure. */
export const fundingLinkLine = (l: FundingLink) => {
   const who = l.username ? `@${l.username}` : l.user_id.slice(0, 8);
   const bits = [
      l.name ? `${who} (${l.name})` : who,
      l.status ?? 'none',
      `${l.loans} loan${l.loans === 1 ? '' : 's'}`,
      ...(Number(l.owed) > 0 ? [`owes ${usd(l.owed)}`] : [])
   ];
   return `${bits.join(' · ')} — ${l.via.join(', ')}`;
};

/** The block at the top of the team's request card. Empty when clean. Pure. */
export const fundingLinksNote = (links: FundingLink[] | null) => {
   if (links === null) return '⚠️ Couldn’t check for other accounts on the same WhatsApp / Facebook. Check in admin before funding.\n\n';
   if (!links.length) return '';
   return (
      `🚨 SAME PERSON? Shares details with ${links.length === 1 ? 'another account' : `${links.length} other accounts`}:\n` +
      links
         .slice(0, 5)
         .map((l) => `• ${fundingLinkLine(l)}`)
         .join('\n') +
      '\nCould be a mule or second account. Check before anyone funds it.\n\n'
   );
};
