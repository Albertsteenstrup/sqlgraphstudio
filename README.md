# SQL Graph Studio

![SQL Graph Studio in use](docs/demo.gif)

See a PostgreSQL or SQLite database as a graph, and work with its rows as in a spreadsheet. It runs on your computer.

## Start

Give this to your coding agent, or run it yourself. It needs [Node 26](https://nodejs.org).

```bash
git clone https://github.com/Albertsteenstrup/sqlgraphstudio.git && cd sqlgraphstudio && npm ci && npm start
```

Open http://localhost:4173. A sample database is ready to try.

## Use

1. **Connect.** Click the database name. Paste a PostgreSQL connection string from Supabase, Neon or any other host, or choose a SQLite file.
2. **Explore.** Click a group, then a table. Hover a PK or FK to see the linked tables.
3. **Go deeper.** Use Find path to join two tables, Rows to work with data and SQL to run a query.

## Rows

| To | Do this |
|---|---|
| Select | Click a cell, a row number or a column name. Hold ⇧ for a range and ⌘ to add more. |
| Sort and filter | Hover a column name and click the arrow, or press ⌥↓. |
| Copy, cut and paste | ⌘C, ⌘X and ⌘V, also to and from Excel and Google Sheets |
| Edit | Type, double-click or press ↵. ⌥↵ adds a line and Esc cancels. |
| Clear, fill down, undo, redo | ⌫, ⌘D, ⌘Z, ⇧⌘Z |
| Move | Arrows, ⇥ and ↵. ⌘ and an arrow go to the edge. |
| Open linked rows | Click the arrow in the cell, or press ⌥↵. |

On Windows and Linux, use Ctrl for ⌘ and Alt for ⌥.

An edit is saved to the database at once. You can edit a PostgreSQL table that has a primary key when your database user may update it. A SQLite file opens as a copy, so it is read-only. SQL queries are always read-only.

## Save databases

Save one database for each application, department or environment that you want to switch between. Ask your coding agent to connect them by name. It uses the Supabase or Neon CLI, or an export from Lovable, and the [connect-database](Skills/connect-database/SKILL.md) skill. It saves to `.env`, or to another place that you name.

Or write them in `.env` yourself:

```bash
DATABASE_URL_Webshop=postgresql://…
DATABASE_URL_HR=postgresql://…
```

The part after `DATABASE_URL_` is the name in the app, and `_` shows as a space. Restart the app, then click the database name to switch.

The agent also groups the tables by topic with the [graph-clusters](Skills/graph-clusters/SKILL.md) skill. Ask it again after the tables change, and it updates the groups.

[MIT license](LICENSE)
