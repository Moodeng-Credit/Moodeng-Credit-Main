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
