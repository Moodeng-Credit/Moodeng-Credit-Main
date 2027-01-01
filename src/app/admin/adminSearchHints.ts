import type { AdminTab } from '@/app/admin/adminNav';

// What each admin page is for, in plain words. The part before the first ";" is the one line shown on the
// All tools page; the search bar matches the whole text locally ("late" → Collect) and sends it to DeepSeek so
// it can pick a page for a natural-language question. Keep each one short: what you can do there, then the
// words someone would type looking for it (the names of pages that were merged into it belong here too).
export const TAB_HINTS: Record<AdminTab, string> = {
   home: 'What needs you today, who it is and how long it has waited, money due and late, are people paying us back; overview, start, to do, dashboard, daily data check',
   calls: 'Approve or reject new borrowers after their video call, see who still has to book, set your hours; showed up, no-show, call sheet, waiting to book, calendar, bookings, days off',
   requests:
      'Loan requests in motion: whose move it is, their papers, approve, ask for papers, remove; pipeline, waiting to be funded, on the board',
   stuck: 'Stuck people: everyone who started and is not finished, the step they stopped at, what stops them, whose move it is and since when; who needs us, who is waiting, where people drop off',
   'new-applicants':
      'Who is new today or on any day, ranked best first, with what is good and what to watch for each person; sort everyone who is waiting: drag them to approve or reject',
   'pre-screening': 'Pre-screening videos and answers that still need a yes or no; screening, video, good fit',
   'income-docs':
      'Income papers people sent that still need a decision; payslip, bank statement, GCash history, income documents, proof of income',
   'proof-requests': 'Proof we asked a borrower for and what they sent back, to review; proof link, extra papers, ask for proof',
   'claude-reads':
      'What Claude suggested about the papers people sent: lend, ask or reject, with proof, next to what Gemini said; mark it right or wrong; daily batch',
   rejected: 'Everyone who was turned down, when and why; declined, closed accounts, reopen',
   'ai-rules':
      'Every rule the AI and our checks follow, drawn as a map: automatic no, points off, a person decides; why was someone turned down; test one answer per area, rules that clash, today and by area side by side',
   'claude-rules':
      'The rules Claude follows when it reads people’s papers, and a file to use them in your own Claude; skill, download, readme, moodeng-credit.zip, team, how Claude checks a paper',
   collect:
      'Everyone who owes money soon or is late, by how late, with the last contact, promises, message, call, extend, refund; overdue, coming due, due today, call today, chase, collections, late payers, extensions, more days, refunds, settle, default, recovery',
   loans: 'Every loan: search, filter, status, funded, repaid, late; loan list, loan explorer',
   'old-loan-plans': 'People who paid Mahjid, the scammer: old loan closed by us, new loan now, $1 of each new loan pays the old one back',
   'credit-line': 'BitRepo credit line: balances, interest owed, monthly lender report, fund-flow ledger; vault, advance, what we owe',
   bills: 'What we have to pay this week: vault pass-ons, affiliate payouts, lender covers; pay bills, due to BitRepo',
   services:
      'Is every service we use working, what credit is left in it, and when it is paid next; systems operational, status, outage, down, subscriptions, plans, renewal, top up, balance, Vercel, Supabase, UniSMS, SendPulse, Didit, KYC credit, Gemini, Alchemy, Openfort, gas, Bitrefill, domain',
   users: 'Every account: find a person, see their loans, stage, papers, wallet, ban or restrict, approve; directory, people, borrowers, lenders',
   whatsapp: 'WhatsApp messages from borrowers, and replies; inbox, chat, unread, support, Discord',
   'team-notes': 'Every open note the team wrote on an account: agreements, promises, what to ask or check; reminders, to do',
   tools: 'Every tool that is not in the menu, in one list; other tools, more, settings, rarely used',
   agencies:
      'Companies that confirm their staff and take repayments from pay: private links, pay day lists, transfers, late pay, moved pay days',
   affiliates: 'Pay affiliates and creators what they earned, review creator applications; affiliate payouts, commission',
   referrals: 'Referral codes, who referred whom, and interest refunds to approve; invite rewards, referral claims, interest back',
   'real-cost':
      'What a loan really costs a borrower in pesos or rupiah, and what the credit line really costs us; fee, exchange rate, exchange fees, interest on deployed funds, credit line cost',
   relay: 'Liquidity Relay links for funders, and releasing repayments held in the contract; settle, smart contract funding',
   'pay-abroad':
      'Borrowers abroad with no GCash or PDAX: the Binance P2P seller for their currency, the exact amount, what it really costs; Macau, patacas, Hong Kong, Gulf, on-ramp, off-ramp, cash out',
   'payout-wallet': 'Wallet that pays Indonesian loans (USDC on BNB Chain): create it, balance, top up, auto-pay',
   email: 'Send an email to people you pick; bulk email, email users',
   campaigns:
      'Send one message to an audience over Messenger, email and push, and the come-back journey switch; broadcast, blast, automations',
   'borrower-contacts':
      'How to reach each borrower and send one a Messenger message; Messenger, WhatsApp, Telegram, email, export contacts',
   'post-links': 'Make a tracked link for a Facebook post and see its clicks; UTM link, campaign link',
   marketing: 'Monthly lending goal, weekly targets, marketing spend, cost per new borrower; CAC, who to contact today',
   ads: 'What the Facebook ads cost, and what one person costs at every step until the loan is paid back; Meta, Instagram, ad spend, cost per sign-up, CAC, funnel, targeting, retargeting',
   'self-lending':
      'Fraud alerts to review or mute, people lending to themselves, and shared payout destinations; fraud, self-lending, mule risk, money mule, linked wallets',
   risk: 'Risk scores for borrowers and a risk profile you set by hand; risk assessment, watchlist, blocked, high risk',
   'income-checks': 'What applicants said and showed in the income questions; said vs shown, holds, flags, group, left over, income check',
   'ai-brain': 'Lessons the AI proposed from past decisions, to approve, retire or add; AI brain, AI lessons, wording lessons',
   'test-lab': 'Send a real test SMS through Semaphore and check delivery; text message tester, OTP',
   audience:
      'Who signs up, where they come from, and which groups pay back; audience, sign-up sources, browser, device, login method, borrower profile, repayment by group',
   'next-loans': 'Repaid borrowers and their next loan: asked again, limit spin waiting, can borrow but has not asked; AI ready read',
   fillout: 'Every Screening Questions form the hosts filled in on onboarding calls, with a search through the notes; call sheets, fillout'
};

/** The one line that says what a page is for (the hint without its search words). */
export const tabAbout = (tab: AdminTab): string => TAB_HINTS[tab].split(';')[0].trim();
