# Gambling checks

Rule (George, 2026-12-13): **if a borrower has any of these names in their money history, reject.**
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

Anything like these counts too: a casino, betting, e-sabong, bingo, lotto, slots, color game or e-games site,
or the company behind one. Spelling and spacing don't matter ("BINGO PLUS", "bingoplus", "GameZone").

The full list the checks use is longer. It is made of two parts, added together:

- the team's list: `telegram_bot_settings.gambling_merchants` (a JSON list; a change is live at once, no deploy)
- the built-in list: `GAMBLING_SEED` in `supabase/functions/_shared/intakeInterviewSignals.ts` and its copy
  `src/lib/intake/interviewSignals.ts` (the two copies must be the same; a change needs a deploy)

## Where the names are checked

| Where                 | What is read                                                                        | File                                                |
| --------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------- |
| Pre-screening         | every line of the e-wallet / bank history (PDF text, and an AI read of screenshots) | `_shared/statementGambling.ts`                      |
| Proof of income       | every row of the document                                                           | `_shared/incomeDocs.ts` (`gamblingFlag`)            |
| Apps screen recording | app names on the phone                                                              | `_shared/appsRead.ts`                               |
| Income interview      | the history lines the borrower sends                                                | `_shared/intakeInterviewSignals.ts` (`bettingRead`) |
| Free-time questions   | what they say they do and earn from                                                 | `_shared/freetimeGambling.ts`                       |

## What a find does

A listed name in a history they send with pre-screening, as proof of income, or as the 30-day money history
before a loan request turns them down automatically
(George, 2026-12-13). One line is enough.

| Who                                 | What happens                                                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| New person (not approved, no loan)  | Rejected. Told the application is closed, not why.                                                              |
| Approved, or already has a loan     | No new loans. Told we can't offer a new loan, not why. An open loan is not touched: they are asked to repay it. |
| Let back in by the team (`/reopen`) | Nothing automatic. The team's card gets a ⚠️ line.                                                              |
| Already rejected or blocked         | Nothing.                                                                                                        |

- Undo: `/reopen @user`.
- Switch: `telegram_bot_settings.income_doc_gambling_reject` = `reject` (default), `observe` or `off`.
- Only a find made now counts. Nobody already in is looked at again by this rule.

These stay a 🎰 flag for the team (no automatic ✅, no automatic reject):

- a line only the AI called betting (a site not on the list)
- the free-time answers ("I play casino games")
- a history that couldn't be checked
- betting apps in the apps screen recording
- a money history with another person's name on it, or with only a generic word ("bet", "casino")
- the income interview's betting total (it holds them above one fifth of proven income or on 8+ days in 30)

## Long statements

The AI reads up to 100 pages of a PDF (amounts, totals). A longer PDF, or one with pages the AI could not read in
time, also has the text of every page checked for the listed names, with no AI and no page limit.

## Scanned PDFs

A scanned PDF is photos of pages: it has no text to search. The AI reads its page photos for the listed names
instead (up to 40 pages).

- Pre-screening and proof of income: the page photos are read like screenshots. If they can't be taken out of
  the file, or the scan is longer than the limit, the card says "A scanned PDF couldn't be fully checked for
  gambling" and there is no automatic ✅.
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

## Adding a name

1. Add it to `gambling_merchants` in `telegram_bot_settings` (live at once).
2. Add it to `GAMBLING_SEED` in both files above, with a test line, so a reset list still has it.
3. Add the name to this page.
