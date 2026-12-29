# AI Agent Instructions

These instructions apply to the entire repository. Agents should also refer to:
- [docs/CODING_STANDARDS.md](docs/CODING_STANDARDS.md) for detailed coding rules.
- [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md) for architecture overview.

## Working Agreements
- Preferred IDE: **VSCode**.
- Coding agents in use: **OpenAI Codex** (web/CLI/Linear) and **GitHub Copilot** (VSCode + Coding Agent).
- Use **TypeScript** and React best practices for any new code.
- Do not introduce `try/catch` blocks around imports.
- Prefer **absolute imports** via `@/` instead of relative paths for files in `src/`.
- Keep changes focused and avoid unrelated refactors.

## Project Commands (use pnpm)
- Install: `pnpm install`
- Dev (staging env): `pnpm run dev`
- Dev (local env): `pnpm run dev:local`
- Build: `pnpm run build`
- Lint: `pnpm run lint`
- Type check: `pnpm run type-check`
- Format: `pnpm run format`
- Tests: `pnpm test` | `pnpm test:e2e`
- Upload a server function: `scripts/upload-function.sh --change <merge commit> <function>` (live copy + only your change; see [docs/UPLOAD_FUNCTIONS.md](docs/UPLOAD_FUNCTIONS.md)). Never `supabase functions deploy` by hand.

## AI: use Gemini
George's rule (2026-12-22): **Gemini does every AI job in the product** (papers, photos, videos, sound, chat, search). DeepSeek misread too much. Do not suggest going back to it, or to another cheaper reader, to save money.
- Text and papers: `chatFetch` in `supabase/functions/_shared/mainAi.ts`. Clips, photos and sound: `geminiFetch` in `supabase/functions/_shared/geminiModel.ts`. Never call an AI company's address directly.
- The model is `GEMINI_MODEL`. Do not write a model name anywhere else.
- Gemini down = papers and sign-ups wait and are read later. Never fall back to DeepSeek.
- The old DeepSeek code and the extra checks by other AIs stay in the repo, switched off (`telegram_bot_settings`: `main_ai`, `second_listener`, `messenger_second_look`, `gambling_backup_reader`). Only George turns them on.
- Claude is still the backup for proof links only.
- The daily Claude batch (George, 2026-12-27) is not product code: it runs on his own computer, next to Gemini, three times a day as a scheduled task of the Claude desktop app, or when he types `/claude-batch`. It only saves suggestions in `claude_reads` for a person to mark (Admin → All tools → Claude's answers). Never start it from a server, a script or a function. A new rule about papers or betting also goes in its rules file on his computer: `.claude/skills/claude-batch/RULES.md`.
- `src/test/geminiOnly.test.ts` fails when new code calls another AI company.

## Environment
- Environment files are managed via **dotenvx**. Obtain `.env.keys` from the team to decrypt secrets.
- Default dev server runs on **http://localhost:3000**.

## Where to Look
- UI and routes: `src/app/`
- Reusable UI: `src/components/`
- State management: `src/store/`
- API and services: `src/lib/`
- Supabase edge functions/migrations: `supabase/`
