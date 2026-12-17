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

## Save databases

Save one database for each application, department or environment that you want to switch between. Ask your coding agent to connect them by name. It uses the Supabase or Neon CLI and the [connect-database](Skills/connect-database/SKILL.md) skill. It saves to `.env`, or to another place that you name.

Or write them in `.env` yourself:

```bash
DATABASE_URL_Webshop=postgresql://…
DATABASE_URL_HR=postgresql://…
```

The part after `DATABASE_URL_` is the name in the app, and `_` shows as a space. Restart the app, then click the database name to switch.

An agent can also group your tables with the [graph-clusters](Skills/graph-clusters/SKILL.md) skill.

[MIT license](LICENSE)
