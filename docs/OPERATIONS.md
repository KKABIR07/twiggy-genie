# Operations

Everything runs in Docker Compose on one server, in the project `twiggy-genie`. The server also runs other things, so never use commands that act on all of Docker, such as `docker system prune`.

The app folder on the server holds:

- `.env`: the secrets. Deploys never change an existing one.
- `releases/<commit>`: the uploaded code. Images carry the same commit as their tag.
- `release` and `release.previous`: links to the running release and the one before it.

## Deploy

```sh
DEPLOY_KEY=<ssh key> ./scripts/deploy.sh
```

It refuses to run with uncommitted changes, or if `HEAD` is not `origin/main`. `DEPLOY_ANYWAY=1` overrides this. It then deploys the commit at `HEAD`; uncommitted changes are never sent.

The server builds the images, backs up the database, starts the new release and waits for all parts to answer. If they do not, it starts the earlier release again and the command fails. A failed build changes nothing.

The first deploy with this script turns the running version into a release called `legacy`, so there is a way back from that one too.

## Roll back

```sh
DEPLOY_KEY=<ssh key> ./scripts/deploy.sh rollback
```

This starts the previous release from its saved images. Running it again returns to the newer one.

**Rolling back does not undo database migrations.** They run when the backend starts, and they are only ever added. An older backend starts on a newer database and ignores migrations it does not know, so a migration must never remove or rename something the release before it still uses.

The one exception is the release called `legacy`, made before 2026-12-23. It refuses to start on a database with a newer migration. There is none yet.

## Back up

A timer saves the database every night at 21:30 UTC to `~/backups/twiggy-genie`. Deploys and rollbacks also save one first. Files are kept for 14 days, on the same server as the database, so copy one elsewhere now and then.

On the server:

```sh
systemctl --user list-timers twiggy-backup.timer     # when it runs next
journalctl --user -u twiggy-backup.service -n 20     # how the last one went
bash <app folder>/release/deploy/backup.sh           # save one now
```

The timer runs only while the user is logged in, unless lingering is on. A deploy turns it on, or prints a warning with the command to run.

## Restore

On the server:

```sh
bash <app folder>/release/deploy/restore.sh ~/backups/twiggy-genie/<file>.sql.gz
```

It checks the file, asks you to type `restore`, stops the api, saves the current data as `...-before-restore.sql.gz`, and replaces the database in one transaction. If anything fails, nothing changes. The api starts again either way. To undo a restore, restore that saved file.

## First-time server setup

1. Install Docker with Compose, `curl`, `openssl` and Caddy. Point the domain at the server.
2. Deploy once. This creates `.env` with a random database password. Keep that password: the database volume was created with it.
3. Add the Anthropic key to `.env` on the server, as a line `ANTHROPIC_API_KEY=...`. Then run `./scripts/deploy.sh restart`, which is needed after any change to `.env`. Without the key the site works but the chat does not.
4. Install the Caddy site (below).
5. If the deploy warned about lingering, run the command it printed.

## Order emails

They are off until these lines are in `.env` on the server. Then run `./scripts/deploy.sh restart`.

```sh
SMTP_HOST=...        # STARTTLS, port 587 unless SMTP_PORT says otherwise
SMTP_USER=...
SMTP_PASS='...'      # in single quotes, so that a $ is kept
MAIL_FROM='Twiggy Genie <orders@...>'
SMTP_TLS_NAME=...    # only if SMTP_HOST is an IP address: the name in its certificate
SMTP_CA_CERT=...     # only if the certificate is self-signed: its PEM text on one line, without the BEGIN and END lines
```

`docker logs twiggy-genie-api-1` says `order emails are on` when the login worked. Later lines name the order and never the address. What is waiting or failed:

```sh
docker exec twiggy-genie-db-1 psql -U twiggy -c "SELECT kind, attempts, due_at, sent_at, failed_at FROM order_mail ORDER BY due_at DESC LIMIT 20"
```

## Caddy site

Deploys do not touch Caddy. Install `deploy/twiggy.caddy` by hand, and again whenever it changes:

1. Keep a copy of the current site file.
2. Copy `deploy/twiggy.caddy` over it, in the folder that the main Caddyfile imports.
3. `sudo caddy validate --config /etc/caddy/Caddyfile`
4. Only if that passes: `sudo systemctl reload caddy`. Reload, not restart, because other sites use the same Caddy.
5. `curl -sI https://<domain>/` should show `strict-transport-security`.

## Look around

```sh
docker ps --filter label=com.docker.compose.project=twiggy-genie
docker logs --tail 100 twiggy-genie-api-1            # also web, voice, speech, db
```

If a speech recogniser dies, the voice container exits and Docker restarts it. While voice or speech is down or busy, people can still type, and replies use the browser's own voice.
