# Uploading a server function

One way for everyone, people and chats: `scripts/upload-function.sh`.

## Why

Several chats change the same functions on the same evening. If a chat uploads a copy that is older than
what is live, the other chat's work is gone and nobody gets an error. That is **overwriting**.

The script **builds on top** instead: it takes what is live now and adds only your change.

## How to use it

Your change must be merged first. Take the merge commit from staging.

```bash
git fetch origin staging
scripts/upload-function.sh --change <merge commit> --which
```

That lists the functions that run a file of your change. Decide which of them your change matters for, then:

```bash
scripts/upload-function.sh --change <merge commit> --dry-run <function> <function>
scripts/upload-function.sh --change <merge commit> <function> <function>
```

On an old branch that does not have the script yet:

```bash
git show origin/staging:scripts/upload-function.sh | bash -s -- --change <merge commit> <function>
```

It always runs the newest version of the tool from staging.

## What it does, for each function

1. Downloads what is live **now**. Never an old copy, never your branch.
2. Puts **only your change** on top, file by file:
   - live has your version already: nothing to do;
   - live has the version your change was made on: your version goes in;
   - live has another version: only your lines are merged in, the rest of the file stays as it is live.
3. Adds files your change newly imports. A file taken whole from staging is marked `>`: look at it, it carries
   another chat's merged work into this function.
4. Checks types. Errors that live already has do not count; a new one stops the upload.
5. Looks again whether live moved while it worked. If it did, it starts again from the new live.
6. Uploads, downloads again, and compares every file with what it built.

It also keeps one upload at a time (a lock), stops if the login check (`verify_jwt`) would flip, keeps the copy
of live from before, and writes one line per upload to `~/.claude/moodeng-uploads/journal.tsv`.

## When it stops

**"My change does not fit on what is live"** (exit 4). Live and you changed the same lines. The script says where
live's version comes from:

- *"staging's version from before #2907, #2892"*: those merges are not live in this function, and your change
  was written on top of them. Either fix the file by hand, or, if they should go live here too, run again with
  `--with-earlier _shared/<file>`. Look at what those merges do first, and at their chats.
- *"on no staging commit (put there by hand)"*: somebody patched live by hand. `--with-earlier` is refused here,
  because staging's version would wipe the patch. Open the file in the build folder, look for `<<<<<<<`, keep
  **both** sides, then `scripts/upload-function.sh --resume <folder>`. If live already has your change in other
  words, keep the live side: the script then says there is nothing to upload.

**"live moved"** (exit 3) after `--resume`: another upload came in while you fixed the file. Run from the start.

**"LIVE IS NOT WHAT WAS BUILT"** (exit 5): two uploads at the same moment. Do not upload again by hand. Run the
script again; it starts from what is live now.

**New type errors** (exit 6): most often your change uses something from a merge that is not live in this function.

**"TOO BIG"** (exit 7). Supabase answered `413 ... exceeds the maximum deployment size (5 MB)`. The script uploads
with `--use-api`, which bundles on Supabase's server, and that way has a 5 MB limit. How Supabase counts is not
written down. On 2026-12-30 `kyc-cross-check` went through with 4,602,886 bytes of source (the files the function
runs) and was refused with 4,619,214. Nothing went live. Trying again does not help, and every later change that
adds to that function is refused too. The script prints the size before each upload, also in a dry run, and says
`LOOK` when it is over the largest size seen to pass. Do not upload another way on your own: making the function
smaller, or bundling on this computer with Docker (limit 20 MB), is George's choice.

## What it never does

- Upload code that is not on staging (`--unmerged-ok` exists for an emergency George asked for).
- Take your whole branch or the whole of staging. Other chats' merged work goes live only when their chat
  uploads it, or when you ask for one file with `--with-earlier`.

Tests: `src/test/uploadFunction.test.ts` runs the real script against a stand-in for Supabase
(`scripts/upload-function/fake-supabase.ts`), including "another chat uploads in the middle".
