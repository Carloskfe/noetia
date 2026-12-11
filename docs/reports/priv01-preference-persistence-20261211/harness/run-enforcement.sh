#!/usr/bin/env bash
# An empty PostgreSQL in memory, on this computer only, removed at the end. No other database is touched.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"; N=priv01-throwaway; trap 'docker rm -f $N >/dev/null 2>&1 || true' EXIT
docker run -d --rm --name $N --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD=throwaway -e POSTGRES_USER=t -e POSTGRES_DB=t -p 127.0.0.1:55432:5432 postgres:16-alpine >/dev/null
for _ in $(seq 40); do docker exec $N pg_isready -q -U t -h 127.0.0.1 && break; sleep 0.5; done
cd "$ROOT/services/api"
env -i PATH="$PATH" HOME="$HOME" DB_HOST=127.0.0.1 DB_PORT=55432 DB_NAME=t DB_USER=t DB_PASS=throwaway TS_NODE_TRANSPILE_ONLY=1 TS_NODE_PROJECT=tsconfig.json NODE_PATH="$ROOT/services/api/node_modules" \
  node -r ts-node/register "$ROOT/docs/reports/priv01-preference-persistence-20261211/harness/enforcement.ts"
