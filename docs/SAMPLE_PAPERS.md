# Papers that say they are not real

Rule (George, 2026-12-26): **if a paper carries an AI tool's disclaimer, reject automatically.** AI tools print one on
what they make: "SAMPLE PAYSLIP, NOT AN OFFICIAL PAYROLL DOCUMENT", "unofficial mockup", "do not use as proof of income".

- Only words **printed on the paper** count, never what an AI thinks of it. On a photo, two reads must both see them. A PDF is read by its own text.
- Enough alone: an (unofficial) mockup, "for layout / demo purposes", a fictional payslip, "AI-generated payslip". "Sample payslip" needs one more: "not an official payroll document", "do not use as proof of income", "changed as requested".
- One soft sign alone: a person looks, no automatic yes.
- Normal, never counted: "not an official receipt", "not valid for claim of input tax", "system generated, no signature required", "for reference purposes only". An "AI" stamp alone has its own rule (photo enhancers like Remini).
- The same end for a photo whose **file** carries the AI stamp and ChatGPT's own name (George, 2026-12-26). No AI reads it: it stands in the file. Other makers stay with the team. The app never says anything about it to the borrower.

| Who | What happens |
| --- | --- |
| New person | Rejected. Told it is closed, never why |
| Approved, or has a funded loan | No new loans, a request comes off the board. An open loan stays |
| Let back in by the team before | Nothing by itself, the team decides |

Where: sign-up papers, proof links, loan, Documents and Messenger papers, money histories, bills. The printed words go to
the team chat, on the paper's checks, and in a team note on the person's file.

Switch: `telegram_bot_settings.sample_papers` = `reject`, `observe` (only says it) or `off`. Code:
`supabase/functions/_shared/samplePaper.ts` (reading) and `samplePaperReject.ts` (acting). To try it on saved papers
without touching anyone: `kyc-cross-check {"sample_papers": {"ids": [document_scans ids]}}`.

## Papers that can't all be true (George, 2026-12-29)

Somebody sent two histories of one bank for the same days, one with ₱4.15 left and one with ₱152,500, and got 88 points.
Every paper was fine on its own. These warnings are **red, on top**. They stop every automatic yes, and a person decides.
**None of them turns anybody down**, and none is ever told to the borrower.

| Warning | When |
| --- | --- |
| Two histories can't both be true | Same bank, the same days, balances (or money in) that are far apart. The money in is not counted. Never said for two different account numbers, or when the two share rows. It says "it may be two accounts", never "fake" |
| One pay, different amounts | The same employer and payday: another amount on the payslip, the transfer and the bank. Fees, the rate, gross instead of net, and pay in parts are fine |
| An AI stamp in the file | On every paper we save a copy of, also one our reader could not use. Messenger takes the stamp out of photos sent in the chat. Alone never a no: photo enhancers like Remini leave the same stamp. Google's own words ("Google Generative AI", "SynthID") count as this stamp |

- A page of a money history with the stamp that our reader could not use is shown, not held: the rest of that history still counts. It does stop the automatic yes for a repeat borrower.
- The saved copies of the last 90 days are held against each other: sign-up papers, money histories, proof links, Documents. Papers the team declined are left out.
- The papers could not be loaded = "not compared", and a person looks. Never "nothing found".
- What was found on one file also stands on that file when the team opens it: docs/FILE_CHECKS.md.
- Not seen yet by: the automatic yes for one income paper (`incomeDocs.ts`), which knows only that paper's own checks.

## A name, a date or an address that can't be real (George, 2026-12-29)

"It should be equipped in each check, for AI generated ones, and clearly fake dates, and fake addresses." One rule,
`paperFake.ts`, on every paper we read: sign-up, proof links, Documents, loan form, money histories, bills, papers sent in
the chat, and the ones Claude reads. The AI only copies what is printed. The code decides. Same end as above: **red, no
automatic yes, never an automatic no**, and the AI that writes questions to a borrower is not told. The question "whose name is on this paper?" is not sent for a test name: it would print the name back to them.

| Finding | When | Never |
| --- | --- | --- |
| Paid too early | PAID on a payslip or receipt, with a day more than one day after we got it. A payslip gets no green "the numbers add up" then | An early payslip without that word |
| A payment still to come | A row of a history dated more than 5 days after we got it (banks give weekend payments Monday's date). One day for receipts | "Scheduled", "pending", "should arrive by" |
| Made on a day still to come | The day the paper was printed or issued | Due dates, pay dates, the end of a period, a permit |
| A day that does not exist | "Feb 30, 2026" | Only numbers (02/30), it may be two columns |
| A test name | Every word of the name is a test word ("TESTING 3 SAMPLE 3"), or the employee number is ("TEST-03"). "Juan Dela Cruz" and "John Doe" only on a paper that must be their own, when the ID check has another name | "Joe Sample". A form's own label ("Employee Name"). A hidden name ("DEMO****"). A bill in the father's name. Anybody whose real name it is |
| An example address | "123 Main Street", "123 Business Avenue", "Anytown", "[Company Address]" | An address with a barangay, block or lot. A real street with a normal number |
| Nobody named | A payslip or invoice with no company name and only a general address | A small employer or a client abroad whose name is on it |

- A year or a swapped day and month our reader had to guess is never a finding.
- **The last days of December, one year too far** ("As of Dec 29, 2027" on December 29, 2026, seen in GCash on one iPhone; five Android phones that week print 2026) are left alone. Some apps print the year the week belongs to. This counts for every date here, also PAID.
- An example address or a test name on a photo is read a second time, and it only counts when that read sees it too (or fails). A proof link reads it once.
- An example address does not count for "sample paper" above: that rule turns people down by itself.
- A page of a money history is told, not held: the rest of that history still counts.
- PAID and the address are read while `sample_papers` is not `off`. The other dates, and the name our main reader gives, are checked always.

Code: `paperFake.ts` (names, dates and addresses), `paperClash.ts` (papers against each other), `paperFindings.ts` (all papers of
one person), `fileForensics.ts` (the stamp), `samplePaper.ts` (copies what is printed).
