// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// DRAFT — needs review by a Philippine privacy lawyer before it is switched on.
// (Shown on /privacy and /privacy-policy ONLY while telegram_bot_settings privacy_consent is on for the reader;
//  off = the page is exactly today's Privacy Policy.)
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
//
// The privacy notice the consent card links to, structured for the Philippine Data Privacy Act of 2012 (RA 10173):
// who we are, what we collect, why, who receives it, how long we keep it, your rights, how to ask. Plain language.
// Every provider named here is one the code really calls (checked 2026-12-01 in src/ and supabase/functions/), plus
// Claude: the daily batch reads papers, histories and written answers, never videos (2026-12-27, claude_reads).
// Retention, the Data Protection Officer, transfers and the reply time: the owner's answers (2026-12-01). The automatic
// deletions named (90 / 30 / 180 days) are what the code implements today.
// The version must match telegram_bot_settings privacy_notice_version when it changes (a new version asks again).
import type { LegalSection } from '@/views/legal/legalContent';

export const PH_NOTICE_VERSION = '2026-12-01';

export const PH_NOTICE_SECTIONS: LegalSection[] = [
   {
      title: 'Privacy Notice (Philippines): who we are',
      paragraphs: [
         'Moodeng Credit is operated by Building Credit Asia LLC. For this notice we are the personal information controller of the information you give us when you apply for and use a Moodeng loan.',
         'Our Data Protection Officer is our founder. Contact them about your data at support@moodeng.app, or through the chat on moodeng.app.'
      ]
   },
   {
      title: 'What we collect when you apply',
      bullets: [
         'Your ID: a photo of a government ID, a selfie and a short liveness video, and the details on the ID (name, date of birth, ID number).',
         'Proof of income: payslips, certificates or screenshots you upload, and what we read from them (employer, pay, dates).',
         'Your last 30 days of bank or e-wallet history: the statement or screenshots you send, and what we read from them (money in and out, dates, balances).',
         'Short videos and answers: your pre-screening videos and recorded answers, your answers to our income questions, and notes from your call with our team.',
         'Contact and account details: name, phone number, email, Facebook or Messenger name and ID, WhatsApp or Telegram, and the device and app details described in the full policy below.',
         'Your loans: requests, amounts, due dates, repayments and your repayment history.'
      ]
   },
   {
      title: 'Why we use it',
      bullets: [
         'to check that you are who you say you are, and that one person has one account;',
         'to decide whether we can lend to you and how much, and to keep your account and our lenders safe from fraud;',
         'to send your loan, take your repayments and remind you before your due date;',
         'to answer you when you message us;',
         'to meet our legal obligations.'
      ],
      after: [
         'We use your information only for these purposes. We never sell your data and never use your income proof, statements or videos for advertising. We never contact the people in your phone and never post about your loans.'
      ]
   },
   {
      title: 'Who receives it (our processors)',
      paragraphs: ['Only companies that do work for us, under contract, and only what each one needs:'],
      bullets: [
         'Database, file storage and servers: Supabase (your account, documents, statements and videos are stored there) and Vercel (our website).',
         'ID checks: Didit (government ID, selfie and liveness check). World ID, if you choose it, sends us only a proof that you are a unique person.',
         'AI readers: DeepSeek, Google Gemini and Claude (made by Anthropic) read your income proof, bank or e-wallet history and pre-screening answers or videos to help us review them. Some decisions about your account, both yes and no, are made automatically, and our team makes the others. You can ask for a person to review any decision.',
         'Messages: Meta (Facebook Messenger and WhatsApp, partly through SendPulse), Telegram, Resend (email), and UniSMS and Sprint (text messages).',
         'Calls and scheduling: Cal.com and the video call tool linked in your booking.',
         'Moving your loan money: Openfort (the Instant Wallet) and Coinbase Base (the network your loan moves on).',
         'App measurement: PostHog and Microsoft Clarity (how the app is used, to fix problems).',
         'Our team tools: Discord and Telegram groups where our team works on your application.'
      ],
      after: [
         'Some of these companies store data outside the Philippines, including in the United States. Each one works under its standard data processing terms, and we send each one only the data it needs for its job.'
      ]
   },
   {
      title: 'How long we keep it',
      bullets: [
         'Your ID, proof of income, bank or e-wallet history and videos: while your account is active, and for 1 year after your last loan is closed or your application is turned down. Then we delete them.',
         'Loan and repayment records: 5 years after the loan is closed.',
         'Your consent to this notice: as long as your account exists, and 5 years after.',
         'Raw app and game measurement events: 90 days (our system deletes them automatically).',
         'Sign-in link attempts: 30 days; app tour events: 180 days (deleted automatically).'
      ]
   },
   {
      title: 'Your rights',
      paragraphs: ['Under the Data Privacy Act you have the right to:'],
      bullets: [
         'be informed about how we use your data (this notice);',
         'access your data and get a copy;',
         'correct data that is wrong;',
         'object to processing, and withdraw your consent at any time (we stop what relied on it; we may then be unable to review a new loan for you);',
         'ask us to delete or block your data, except what the law requires us to keep;',
         'get your data in a portable format;',
         'be paid damages if you are harmed by wrong or unlawful use of your data;',
         'complain to the National Privacy Commission (privacy.gov.ph).'
      ]
   },
   {
      title: 'How to make a request',
      paragraphs: [
         'Email support@moodeng.app from the email on your account, or message us in the chat on moodeng.app. Tell us what you want (a copy, a correction, deletion, or to withdraw consent). We may ask you to confirm who you are first. We reply within 15 working days.',
         'You can also follow the steps at moodeng.app/data-deletion to delete your account.'
      ]
   }
];
