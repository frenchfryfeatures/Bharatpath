#!/usr/bin/env bash
# Ship this working tree to the host, build the image there, restart the stack.
#
#   bash deploy/ship.sh HOST            # e.g. bharatpath-api.duckdns.org
#   BP_SSH_KEY=~/.ssh/bharatpath_ed25519 bash deploy/ship.sh HOST
#
# Sends only what the image and the stack need -- `backend/.env` and the rest
# of the working directory never leave this machine. **It ships the working
# tree, uncommitted changes included**; REVISION on the host records the
# commit and whether the tree was dirty.
#
# Migrations run on every `up` (the `migrate` service), before the API starts.
# Expect a few seconds of 502 while the API restarts.
set -euo pipefail

HOST=${1:?usage: deploy/ship.sh HOST}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SSH=(ssh -o StrictHostKeyChecking=accept-new ${BP_SSH_KEY:+-i "$BP_SSH_KEY"} "ec2-user@$HOST")

cd "$ROOT"
REVISION="$(git rev-parse --short HEAD)$(git diff --quiet HEAD -- backend deploy resume-renderer || echo '-dirty')"
echo "shipping $REVISION to $HOST"

# One tarball, laid out the way the host expects it:
#   /opt/bharatpath/{docker-compose.prod.yml,Caddyfile,init_rds.sh,init/,backend/,resume-renderer/}
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/init" "$STAGE/backend"
cp deploy/docker-compose.prod.yml deploy/Caddyfile deploy/init_rds.sh "$STAGE/"
cp backend/scripts/init_db_roles.sql backend/scripts/init_db_extensions.sql "$STAGE/init/"
cp -r backend/Dockerfile backend/pyproject.toml backend/alembic.ini \
      backend/app backend/alembic backend/scripts backend/data "$STAGE/backend/"
# The renderer's source, vendored packages and fonts; never node_modules or a
# local build, which the image makes for itself on Linux.
mkdir -p "$STAGE/resume-renderer"
cp -r resume-renderer/Dockerfile resume-renderer/package.json resume-renderer/package-lock.json       resume-renderer/tsconfig.json resume-renderer/catalogue.json resume-renderer/src       resume-renderer/scripts resume-renderer/vendor resume-renderer/fonts "$STAGE/resume-renderer/"
find "$STAGE" -name __pycache__ -type d -prune -exec rm -rf {} +
echo "$REVISION" > "$STAGE/REVISION"

# The remote half, as one command string: the tarball arrives on its stdin.
# CRLF is stripped from shell and SQL files because core.autocrlf=true on a
# Windows checkout writes them that way, and bash on the host reads a trailing CR as
# part of the last word on each line.
REMOTE='set -euo pipefail
cd /opt/bharatpath
rm -rf .incoming && mkdir .incoming && tar -xzf - -C .incoming
find .incoming -type f \( -name "*.sh" -o -name "*.sql" -o -name Caddyfile -o -name "*.yml" \) -exec sed -i "s/\r\$//" {} +
# A mistake in the Caddyfile would take the site down, so it is read first.
docker run --rm -e API_DOMAIN=localhost -v "$PWD/.incoming/Caddyfile:/etc/caddy/Caddyfile:ro" \
  caddy:2 caddy validate --config /etc/caddy/Caddyfile
rm -rf backend.previous resume-renderer.previous
[ -d backend ] && mv backend backend.previous
[ -d resume-renderer ] && mv resume-renderer resume-renderer.previous
mv .incoming/backend backend
mv .incoming/resume-renderer resume-renderer
mkdir -p init
mv -f .incoming/init/* init/
mv -f .incoming/docker-compose.prod.yml .incoming/Caddyfile .incoming/init_rds.sh .incoming/REVISION .
rm -rf .incoming
docker build -q -t bharatpath-backend:latest backend
docker build -q -t bharatpath-resume-renderer:latest resume-renderer
if [ ! -f .env ]; then echo "image built; no .env yet, so the stack was not started"; exit 0; fi
if grep -q "<SET_BY_INIT_RDS>" .env; then echo "image built; run init_rds.sh before starting the stack"; exit 0; fi
# So would a setting the new code refuses: the old stack stops first and the new
# one never starts. Correct .env and ship again; until then nothing has changed.
docker compose -f docker-compose.prod.yml run --rm --no-deps -T api \
  python scripts/check_settings.py < /dev/null
docker compose -f docker-compose.prod.yml up -d --remove-orphans
# Caddy goes on with the file it started with: `up` does not see a new one.
if ! docker compose -f docker-compose.prod.yml exec -T caddy cat /etc/caddy/Caddyfile \
  < /dev/null | cmp -s - Caddyfile; then
  docker compose -f docker-compose.prod.yml up -d --no-deps --force-recreate caddy
fi
docker compose -f docker-compose.prod.yml ps'

tar -C "$STAGE" -czf - . | "${SSH[@]}" "$REMOTE"
echo "shipped $REVISION"
