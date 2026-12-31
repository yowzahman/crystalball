# Project Rules

## Documentation
- Keep a concise `PROJECT.md` in the repo root covering the tech stack, a 1-line map of key files, and how to run/deploy.
- Read `PROJECT.md` before starting a new task.
- Update `PROJECT.md` in the same turn whenever you add, rename, delete, or significantly repurpose files.

## Workflow & Safety
- Run `npm test` and `npx tsc --noEmit` after edits.
- Never commit `ADMIN_PASSWORD` or `.dev.vars` to version control.
- Run `npm run types` after changing bindings in `wrangler.jsonc`.
