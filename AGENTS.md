# Agent rules

SQL Graph Studio is a local web app. A person connects a PostgreSQL or SQLite database and explores its schema as a graph and its rows as a spreadsheet.

| Folder | Holds | May import |
|---|---|---|
| `web/` | The page: React, TypeScript and plain CSS | `shared/` |
| `server/` | The HTTP server, the database readers and the sample | `shared/` |
| `shared/` | Zod schemas and types that both sides use | nothing |
| `Skills/` | The skills `connect-database` and `graph-clusters`, linked from `.claude/` and `.agents/` | nothing |
| `.local/` | Working files. Git ignores this folder. | nothing |

## Product

- Change a connected database in one place only: `edit` in `server/postgres.ts`, with the cells that the person edits. It takes names and values, never SQL. An agent never calls it on its own.
- Run every other query read-only, and keep each guard that makes it so.
- The app never stores or logs a connection string or a password. They stay in memory. Show them only in the field where the person types them.
- An agent groups the tables with `graph-clusters` after it connects a database, and again when tables were added or removed. It does not wait to be asked.
- An agent saves a connection only where the person wants it: `.env` by default, and never `.env` when they choose another place.
- Put no name, rule or special case of one database in the code. The sample is data.
- Keep one way to do each action. Leave out text that repeats a title, a label or a count.
- Keep the table, the group, the path and the row filter in the address, so that Back and reload work.
- Make each action work with the keyboard and at 390 pixels wide.

## Code

Write the smallest code that does the job. Stop at the first step that works: leave it out, reuse code of the repo, use the platform, use a dependency of the repo, write it once.

- Make a wrong state impossible with a union or a branded type.
- Check data where it enters, with a schema in `shared/`. Trust typed data after that.
- Extract a function at the second use. Add no option, flag, wrapper or fallback without a caller.
- Replace the old way and delete it in the same change.
- Write no comment. Track no Markdown file except this one, `README.md`, `CLAUDE.md` and skills.
- Use the tokens and the parts in `web/base.css` and `web/ui.tsx`. Put a style in the cascade layer that owns it.

## Checks

1. Run `npm run check` before a commit: types, format, lint, unused code and tests.
2. Open the page and try the change when `web/` changed.
3. Report what passes and what you did not run.

Write a test for a rule, a parser or a fault that came back. Put it beside its code as `<name>.test.ts`. Mock nothing and test no layout. Never change a test to make the check pass.

## Git

Commit, push or deploy only when the owner asks. Never force a push and never skip a hook.

Write short, plain sentences in text that a person reads. State the result first.
