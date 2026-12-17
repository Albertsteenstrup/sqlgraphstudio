# SQL Graph Studio

![SQL Graph Studio in use](docs/demo.gif)

See a PostgreSQL or SQLite database as a graph. It runs on your computer and only reads.

## Start

Give this to your coding agent, or run it yourself. It needs [Node 26](https://nodejs.org).

```bash
git clone https://github.com/Albertsteenstrup/sqlgraphstudio.git && cd sqlgraphstudio && npm ci && npm start
```

Open http://localhost:4173. A sample database is ready to try.

## Use

1. **Connect.** Click the database name. Paste a PostgreSQL connection string from Supabase, Neon or any other host, or choose a SQLite file.
2. **Explore.** Click a group, then a table. Hover a PK or FK to see the linked tables.
3. **Go deeper.** Use Find path to join two tables, Rows to read data and SQL to run a query.

To connect at start, put `DATABASE_URL=postgresql://…` in a file named `.env`.

An agent can group your tables with the [graph-clusters](Skills/graph-clusters/SKILL.md) skill.

[MIT license](LICENSE)
