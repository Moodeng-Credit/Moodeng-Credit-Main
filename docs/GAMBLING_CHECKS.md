# Gambling checks

Rule (George, 2026-12-13): **if a borrower has any of these names in their money history, reject.** Since 2026-12-22
only from ₱1,000 in all; a little betting is a warning and a hold (see [How much was bet](#how-much-was-bet)).
No gambling is one of the three borrower musts.

## Names to look for

From George, 2026-12-13:

- NuStar
- ArionPlay
- Solaire Online
- Game Zone
- Bingo Plus
- OK Bet
- Gamemaster
- Play Zone
- PT Gaming
- Playtime
- Playmate
- S5 Casino, "S5com" on a GCash history (added 2026-12-26). Never "S5" alone.
- Added 2026-12-28 (George: "we only have a list and maybe there's more"), from names seen in real histories and
  PAGCOR's own lists of licensed online gaming companies (15 Dec 2026 and the three lists before it):
  - Seen in real histories: OKPlay (OKBet's second brand; company Gavin Ventures, also printed with Ekxinum), HawkGaming
    (now Ninogaming; company Gemini Gaming), Juan365 (company Skyline Nexus), FBM E-Motion / FBM Play, Hann Online,
    Stotsenberg Leisure (Casino Plus's company), SuperAce, CP by SLPHC.
  - About 60 more licensed names (789Bingo, Winzir, Betano, Filbet, LakiWin, Karera Live, Wilyonaryo and so on) and the
    companies behind names already on the list (Trojans Well = Bet88, NEMO Interactive = ArionPlay, Glowlight = S5).
  - Left out on purpose: names made of ordinary words or of three or four characters (Sports Plus, Big Bunny, Table
    Game, Fairplay, Lucky 88, SG8, PS88, IGO), and "Stotsenberg", "Hann", "FBM", "Gemini" alone (a hotel, a hotel,
    three letters, an ordinary company word). The full list is `GAMBLING_SEED`.
  - No public source says how each company prints on a GCash or Maya history. When a history shows a new print, add it.

Anything like these counts too: a casino, betting, e-sabong, bingo, lotto, slots, color game or e-games site,
or the company behind one. Spelling and spacing don't matter ("BINGO PLUS", "bingoplus", "GameZone").

The full list the checks use is longer. It is made of two parts, added together:

- the team's list: `telegram_bot_settings.gambling_merchants` (a JSON list; a change is live at once, no deploy)
- the built-in list: `GAMBLING_SEED` in `supabase/functions/_shared/intakeInterviewSignals.ts` and its copy
  `src/lib/intake/interviewSignals.ts` (the two copies must be the same; a change needs a deploy)

## Where the names are checked

| Where                 | What is read                                                                            | File                                                        |
| --------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Pre-screening         | every line of the e-wallet / bank history (PDF text, and an AI read of screenshots)     | `_shared/statementGambling.ts`                              |
| Photos left out       | photos sent during the sign-up questions and then replaced or left out                  | `_shared/leftOutRead.ts`, `_shared/leftOutPhotos.ts`        |
| Papers sent later     | papers sent for the pre-screening after it was sent                                     | `_shared/latePapersRead.ts`, `_shared/latePapers.ts`        |
| Photos that failed    | the three above again, when our AI could not read a photo the first time                | `_shared/gamblingRetry.ts`                                  |
| Backup reader         | every photo on this list that Gemini can't read                                         | `_shared/gamblingBackup.ts`, `gamblingBackupRead.ts`        |
| Proof of income       | every row of the document, and an AI read of every photo of a money history             | `_shared/incomeDocs.ts`, `_shared/incomeDocPhotos.ts`       |
| 30-day money history  | every row, and an AI read of every photo                                                | `_shared/statementRead.ts`                                  |
| History photos, later | photos of a 30-day money history nobody checked: sent before 2026-12-16, or failed      | `_shared/statementPhotoRecheck.ts`                          |
| Other photos, later   | photos of a history sent as proof of income or on a proof link that nobody checked      | `_shared/latePaperPhotos.ts`                                |
| Proof link            | every line of what they send back on a link after the call (since 2026-12-22)           | `_shared/proofBets.ts`                                      |
| Messenger history     | a money history sent in the chat, also while we wait for the chat their payslip came in | `_shared/messengerPhotoIntake.ts` (then as proof of income) |
| Messenger receipt     | a photo from Messenger that is not proof of income: one receipt, a betting app          | `_shared/receiptBets.ts`                                    |
| Apps screen recording | app names on the phone                                                                  | `_shared/appsRead.ts`                                       |
| Income interview      | the history lines the borrower sends                                                    | `_shared/intakeInterviewSignals.ts` (`bettingRead`)         |
| Payments with no name | the same round amount to QR codes 3 times or more a day: a question, never a find       | `_shared/unnamedPays.ts`                                    |
| Their own answers     | a betting site they name when we ask about a paper                                      | `_shared/incomeDocPhotos.ts` (`saidBetFlag`)                |
| Sign-up questions     | what they do in their free time, and if money for other people passes through           | `_shared/freetimeGambling.ts`, `_shared/gamingAnswer.ts`    |

## What a find does

A listed name in a history they send with pre-screening, as proof of income, on a proof link, or as the 30-day
money history before a loan request turns them down automatically
(George, 2026-12-13), when ₱1,000 or more was bet in all. Since 2026-12-27 not if they look like an agent of a betting site: see
the next two parts.

| Who                                 | What happens                                                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| New person (not approved, no loan)  | Rejected. Told the application is closed, not why.                                                              |
| Approved, or already has a loan     | No new loans. Told we can't offer a new loan, not why. An open loan is not touched: they are asked to repay it. |
| Paid us back before (since 2027-01-01) | Nothing by itself. Their request waits off the board, they are asked who it was for, and a person decides.   |
| Let back in by the team (`/reopen`) | Nothing automatic. The team's card gets a ⚠️ line.                                                              |
| Already rejected or blocked         | Nothing.                                                                                                        |

- "Paid us back before" = one repaid loan of theirs or more (George 2027-01-01: a month sent as one PDF counts whole, the same month in
  screenshots counts paper by paper, so a good borrower's next loan hung on how they sent it). A signed limit they went over stays a no.
- Every line to the team ends with a link: their request on Admin → Requests when one waits, else the evidence on their page.
- Undo: `/reopen @user`.
- Switch: `telegram_bot_settings.income_doc_gambling_reject` = `reject` (default), `observe` or `off`.
- Only a find made now counts. Nobody already in is looked at again by this rule.

Where the team sees it (one set of words, `_shared/betFind.ts`): the Gambling row on the person's page and call sheet,
"What doesn't add up" (and the post about a loan request), the truth funnel, and its own Telegram / Discord post for a
proof link. On a proof link nothing is automatic when the history is in another person's name, when only the AI calls it
betting, when it is a general word ("casino"), or when the file is not a money history (a payslip of a casino worker).
Check one link again: `kyc-cross-check` `{"proof_bets": "<proof request id>"}` shows it, `"dry": false` does it.

## ₱1,000 or more: no, unless they look like an agent

George, 2026-12-27: "reject people who are gambling unless it looks like they are a gambling agent". With
`telegram_bot_settings.request_decline` → `"gambling_unless_agent": true`, the table above counts again, and `_shared/agentLook.ts`
says who is held instead (code only, no AI), from every history they sent:

| Sign      | When                                                                                            |
| --------- | ----------------------------------------------------------------------------------------------- |
| volume    | ₱20,000 or more a month comes in from other people, in an account with 30 or more lines a month |
| one way   | 5 or more bets, and at most 10% of that money came back from the sites                          |
| one place | half or more of the money that comes in is from one and the same person, 5 times or more        |
| players   | 5 or more bets right after about the same amount came in, from 3 or more different people       |

- **They said they are an agent** (sign-up answer or chat): one sign is enough.
- **They said nothing:** volume, and also one way or one place. Not when half or more of what they bet came back to them.
- **They said they bet themselves:** never an agent.
- **No payment to a site in what we could read:** we can't tell, so held too.

Pay never counts as other people's money: only money from a named person or phone number does. Held = asked as in the next part;
who then says they work for a site goes on with the agent questions, and shows their agent page and receipts. A person decides.
Somebody who loads accounts for neighbours and is paid in cash looks like a player here: they are turned down unless they told us.
The amounts are our own, tried on 28 histories; no proven agent yet. The team's post always says why. Undo a no: `/reopen @user`.
A loan request of somebody whose betting was found before this rule still waits for a person, as in the next part.

## ₱1,000 or more: asked first

George, 2026-12-27: "design a better way". The table above said no before anybody asked whose bets they were. Somebody who loads
accounts for neighbours pays many betting names in small amounts, gets the money in cash, adds a few pesos and has no
partnership with any site: in a history that looks just like a player.

With `telegram_bot_settings.request_decline` → `"gambling_ask_first": true`, for the first two rows of the table (since the evening of
2026-12-27 only for who looks like an agent, or where we can't tell):

1. **Held, not turned down.** No automatic yes; a request, open or new, waits off the board (`team_check`).
2. **Asked on Messenger**, once for a person (`public.bet_ask_start`, then the betting questions below, matter `held`), at most
   two messages, in our own fixed words: were the payments for you, for other people, or both? If for other people, how much do
   you add for each ₱50? All of it for themselves = the second one is not asked again.
3. **One post** with their words, how much went to betting, their take-home pay, and whose betting it looks like. No answer in
   2 days, or Messenger closed: the post says so.
4. **A person decides, always.** Their word is not proof: OK only if their own pay covers the loan and the betting is small next to
   that pay. We don't ask for a partnership with a site, and never five things at once: the first person we asked that way left.

Also for somebody approved for the call or for loans. Never asked again for a later paper. Not changed: under ₱1,000, betting a
person accepted before, a signed limit, somebody let back in, a stated agent with players' money (their own list).
Anything but `true` = the automatic no of the table. Look at what it would ask anybody, with nothing saved or sent:
`messenger-stuck-alerts` `{"betting_goal": true, "dry": true, "held": true, "ids": ["<user id>"]}`.

## Agents of betting sites

George, 2026-12-26: ask gaming, gambling and being an agent for a betting site apart; check that a lot goes in and out; then
ask what kind of agent. "It's kinda gray": a stated agent can still borrow.

The sign-up question `gaming` is tapped. Since 2026-12-27 it asks "Does money for other people pass through your GCash or bank?"
(`src/app/screen/MoneyPicker.tsx`, `src/lib/gamingPick.ts`). A sign-up from before keeps its older question
(`GamingPicker.tsx`): games for fun, bets, agent, something else, none. The server reads both back
(`_shared/gamingAnswer.ts`), also when it was typed. A yes to the new one is an honest answer and never a no: it counts as work
for a betting site only when the name they give is on the list, or when betting was found in what they sent.

| What they say                           | What happens                                                                                                      |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Plays games for fun                     | Nothing. Gaming is not gambling.                                                                                  |
| Bets                                    | The 🎰 line: no automatic yes, a person looks.                                                                    |
| Agent for a betting site                | A 🎰 line with what they told us and what their history shows. A person always decides, never an automatic yes.   |
| Agent, but something is not said yet    | Asked first, at most three fixed questions: what they do and which site, how much and whose account, own betting. |
| No, but held for money that doesn't fit | When ₱100,000 or more a month that is not pay goes through in 60 lines or more, they are asked what it is.        |

Betting of ₱1,000 or more in their history turns people down automatically, unless they look like an agent (the part above). Then a
request waits off the board and a person decides. Saying "agent" with no sign of it in the history changes nothing.
Switch: `telegram_bot_settings.betting_agents` = `on` or `off` (turned down as before).

Our questions ask what a payment was for and who it went to, by its amount, day and time; whether it is betting is for us to
decide (2026-12-27). Who asks what we look at is told the truth (`support-chat/knowledge.md`), and the agreement a person signs
says that it is about betting. After they send a history they also tap who uses the account (`borrower_statements.used_by`):
the team sees it, it decides nothing.

## The goal: every betting question answered

George, 2026-12-26: "people answer but the application is still stuck ... there should be a goal, which is to completely answer
all the gambling related questions ... if they are not answered, ask more, via Messenger". Before this day an answer typed in
the chat never reached the "Ask them" link it belonged to, and a link sent back without the betting part was never asked
again.

`_shared/bettingGoal.ts` (rules, no AI, no database) and `_shared/bettingGoalRun.ts`, run by `messenger-stuck-alerts`
`{"betting_goal": true}` every 5 minutes, only when `public.betting_goal_due()` has somebody. One row per pre-screening in
`public.betting_goals`.

| What we know about them                 | What must be answered                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| Agent for a betting site, they say so   | what they do, which site, how much they earn, whose account the money uses, own betting |
| Bets, by their own answers              | which site, own betting and how much                                                    |
| Betting in their history, and we asked  | what those payments were, own betting and how much                                      |
| Held for ₱1,000 or more of betting      | who it was for, and what they add for each ₱50 (at most 2 messages)                     |
| Nothing found, but we asked if they bet | own betting, and how much when yes                                                      |

- **Read:** their words from the sign-up, the follow-up rounds, the links and Messenger. An answer counts only when the words
  are really in a message of theirs (checked in code) and a second AI question agrees.
- **Ask:** only what is open, at most 3 of our own fixed questions in one message, at most 3 times, 8 AM to 10 PM Manila time,
  inside Messenger's 24 hours, never in the first hour after a person of the team typed there. Never why we ask.
  A question of ours they answered half of is not sent again: we ask only the missing part, or a person reads the rest.
- **Settled:** the open "Ask them" link gets their words and counts as answered, the 🎰 line says what they said, and the team
  gets one post. When we stop asking (3 times, 2 days without a word, or the chat closed), one post says what is not said.
- **A person decides, always.** Nothing here approves or turns anyone down. The automatic follow-up goes first for 24 hours.
- **Not only betting** (2026-12-27): the same list also holds what else our check left open, like other loans or why they need
  the loan. See `docs/STUCK_PEOPLE.md`, "The top of the ranking".
- Stuck people and New applicants say "3 of 5 betting questions answered, still open: ...".

Switch: `telegram_bot_settings.betting_goal_since` = the time to start from; no row = off. Look without doing anything:
`{"betting_goal": true, "dry": true, "ids": ["<pre-screening id>"]}`.

## An agent shows it: receipts for payments we pick

George, 2026-12-26: an agent should be able "to explain themselves but add evidence". Until then we only asked questions, and
"it is my players' money" was their word. Now they show it, and they can't choose which payments: we pick them.

`_shared/agentProof.ts` (picking and words, pure, also used by the admin page and the link page), `_shared/agentProofAsk.ts`
(their histories, making the link), `_shared/agentProofCheck.ts` (reading what they send). It is a normal proof link with:

| Ask                              | Item id         | What they send                                                                      |
| -------------------------------- | --------------- | ----------------------------------------------------------------------------------- |
| Receipts from your players       | `bet_business`  | for up to 3 casino payments of theirs: the receipt of the player who sent the money |
| Receipts for paying your players | `agent_payouts` | for up to 2 withdrawals: the receipt that shows they passed it on                   |
| Your agent page                  | `agent_page`    | a screenshot with their name or number and what they earned                         |
| Your account on the site         | `agent_account` | the profile page with the name or number on it                                      |

- **Picking:** the biggest payment of a day, different days first, from their peso histories of the last 120 days. A name on our
  betting list, never a general word ("casino") alone. The payments are saved on the ask (`items[].list`).
- **The second look** (`_shared/agentSecondLook.ts`): the saved history is not enough. On a screenshot full of tiny print the
  reader made payments up, with balances that added up: for the first real agent two of three picks were wrong. So the pictures
  are read again, twice, and the AI is not told what the saved history says: once the whole page, once cut in strips and twice as
  big. A payment is asked about only when two different looks agree on the amount, the site, the day and the minute. The saved
  history counts as a look of its own only when another AI made it. Up to 12 pages, about a minute, a few cents.
- **Nothing sure:** nobody is asked by itself. The team post says there are casino payments we could not read for sure, and the
  "Ask for proof" box says the same: open the history and add the payments you can see.
- **Asked by itself:** when an agent has answered every betting question (above), in the daytime, once in 60 days, only while
  nobody said yes or no. No casino payment in their history = not asked, the team decides as before.
- **By hand:** "Ask for proof" → "Proof they are an agent of a betting site", for anyone, also someone we said no to. The team
  can leave a payment out or add one.
- **The check:** the AI only copies the receipts. Code compares: from a day before the payment until 5 minutes after it, 95% to
  125% of the amount (a payout 75% to 102%, within a day after it), several receipts can add up, one receipt counts once. It
  says when a receipt is in their own name, and when that money is not in a history of theirs that covers the day.
- What they send here never goes to the automatic betting check: it shows betting by nature.
- **A person decides, always.** "Looks good" on the link is the yes to the proof, not to a loan.

Switch: `telegram_bot_settings.agent_proof` = `on`; anything else = not asked by itself (by hand always works).

## Whose betting is it

George, 2026-12-26: tell apart "gambling addiction", "a gambling agent" and "someone who claims it's their partner". One answer
per person with betting in their papers or answers, for the team only. **It decides nothing**: no yes, no no, no hold, and the
borrower is never told or asked anything by it.

`_shared/betWhose.ts` (facts, prompt, rules and words; no AI, no database), `_shared/betWhoseRun.ts` (loads, asks, saves).

Who is looked at: everybody a betting check marked, and everybody whose history lines have a name from our list
(`gambling_merchants`), because a check that failed leaves no mark.

1. **Facts, by code**, from their peso histories of the last 120 days: how many bets and how much, bets within 15 minutes of the
   bet before, payouts bet again within 30 minutes, bets at night, bets that empty the account, bets right after about the same
   amount came in from a person (and from how many people), payouts that went on to a person, payments that name nobody. Money
   from a bank account that names nobody is kept apart: it can be their own. The same history sent twice counts once.
2. **The AI says two things only:** what they tell us (their exact words, from the sign-up, the follow-ups, the links and
   Messenger) and what the money looks like. It also names what does not go together, and the one thing that would settle it.
3. **Code checks and answers.** Words that are not in a message of theirs are dropped, and so is a number we did not count. Then
   a fixed table gives the answer, so the same two readings always give the same one:

| They say                  | The money looks like   | Answer                                                         |
| ------------------------- | ---------------------- | -------------------------------------------------------------- |
| partner, family, a friend | anything               | "they say it is ...". **We can't prove that**, nor disprove it |
| they bet                  | anything               | they bet themselves                                            |
| agent                     | players' money         | agent                                                          |
| agent                     | players and own play   | an agent who also bets                                         |
| agent                     | own play, or no answer | can't tell: not proven                                         |
| agent and also bets       | anything               | an agent who also bets, and whether the money fits             |
| nothing, or "no"          | one person playing     | looks like they bet themselves                                 |
| nothing, or "no"          | anything else          | can't tell                                                     |

- **A partner can never be proved:** a history does not show who held the phone. The team sees that every time, with how much more
  went to the sites than came back, because it is still this account that has to pay us back.
- **No cut-offs and no score.** On 2026-12-27 we had not seen one proven agent, so nobody knows yet what one looks like. Look at
  the facts again when real agents have shown receipts.
- **Not proof of "no agent":** players can pay in cash or on another account. Fewer than 5 bets with a time show no pattern.
- **Screens full of tiny print can be misread** (see "The second look" above), so the page says "from what we could read".

Where the team sees it: under the betting post (a proof link with betting, the answer to "who made the payments", every betting
question answered), as one line in the note with their Messenger answers, and on the person page under Gambling. Kept in
`public.bet_whose`, one row per person. `messenger-stuck-alerts` `{"bet_whose": true}` looks again within 10 minutes when they
write or send something new, **also when we already said no**: people explain afterwards. A post never waits much longer than a
minute for it, and goes out without it when the AI is down.

Switch: `telegram_bot_settings.bet_whose_since` = the time to start from; no row = off everywhere. Look without saving:
`{"bet_whose": true, "dry": true, "ids": ["<user id>"]}`.

## Receipts sent on Messenger

George, 2026-12-25: "build the betting alert for messenger receipts". A photo from Messenger that is not proof of income
(one payment receipt, a screenshot of an app) is answered and then removed from their papers. Until this day a betting name
on it went with it: a receipt to a betting site only said "not proof of income" in a support ticket.

- Before the photo is removed, `_shared/receiptBets.ts` looks for a betting name in three places: the line-by-line photo
  read, the rows, and the reader's own words ("receipt for ₱500 paid to ...").
- Found: one post "🎰 BETTING on a photo from Messenger" in the team chat (with the photo) and on Discord, once for the same
  photo. A name only the AI calls betting, or a general word alone ("casino"), says "May be betting, please look".
- It is kept in `public.receipt_bets` and shows in the Gambling row, in "What doesn't add up" and in the post about a loan
  request.
- **Nothing is automatic**, whatever the amount: one receipt does not say whose account paid. The borrower gets the same
  answer as before, and is not told about it.
- A photo our AI could not read for betting, with nothing in the reader's words, gives no post.
- Try one photo: `kyc-cross-check` `{"receipt_bets_try": "<path in income-docs>", "start": true}` writes what it finds in
  the function's log. It saves and sends nothing.

## Payments with no name

George, 2026-12-25: "how to flag it correctly". The checks above look for a name. A line like "Qr Payment", "Pay via Scanned
QR" or "Payment to Bancnet P2M Send" (how GCash writes a QR payment to a shop at another bank) has none, so "Betting: ₱0" was
true and said nothing. Most of those payments are food and shopping. `_shared/unnamedPays.ts` only looks at one pattern:

- the **same round amount** (₱500 or more, a multiple of ₱100), **3 times or more on one day**, in pesos, in their own history;
- a line that names somebody does not count, a payment that came back ("Reversal", "Refund") takes one away, and the same line
  on two screenshots is one payment.

Tried on every saved history on the day it was made: most people with such payments do not have the pattern. Some who do were
betting by name in other papers, and for the others we do not know. So it is **a question, never a find**:

- They are asked, in neutral words, who they paid and what for: when the paper is read as proof of income, and again with a loan
  request if it is still open. Same question id (`d_unnamed_pays`), so nobody is asked twice.
- The team sees "Payments with no name" with the days and amounts in "What doesn't add up" (90 days back), on the statement card
  and in the lines for the call. Once they answered, their words are in it.
- It is not called betting, its pesos are not added to what was bet, it takes no points, and it holds or turns down nobody.
- If their answer names a site on the betting list, the paper gets the orange `gambling_maybe` mark: a 🎰 line for the team, no
  automatic yes, and no automatic no.
- Not covered: other amounts every time, two a day, amounts under ₱500, a day split over two screenshots, and a sign-up
  history before any paper or loan request (the team sees it, the app does not ask yet).

**"Web Pay" again and again** (2026-12-28, `_shared/webPays.ts`). GCash writes "Online Payment - Web Pay" for a payment on a
website and does not say who got the money; online betting sites are often paid this way. **3 or more on one day, whatever the
amounts**, gives the paper the orange `gambling_maybe` mark: no automatic yes, no automatic no, no points off, and the pesos are
not added to what was bet. The team is told (the paper, the statement card, the sign-up card, "What doesn't add up").
Since 2026-12-30 a paper with no such day gets the same mark for **3 or more within 7 days** (one or two every day). That only
tells the team: the link below still asks about single days with three.

**What each "Web Pay" payment was** (2026-12-30, `_shared/webPayRead.ts`, `src/app/admin/user/webPayApi.ts`,
`public.admin_web_pay_papers`). A GCash screenshot hides the name, GCash's own PDF prints it. So over everything we hold of one
person, a Web Pay payment is matched with the named line of the same payment in another GCash paper: same day, same amount, 0 to
3 minutes earlier on the PDF. Then it is traced: to a betting site, or to a shop. No such line = "name not found", never
"betting". Five answers: `betting` (at least one traced to a betting site), `likely` (none traced, 3 in 7 days, betting by name
elsewhere), `maybe` (the same without betting by name), `few`, `named` (all traced, none to a betting site). Worked out when the
page asks, nothing is saved. For the team only, it decides nothing. What settles an open one is the PDF of their GCash history.
Measured on 2026-12-30: all 11 payments that could be traced went to betting sites, but they are from two people only.

**Asking them for the PDF** (`_shared/webPayAsk.ts`, `webPayAskRun.ts`, `public.start_web_pay_proof`, job
`web-pay-ask-30min`). They get one proof link, made by "Web Pay check", that asks for their GCash history of the last 30 days as
a PDF: a GCash screenshot does not say who got the money, the PDF does. Fixed words that never name betting. Anybody with a run
(3 on one day, or 3 within 7 days), whatever the amounts, in a paper of the last 7 days; a run that started more than 25 days
ago is left out, because the PDF would not show it. Every 30 minutes from 8:00 to 21:00 in Manila, once in 60 days, 5 people a
run. Not to a closed account, not when betting was already found by name, not while the team is in the chat, and not while a loan
request or another link of theirs is waiting. Not either (`app_private.web_pay_ask_stop`, 2026-12-30) when we hold a GCash PDF
that shows those days, when a PDF of theirs waits for its password, when they were asked for a history 3 times in a day, or when
a file of theirs is not read yet. The row (`web_pay_pdf`) is a history row for the one list, but "looks good" on it never stands for the
month of history. The PDF by another door closes the link (`web_pay_settle`). The link never puts a request on hold and never
removes one (`proof_hold_needed`, `proof_guard_rows`), and the papers rule looks past it. Switch
`telegram_bot_settings.web_pay_ask` = `on`; no row = off. `{"web_pay_ask": true, "dry": true}` to kyc-cross-check shows who, why
and the words, and who is not asked and why. It sends nothing.

## Transfers with no name

George, 2026-12-28. Some bank apps write every transfer as "Inter-bank fund transfer" and nothing more. A history like that was
read as "regular transfers out, no gambling lines", so where the money goes was called shown. `_shared/noNameTransfers.ts`:

- in a **peso bank history**, 60% or more of the money out goes in transfers that say neither who nor where, 8 or more of them
  and ₱5,000 or more. Cash withdrawals, fees, QR payments and GCash "Send Money" are not counted;
- and no **other account** of theirs shows at least half of the same days (another kind of wallet, another known bank, or
  another account number).

Then they are asked for the last 30 days of the account the money goes to (`moreAsks.ts`, question `p9`, flag
`spending_account_not_sent`, switch `more_paper_asks`). Until it is here nothing is approved by itself and "All clean" is not
said. It takes no points and turns nobody down. A typed answer goes to the team and does not lift it; the paper does, and so
does a yes from the team. At sign-up the goal check then says "where the money goes" is not shown.

## How much was bet

George, 2026-12-22: "users with some betting, under a total of 1000 pesos, it should warn us... a loan hold instead of an
outright rejection". Real people had been turned down over ₱10 and ₱80.

| Betting in all           | What happens                                                                                             |
| ------------------------ | -------------------------------------------------------------------------------------------------------- |
| ₱1,000 or more           | The table above.                                                                                         |
| Under ₱1,000             | Nobody is turned down. The team gets a ⚠️ line, no automatic ✅, and a loan request waits off the board. |
| The amount can't be read | The same as under ₱1,000: nobody is turned down on an amount we never saw.                               |

- "In all" is the biggest total any one of their papers shows, never the sum: the same history is often sent twice. Money
  won back is not counted (`_shared/betSize.ts`, `app_private.betting_finds`).
- When some photos could not be read, the line says that it can be more. Only names on our list are added up.
- A request that waits has `on_hold_reason = 'team_check'`. Admin → Requests says how much was bet: Approve puts it on the
  board, or remove it. After Approve the same find does not hold them again; a new one does. The borrower only sees that
  our team is checking it.
- The line is `telegram_bot_settings.request_decline` → `gambling_hold_under` (1000; 0 = any betting turns down).

## Photos

Screenshots, photos of a screen and scanned PDFs are read twice, side by side: once for the amounts (DeepSeek) and once
line by line for betting (Gemini, `checkPhotosForGambling` in `_shared/statementGambling.ts`). The amount read alone is
not enough: on 2026-12-13 it saved "betting ₱0" for screenshots that showed a listed site on 11 lines.

- "Betting: ₱0" and "No gambling ✅" are only said when every photo was read line by line.
- If that read fails (Gemini down or out of credit, an empty answer), the team reads "couldn't be checked for gambling"
  on the card and on the person page, and the proof does not approve itself. The borrower is told nothing and is not
  asked to send the photo again. The backup reader then reads the photo (see below), also only for the team.
- A listed name on a photo follows the rule above. A name only the AI calls betting, or a general word alone
  ("casino"), is for the team: no automatic reject, no automatic approval.
- A payslip photo is not held up by a failed check. If betting lines are seen on one, the team is asked to look.
- Photos sent before 2026-12-16 were not read this way, so old photo statements say "couldn't be checked".
- What it costs: about 1 to 2 US cents a photo. In `ai_usage` it is `statement_gambling` and `income_gambling`
  (pre-screening is `prescreen_gambling`, late reads of proof of income and proof links are `late_paper_gambling`, photos left out are `leftout_gambling`, papers sent later are
  `late_gambling`, history photos read again are `retry_gambling`).

## Photos they sent and then left out

During the sign-up questions a photo can be replaced, or its card skipped afterwards. Only the last answer goes into the
final send, so until 2026-12-16 the earlier photo was never checked. Now the pre-screening grade also reads it, line by line.

- A find is a 🎰 line for the team and no automatic ✅. **It is never an automatic turn-down**, also for a listed name:
  the photo may be somebody else's account, sent by mistake. A person opens it and decides.
- A photo that can't be read says "couldn't be checked for gambling", and there is no automatic ✅.
- The photo is in "Files they sent" on the person page, marked "They sent this during sign-up, then left it out".
- The borrower is told nothing, and the line is never turned into a question to them.
- Not read: bills, a second copy of a photo they did send, a PDF with a password (they were asked for another copy), and
  photos of someone who never pressed send (nobody decides on them). The newest 8 are read; more than that is said.
- The result is saved apart from the main find: `pre_screenings.grade.left_out_photos`.

## Papers they send after applying

Since 2026-12-17 papers sent after the pre-screening was sent are kept until somebody decides. The grade ran before they
came in, so the 30-minute sweep (`prescreen_sweep`) reads them, ten minutes after the last one.

- Each paper is read line by line for gambling. A find is a 🎰 line for the team and no automatic ✅. **It is never an
  automatic turn-down**, also for a listed name. It is saved apart from the main find: `pre_screenings.grade.late_papers`.
- Their proof of income is graded again with all their papers, and the 0-100 score follows. Their answers keep their
  points. The medical read and the 2-hour medical clock (`graded_at`) do not change. Nobody is approved, turned down or
  messaged. The team gets one reply under the card.
- While questions are out on Messenger only the gambling check runs. The score waits until they are done.
- Until it is read there is no automatic ✅. After three tries that did not work the team is asked to open the papers.
- By hand: `kyc-cross-check {"prescreen_late": "<id>", "dry": true}` works it out and changes nothing.

## Photos our AI could not read

When Google is busy or out of credit the score can come through while the line-by-line read of the photos does not. Since
2026-12-17 the 30-minute sweep (`prescreen_sweep`) reads those photos again by itself, for people in pre-screening nobody
has decided on yet, up to 7 days after their grade. It covers the history, photos left out and papers sent later.

- Only the gambling read is done again. The score, the answers, the medical read and the 2-hour medical clock
  (`graded_at`) do not change.
- **It never turns anyone down, approves anyone or messages them**, also for a listed name: the automatic turn-down above
  runs only right after a full grade. The team gets one reply under the card: gambling found (with the names), nothing
  found, or no money history on the photo.
- The "couldn't read every screenshot" line goes only when the photos were really read. A read that
  saw not one line counts only when the grade said the paper is no history (a payslip, for example).
- It waits while questions are out on Messenger, and leaves people alone whom the main AI is about to grade again.
- Our AI being down or too busy uses up no try. Otherwise there are 6 tries, after 0, 1, 2, 4, 8 and 16 hours. Then the team
  is asked once to open the photos. What stopped a read is in the function's log and in the dry answer (`why`). The count is in `pre_screenings.gambling_tries` / `gambling_tried_at`; a new grade starts at 0.
- Not covered here: proofs of income (they have their own late check, below), and what can never be
  read: a PDF with a password, a file that is too big, a scan with too many pages. The 30-day money history has its own
  late check, below.
- By hand: `kyc-cross-check {"prescreen_gambling_retry": "<id>", "dry": true}` reads them, says it and changes nothing.

## History photos nobody checked

The line-by-line read of history photos began on 2026-12-16. Photos of a 30-day money history sent before that day have
no mark, and a read that failed was never tried again: on 2026-12-25 45 histories said "couldn't be checked for
gambling", and a request went on the board with five such photos (George: "make sure that doesn't happen again").

Since 2026-12-25 the 30-minute sweep finds those histories (the last 60 days) and reads their photos
(`_shared/statementPhotoRecheck.ts`), three histories a sweep, twelve photos a call, at any hour.

- **It never turns anyone down, approves anyone, holds a request or messages the borrower.** It writes only the photo's
  mark (`files[].gambling`, through `public.statement_photo_marks`). `bet_names`, `bet_total_php` and `bet_hold`, which
  hold and turn down by themselves, are not touched.
- A clean read takes the "couldn't be checked" line away. A listed name found late goes on the mark, which the person
  page, the Fund window and the risk check show as "may be betting, please look", and the team gets one post.
- A photo that was read is never changed. Closed accounts are skipped. A history that is not sent yet is
  left alone, however old: the borrower's next upload copies the names on its photos into `bet_names`, so a late find
  there would hold or turn down by itself. It gets its late check once it has been sent.
- Only pictures. A scanned PDF that failed is left to a person.
- Our AI not answering at all uses up no try, nor does a run that read something new. One photo Google keeps refusing
  does use one. Photos that failed before start at another place on every try. Otherwise 4 tries, after 0, 2, 8 and 24
  hours (`borrower_statements.photo_check_tries` / `photo_check_at`). After that the line stays and a person looks.
- The card with the Approve button says which photos are still open and which names were found late, first in "What our
  checks found" and again before the yes ("Approve anyway?"). It never stops an approval. The same lines stand above "Allow one loan" and
  "Looks good" (`src/app/admin/PaperWarnings.tsx`). They cover money histories (also PDF pages nobody read), proofs of income (also one still being read, or
  stuck), proof links and history photos from the sign-up interview. It reads `public.admin_paper_checks`
  (`not_checked`); the words are in `src/app/admin/paperCheckLines.ts`.
- The warnings are read again each time an Approve form opens, and on the proof links after Refresh and every action. The
  button waits for them, or for "could not be loaded". Approve, "Allow one loan" and "Looks good" send the time of that read
  (`seen_at` on the audit rows `request_approved`, `papers_pass_given`, `proof_looks_good`): each settles only what came in
  before it, and "Looks good" only that link. Without the time nothing is settled. From when on they settle a line at all is
  `live_since` in `app_private.paper_not_checked`.
- **When it is not certain that a file was checked, the card says so.** A money history from before the betting check
  (2026-12-14) says "Nobody has checked this history", also when it is only a PDF. A PDF next to photos stays "not checked"
  after the photos were read late. A proof link answered again is "not read" until a read that began after that answer is
  saved (`bet_find.read_at`), and a name seen on it before is still said.
- By hand: `kyc-cross-check {"statement_photo_recheck": "<statement id>", "dry": true}` reads them, says it and changes
  nothing. `"run"` instead of an id does what the sweep does. `"start": true` starts one history now, or says
  why not.
- The Fund window makes a fresh risk check when photos were read after the saved one, and the Users page works its
  numbers out again.

## Screens too full for the line read (2026-12-25)

One phone screenshot of a GCash PDF holds about 70 small rows. The line read got two of those at a time, with "medium"
thinking, and gave no answer in 45 seconds, twice. A month of betting on six such screens was then only "not checked",
while the copy of the same screens had every betting row and the AI's own read of the link said "heavy gambling".

- The line read now gets **one screenshot at a time** with "low" thinking, like every other reader of these screens (more
  than 12 = two at a time; a pair that fails is read again one by one). A reply that was cut off keeps its lines and is
  "not read".
- On a proof link the **copy** of the same files (`document_scans`) is checked too, by code, when the line read found
  nothing or could not read everything. Its rows count like the text of a PDF, with the same ₱1,000 rule.
- Still not read, and the AI's few lines about the link say there is betting: the post says **"🎰 May be betting, please
  look"** with those words, and the Approve card and the person page show it. Nothing happens by itself on words alone.
- A row on two screenshots counts once. Money that came in, another currency, or a sign that says the opposite of the words
  is never money bet. A copy that is not a money history (a payslip) only tells the team.
- While the check waits for the copy, nothing on the page says the betting counts. A newer look at the same link is never
  written over, and after a person pressed "Looks good" a new find is told but does nothing by itself.

## Photos on proof of income and proof links nobody checked

The same gap was open on the two other ways in: proofs of income and proof links with history photos nobody had read for
betting. Since 2026-12-25 the same 30-minute sweep reads them
(`_shared/latePaperPhotos.ts`), three papers a sweep, both kinds together, twelve photos a call.

- **It decides nothing.** Nobody is turned down, approved, held, closed, graded again or messaged. What it read is kept in a
  table of its own, `app_private.late_photo_checks`, and never on the paper. The paper's own fields feed rules that act by
  themselves: `income_documents.flags`, `checks` and `decision` (the automatic approval, `app_private.betting_finds`, the
  ₱1,000 rule, the holds) and `proof_requests.bet_find` (the same rules, and the loan agreement). **No rule that decides may
  ever read `late_photo_checks`.**
- A find is one post to the team, with the person's profile button. Names the paper already said are no news, and a name is
  posted once (`told_names`), also when the paper is sent again: then only a new name is posted. If some photos could not be
  read yet, the post says so.
- "Could not be read" is never "no betting". A photo counts as read only when Gemini copied lines from it. What Gemini can't
  read goes to the backup reader: a name it saw is for the team, and the photo still says "not checked".
- **The amount, too (2026-12-27).** A history sent as screenshots could be counted as a little betting where the photos show
  many times that: the first reader had garbled the names or left photos out, and this late read skipped it because some
  betting had been found. So betting found in the rows no longer means "read", only a read of the photos does. The late
  read now keeps each photo's betting rows (names on our list only) and adds them up over the paper, the same row on two
  screenshots once (`_shared/lateBets.ts`). From ₱500 more than the paper says, that amount is a find: the post, the
  Approve card and the note written on an approval say it. The paper's own amount does not change, so no rule sees it.
- Which papers: `app_private.late_photo_papers`. Proof of income: a money history, or a paper with money rows on it, whose
  gambling check does not say the photos were checked. Proof link: a money history we asked for, never read or read in part.
- Left alone: closed accounts, papers that a person turned down or that were sent back, links not sent yet, a paper sent
  again in a newer one, and a paper our reader still has. Approved papers are read, and so are papers our own betting rule
  turned down when the account is open again. A PDF is left to a person.
- People with a loan request or a loan form open go first, then the fewest tries, then the newest.
- Tries as above: 4, after 0, 2, 8 and 24 hours, the last 60 days. One try is one go at all its open photos. It is given back
  only when our AI did not answer at all. Every photo is saved as soon as it is read.
- By hand: `kyc-cross-check {"late_paper_photos": "<income document or proof request id>", "dry": true}` reads them, says it
  and changes nothing. `"run"` and `"start": true` work as above.
- The "Gambling" row lower down on the person page still says what the paper itself says. The late result is on the Approve
  card.

## The backup reader

Since 2026-12-17 a photo Gemini can't read is read by DeepSeek's text reader (George: "Yes, build it"). Gemini always goes
first. The backup reader comes in right after a new try that did not work, and while Google is down the 30-minute sweep
sends it everyone who waits, also people whose whole grade waits for Gemini.

- It only copies the words off the photo. Code then looks for the names on the team's list. It **can't see a site that is
  not on the list**, and it can drop or misread a word, so no amounts and no counts are shown.
- A name it saw is a 🎰 line for the team ("Our backup reader saw ...") and one reply under the card. **It is never an
  automatic turn-down**, no automatic ✅, and never a question to the borrower. The admin scorecard shows it as 50 ("ask").
- "Saw no name from our betting list" is not "no gambling": there is still no automatic ✅, and Gemini reads the photos
  again when it can (its 6 tries do not change). When Gemini has read them, its answer replaces that line. A name the
  backup reader saw stays on the grade until somebody decides.
- What it can't read either still says "couldn't be checked". It starts on a photo at most 3 times.
- It reads one photo at a time, because the key is shared with the income reads, and stops after about two minutes: what it
  did not reach is unread, never clean.
- Where it is saved: `pre_screenings.grade.gambling_backup`, apart from `grade.gambling`, the only part the automatic
  turn-down reads.
- Cost: $0.000225 a photo (twice that when it needs the second way of reading). Not in `ai_usage`, whose prices are per
  token: the function's log has a `gambling_backup` line with the photos, the cost and the time.
- Off: `telegram_bot_settings.gambling_backup_reader` = `off` (no row or anything else = on).
- The 30-day money history and proofs of income have it too, since the same day (George: "Yes, add it"). There a listed
  name does turn people down by itself, so this reader's answer is kept away from that name list (`photoBackup`,
  `backupOnly`). It runs once, right after Gemini could not read a photo of the upload, one photo at a time, and only in
  the time the photo check already had (72 seconds), so nobody waits longer for an upload:
   - money history: a name it saw is on the photo's mark under `ai`, shown as "🎰 May be betting, please look: ...". It is
     never in `bet_names`, the list the turn-down reads;
   - proof of income: "Our backup reader saw ... on the photos" is a `gambling_maybe` flag, never the red one. No automatic
     approval, no points off. Sent again later and Gemini finds nothing: the name stays for the team;
   - on both the photo still says "couldn't be checked", whatever this reader saw;
   - the AI that thinks of questions for the borrower is not told (`flagsForOpinion`);
   - not covered: a photo in a payslip send (its answer isn't used: the employer's name is printed on it), and a scanned
     money history longer than 6 pages (its own rule is below).
- By hand (pre-screening): `kyc-cross-check {"prescreen_gambling_retry": "<id>", "backup_reader": true, "dry": true}`.

## What stays with the team

These stay a 🎰 flag for the team (no automatic ✅, no automatic reject):

- a line only the AI called betting (a site not on the list)
- the free-time answers ("I play casino games")
- a history that couldn't be checked
- any gambling on a photo they sent during sign-up and then left out, also a listed name
- any gambling on a paper they sent after applying, also a listed name
- anything the backup reader saw, also a listed name (pre-screening, money history and proof of income)
- betting apps in the apps screen recording
- a money history with another person's name on it, or with only a generic word ("bet", "casino")
- the income interview's betting total (it holds them above one fifth of proven income or on 8+ days in 30)

## Long statements

The AI reads up to 100 pages of a PDF (amounts, totals). A longer PDF, or one with pages the AI could not read in
time, also has the text of every page checked for the listed names, with no AI and no page limit.

## Scanned PDFs

A scanned PDF is photos of pages: it has no text to search. The AI reads its page photos for the listed names
instead (up to 40 pages).

- Pre-screening: the page photos are read like screenshots. If they can't be taken out of the file, or the scan is
  longer than the limit, the card says "A scanned PDF couldn't be fully checked for gambling" and there is no
  automatic ✅.
- Proof of income: the same since 2026-12-16 (before that only the rows the amount reader copied were checked).
- Money history: the amount reader sees the first 6 page photos only. A longer scan has every page photo read for
  the listed names. If some pages can't be read and no listed name was found, the file counts as unreadable and
  the borrower is asked to send it again.

## Known side effects

- Names match whatever the spacing, so "Game Master" or "Play Mate" as two words count too.
- A find turns people down automatically, so check what a name is before adding it.

## Not gambling

Game top-ups (Mobile Legends, Codashop, Steam, Garena) are gaming, not gambling. They are counted apart and
are not a reason to reject.

## Not on the list

- PINDUODUO: a shopping app, not gambling. Taken off on 2026-12-13.

## Testing the check

`kyc-cross-check {"gambling_bench": true, "ids": ["<id>"]}` runs today's check again on past applicants whose answer
the team knows (`telegram_bot_settings.gambling_benchmark`). It writes nothing. One id per call.

Add `"reader": "deepseek_ocr"` or `"deepseek_ocr_layout"` to read the photos with DeepSeek's text reader instead of
Gemini (`_shared/gamblingBenchText.ts`). It is the backup reader's own code, so run it after a change there. A photo
whose read breaks is read once more in the other mode. DeepSeek allows about 15 reads at the same time: send a
few people at a time.

## Adding a name

1. Add it to `gambling_merchants` in `telegram_bot_settings` (live at once).
2. Add it to `GAMBLING_SEED` in both files above, with a test line, so a reset list still has it.
3. Add the name to this page.
