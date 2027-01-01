import type { DealLang } from '@/lib/firstLoanDeal';

// The extension contract as the server writes it, only for the previews (?cantpay=sign): $121 to pay, due 22 Dec 2026, a
// week for $6. The real words come from app_private.extension_contract_text (20261231100000_extension_contract.sql); a
// test keeps the two equal.
export const EXTENSION_CONTRACT_SAMPLE: Record<DealLang, string> = {
   en: [
      'My loan',
      'I still have $121 to pay on my loan. Its due date is December 22, 2026',
      'I ask for 7 more days to pay',
      '',
      'The new deal',
      'My new due date is December 29, 2026',
      'The extension fee is $6. It is added to my loan',
      'I now pay $127 in total',
      '',
      'My promise',
      'I pay the full $127 on December 29, 2026 or earlier',
      'I pay only in the Moodeng app, never to a person',
      'If there is a problem, I tell Moodeng before the due date, not after',
      '',
      'Good to know',
      'My loan is late if I have not paid by December 29, 2026',
      'If I do not pay back the loan, Moodeng can stop giving me new loans'
   ].join('\n'),
   fil: [
      'Ang loan ko',
      '$121 pa ang babayaran ko sa loan ko. Ang due date nito ay Disyembre 22, 2026',
      'Humihingi ako ng 7 araw pa para magbayad',
      '',
      'Ang bagong usapan',
      'Ang bagong due date ko ay Disyembre 29, 2026',
      'Ang extension fee ay $6. Idinadagdag ito sa loan ko',
      '$127 na ang kabuuang babayaran ko',
      '',
      'Ang pangako ko',
      'Babayaran ko nang buo ang $127 sa Disyembre 29, 2026 o mas maaga',
      'Sa Moodeng app lang ako magbabayad, hindi kailanman sa isang tao',
      'Kung may problema, sasabihin ko sa Moodeng bago ang due date, hindi pagkatapos',
      '',
      'Mabuting malaman',
      'Late ang loan ko kapag hindi ako nakabayad sa Disyembre 29, 2026',
      'Kapag hindi ko binayaran ang loan, puwedeng hindi na ako bigyan ng Moodeng ng bagong loan'
   ].join('\n')
};
