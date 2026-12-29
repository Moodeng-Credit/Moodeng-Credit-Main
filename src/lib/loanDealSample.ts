import type { DealLang } from '@/lib/firstLoanDeal';

// The agreement as the server writes it for $1 more on one $15 loan, only for the preview (?deal=sign). The real words
// come from app_private.loan_deal_text (20261225235000_loan_deal.sql); a test keeps the two equal.
export const LOAN_DEAL_CONTRACT_SAMPLE: Record<DealLang, string> = {
   en: [
      'My next loan',
      'My next loan pays back $1 more than usual. Example: a $15 loan pays back $17.50',
      'The extra $1 is on this one loan only. After it, my loans pay back the usual amount',
      'It is not for an old loan. My old loans are fully paid',
      '',
      'How I pay',
      'I pay back every loan in full, on its due date or earlier',
      'I pay only in the Moodeng app, never to a person',
      'I never share my account or my codes with anyone',
      '',
      'Good to know',
      'If I do not pay back a loan, Moodeng can stop giving me new loans',
      'Signing is not a loan yet. Moodeng checks each request first'
   ].join('\n'),
   fil: [
      'Ang susunod na loan ko',
      'May dagdag na $1 sa bayad ng susunod na loan ko. Halimbawa: $17.50 ang babayaran sa $15 na loan',
      'Sa isang loan lang na ito ang dagdag na $1. Pagkatapos nito, balik sa dati ang bayad sa mga loan ko',
      'Hindi ito para sa old loan. Bayad na nang buo ang mga old loan ko',
      '',
      'Paano ako magbabayad',
      'Babayaran ko nang buo ang bawat loan, sa due date o mas maaga',
      'Sa Moodeng app lang ako magbabayad, hindi kailanman sa isang tao',
      'Hindi ko ibibigay kahit kanino ang account ko o ang mga code ko',
      '',
      'Mabuting malaman',
      'Kapag hindi ko binayaran ang isang loan, puwedeng hindi na ako bigyan ng Moodeng ng bagong loan',
      'Hindi pa ito loan kapag pumirma ako. Tinitingnan muna ng Moodeng ang bawat request'
   ].join('\n')
};
