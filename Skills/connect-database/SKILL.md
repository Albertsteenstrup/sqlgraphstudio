---
name: connect-database
description: Connect one or more Supabase, Neon or other PostgreSQL databases to SQL Graph Studio through the provider's CLI. Use when asked to connect, add, save or switch databases, for example one for each application, department or environment.
---

# Connect a database

SQL Graph Studio reads each environment variable named `DATABASE_URL_<NAME>` when it starts. The app shows `<NAME>` as written, with a space for each `_`: `DATABASE_URL_Webshop_EU` shows as Webshop EU. `DATABASE_URL` alone shows as Default and opens first. After that the order is alphabetical. The person switches with the database name at the top of the sidebar.

## Agree first

Ask these things in one message, and skip what the person already said:

- Which databases, and the name of each. Use the words of the person. If they give none, propose the name of the project or branch.
- Where to save the connection. The default is `.env` in this repository, which Git ignores. If the person names another place, or says that they do not want `.env`, never write a connection to `.env`, not even for a short time.
- For Supabase: may you add a user `graph_studio` that can only read? This changes the database, so wait for a clear yes for each project.

Never print, log or commit a password or a connection string. Never ask for a password in the chat. Run commands from the root of this repository.

## Supabase

The CLI cannot read the password of an existing project. Give the app its own user that only reads instead. Never reset the password of the project.

1. If `supabase projects list` fails, ask the person to run `supabase login`. Use `supabase projects list` and `supabase branches list --remote=<ref>` to find the ref of each project or branch.
2. Set `REF`, `NAME` and `SCHEMAS`, then run this in one shell:

```bash
REF=<ref> NAME=<name> SCHEMAS=public
set -eu; umask 077; WORK=$(mktemp -d); mkdir -p .local
curl -fsSo .local/supabase.crt https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt
supabase link "$REF" --workdir "$WORK" >/dev/null
HOST=$(sed -E 's/.*@([^:/]+).*/\1/' "$WORK/supabase/.temp/pooler-url")
PASSWORD=$(openssl rand -hex 24)
cat > "$WORK/user.sql" <<SQL
create role graph_studio login bypassrls password '$PASSWORD';
alter role graph_studio set default_transaction_read_only = on;
grant usage on schema $SCHEMAS to graph_studio;
grant select on all tables in schema $SCHEMAS to graph_studio;
alter default privileges in schema $SCHEMAS grant select on tables to graph_studio;
SQL
supabase db query --remote="$REF" --file "$WORK/user.sql" --yes >/dev/null
URI="postgresql://graph_studio.$REF:$PASSWORD@$HOST:5432/postgres?sslrootcert=.local/supabase.crt"
```

3. Save `URI` in the same shell, as described below. Then run `rm -rf "$WORK"`.

If the user already exists, use `alter role graph_studio password '$PASSWORD';` as the first line. `bypassrls` lets it read rows behind row level security. Leave it out if the person wants those rows hidden.

## Neon

1. If `npx neonctl projects list` fails, ask the person to run `npx neonctl auth`.
2. Use `npx neonctl branches list --project-id <id>` to find the branch, then run this in one shell:

```bash
NAME=<name>
URI=$(npx neonctl connection-string <branch> --project-id <id>)
```

## Another host

Use the CLI of that host if it can print the connection string, and put it in `URI` without showing it. If it cannot, ask the person to write the line themselves.

## Save

In `.env`, in the same shell:

```bash
umask 077; { grep -sv "^DATABASE_URL_$NAME=" .env || true; echo "DATABASE_URL_$NAME='$URI'"; } > .env.new && mv .env.new .env
```

In another place, such as a keychain or a password manager, use the tool of that place and start the app with the value:

```bash
DATABASE_URL_<name>="$(<command that prints the URI>)" npm start
```

If the person prefers to do it by hand, they can write the line themselves, or paste the URI in the app under the database name. A pasted URI is never saved.

## Check

Start the app again with `npm start`, because it reads the variables only at the start. Then open each database by its name:

```bash
curl -s localhost:4173/api/open -H 'Origin: http://localhost:4173' -H 'X-Studio;' -d '"<name in the app>"' | head -c 200
```

The answer starts with a key and the name, or with an error that says what to fix. Report the names that work, where you saved them and which users you added.
