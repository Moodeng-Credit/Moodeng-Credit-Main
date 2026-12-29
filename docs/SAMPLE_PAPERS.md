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
| Paid on a day still to come | A payslip that says PAID, with a pay date more than one day after we got it. Without that word it is a normal early payslip. Such a payslip gets no green "the numbers add up" |
| One pay, different amounts | The same employer and payday: another amount on the payslip, the transfer and the bank. Fees, the rate, gross instead of net, and pay in parts are fine |
| An AI stamp in the file | On every paper we save a copy of, also one our reader could not use. A photo sent only in Messenger is not looked at yet. Alone never a no: photo enhancers like Remini leave the same stamp. Google's own words ("Google Generative AI", "SynthID") count as this stamp |

- A page of a money history with the stamp that our reader could not use is shown, not held: the rest of that history still counts. It does stop the automatic yes for a repeat borrower.
- The saved copies of the last 90 days are held against each other: sign-up papers, money histories, proof links, Documents. Papers the team declined are left out.
- The papers could not be loaded = "not compared", and a person looks. Never "nothing found".
- Not seen yet by: the automatic yes for one income paper (`incomeDocs.ts`), which knows only that paper's own checks.

Code: `paperClash.ts` (the rules), `paperFindings.ts` (all papers of one person), `fileForensics.ts` (the stamp).
