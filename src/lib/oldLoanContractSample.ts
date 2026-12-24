import type { DealLang } from '@/lib/firstLoanDeal';

// The old loan agreement as the server writes it for $16.50, only for the previews (?oldloan=offered|sign). The real
// words come from app_private.old_loan_contract_text (20261225130000_old_loan_contract.sql); a test keeps the two equal.
export const OLD_LOAN_CONTRACT_SAMPLE: Record<DealLang, string> = {
   en: [
      'My old loan',
      'Moodeng closes my old loan, so I do not pay the $16.50 all at once',
      'I still owe the $16.50. I pay it back $1 at a time, with each new loan',
      '',
      'My new loans',
      'Each new loan pays back $1 more, until the $16.50 is paid. Example: a $15 loan pays back $17.50',
      'I pay back every loan in full, on its due date or earlier',
      'I pay only in the Moodeng app, never to a person',
      'I never share my account or my codes with anyone',
      '',
      'If someone tricked me',
      'I tell Moodeng the truth about where the money went',
      'If a police report about the person who took it is needed, I work on it with Moodeng: my story, my chats and my receipts',
      '',
      'Good to know',
      'If I do not pay back a loan, Moodeng can stop giving me new loans',
      'Signing is not a new loan yet. Moodeng checks each request first'
   ].join('\n'),
   fil: [
      'Ang old loan ko',
      'Isinasara ng Moodeng ang old loan ko, kaya hindi ko babayaran nang isang bagsak ang $16.50',
      'Utang ko pa rin ang $16.50. Babayaran ko ito nang $1 sa bawat bagong loan',
      '',
      'Ang mga bagong loan ko',
      'May dagdag na $1 sa bayad ng bawat bagong loan, hanggang mabayaran ang $16.50. Halimbawa: $17.50 ang babayaran sa $15 na loan',
      'Babayaran ko nang buo ang bawat loan, sa due date o mas maaga',
      'Sa Moodeng app lang ako magbabayad, hindi kailanman sa isang tao',
      'Hindi ko ibibigay kahit kanino ang account ko o ang mga code ko',
      '',
      'Kung may nanloko sa akin',
      'Sasabihin ko sa Moodeng ang totoo kung saan napunta ang pera',
      'Kung kailangan ng police report tungkol sa taong kumuha nito, tutulong ako sa Moodeng: ang kuwento ko, mga chat ko at mga resibo ko',
      '',
      'Mabuting malaman',
      'Kapag hindi ko binayaran ang isang loan, puwedeng hindi na ako bigyan ng Moodeng ng bagong loan',
      'Hindi pa ito bagong loan kapag pumirma ako. Tinitingnan muna ng Moodeng ang bawat request'
   ].join('\n')
};
