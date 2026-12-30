# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Borrowers come first. They are working people in the Philippines, most of them women, most of them new to apps like this. They use a phone, often inside the Facebook or Messenger browser, and many are stressed about money when they open the app. They ask for a small short-term loan, send what the team needs to decide, repay, and build a record.

Lenders browse open requests, fund them, follow repayment, and earn IOU Points.

Partners and inviters bring friends and see what they earned: totals and a transaction ID for each reward, never who the friend is.

The team uses internal admin pages to read what people sent, hold calls, decide, send notices, and keep account state accurate. Admin pages can be dense and operational. Borrower and lender screens must stay calm and clear.

## Product Purpose

Moodeng Credit is a small loans company. Lenders fund small, short loans (one month at most) for working people in the Philippines, and borrowers repay in the app. Every loan repaid on time adds to a record the borrower keeps.

The money moves as USDC through wallet infrastructure, and World ID helps check that a person is unique. None of that should show: to a borrower the product is pesos, GCash, and "your Moodeng app", and it should feel like a practical mobile fintech app, not a crypto dashboard.

Success is a borrower who always knows what is happening and what to do next, finishes without having to write and ask, and repays on time.

## Positioning

Small loans that build a record the borrower keeps. Building that record comes before the loan itself when a screen has to choose what to lead with.

To outsiders (forms, partners) Moodeng is described as financial health for working people: small credit before payday and a credit record they keep. It is still credit. Never write "not a loan" or "earned wages".

## Operating Context

- A phone, on mobile web, often opened from Facebook or Messenger. Slow connections and small screens are normal.
- People also talk to the team in Messenger and WhatsApp. The app and the chat must say the same thing.
- Borrowers send photos and PDFs (an ID, proof of income, a month or two of the account they spend from) and a short video. Some have a video call with the team.
- Money is shown in pesos. Cash-out and repayment go through GCash and local banks, with their logos shown so people recognise them.
- The team works in the admin pages on a laptop and a phone, and gets short posts in Telegram.

## Capabilities and Constraints

- The app asks borrowers for what the team needs to decide: ID, proof of income, account history, a video. A screen that asks names each missing thing, shows what was already received, and never asks for the same paper twice. Original photos only.
- The borrower never does the reader's job: no asking people to type what a paper already says.
- Who sees what: the team sees everything a person sent. Lenders see the name and income answers on an open request, not the papers. Partners and inviters see totals and transaction IDs only.
- Public pages and public feeds never show company totals (loans, borrowers, dollars lent, repayment rate). Shares without the total are fine.
- A no is said kindly, in warm words, and does not list reasons.
- Screens do not explain how limits grow or by how much.
- Every fee is shown, with whose fee it is, and what the person gets in pesos.
- "Pay only in your own account at moodeng.app. Never pay a person." appears wherever someone repays or is reminded.
- Trust Points belong to borrower reputation and milestones. IOU Points belong to lender contribution. Never mix them.
- Games are for points only, never for money.
- Lender-facing request analysis never labels a borrower safe, approved, low risk, worthy, deserving, guaranteed, or likely to repay.
- Words: Moodeng the hippo is "she" and does things ("she sends $15"). A person with a funded loan is a "moo-borrower", a lender a "moo-lender". Say "your Moodeng app", never "your wallet". Say "illegal OLA", never "loan shark".
- The repository is public: no real names, phones, amounts with dates, or ids in code, tests, docs, mock-ups, or screenshots.
- Not decided: companies offering Moodeng to their staff. It is a direction, not a product yet. Do not design company screens unless asked.

## Brand Commitments

Practical, friendly, and credible. Simple enough for a stressed borrower on a phone, precise enough for lenders and the team to trust what they read.

- Moodeng the hippo is one character, always the same one, in the app's current art style. She is never drawn as the borrower.
- Borrower steps carry a banner with Moodeng acting out the step. A wait shows a short film of what the app or the team is really doing right now, never something the app does not know yet. Each film has its own idea; the style stays the same.
- A few words per step. One button per card or screen; a second path is a small text link.
- Gold is for money actions and money amounts, used sparingly. Everything else follows the purple system in DESIGN.md.
- One cute phrase per screen is enough. Loan amounts, due dates, repayment status, and verification state stay plain and serious.

## Anti-references

Do not make Moodeng look like a crypto trading terminal, a payday-loan shark app, a therapy intake form, or a social-credit dossier. Avoid heavy dark client-facing UI, neon Web3 styling, generic SaaS hero sections, glassmorphism, decorative gradient orbs, vague AI-looking cards, and interfaces that hide the actual next action.

Nothing may look machine-made: no emoji used as icons, no gradients or glows for decoration, no rows of same-looking stat tiles, no pills and badges on everything, no small label above every heading, no numbered or lettered questions, no modal where a line on the page would do.

## Evidence on Hand

- Moodeng art, guides, and films live under `public/` (for example `public/hippos`, `public/pandesal`, `public/papers-guide`, `public/cashout-guides`, `public/repay-guides`, `public/bank-logos`). Use the app's own pictures as the reference for new art.
- There are no testimonials, press quotes, or company figures to show. Do not invent any, and do not invent borrower stories or sample people that could be read as real.

## Product Principles

1. Make every state actionable. If someone is blocked, waiting, missing something, or turned down, the screen says what happened and what they can do next.
2. Show what is going on. Nobody should wait and see nothing, or have to write "any update?".
3. Each reader sees only what they need. Lenders get timing, amount fit, repayment history, and request context, not a dossier. Partners get money, not people.
4. Keep financial screens calm. Moodeng and rewards add warmth, but never compete with amounts, due dates, status, or the next action.
5. Prefer real data over mock state. Preview-only data is fine for local review; production screens are wired to real state or clearly marked as unavailable.

## Accessibility & Inclusion

Moodeng should be mobile-first and readable for users with imperfect eyesight. Use strong contrast, clear type hierarchy, large tap targets, visible focus states, and plain language. Avoid tiny badges as the only source of meaning. Do not rely on color alone for important states like verified, blocked, defaulted, locked, unlocked, or overdue.

Write for beginners and for people reading in a second language: short everyday words, no inside terms.
