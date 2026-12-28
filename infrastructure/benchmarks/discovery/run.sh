#!/usr/bin/env bash
# Runs the discovery query under load in a disposable container. Takes about a minute.
set -euo pipefail
cd "$(dirname "$0")"
NAME=nearby-bench-$$
trap 'docker rm -f "$NAME" >/dev/null' EXIT
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=throwaway postgis/postgis:18-3.6 >/dev/null
until docker exec "$NAME" pg_isready -h 127.0.0.1 -q; do sleep 1; done
sql() { docker exec -i "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -qAt "$@"; }

sql -c 'CREATE ROLE nearby_app'
sql < ../../../apps/api/migrations/0000_init.sql
sql < seed.sql > /dev/null
sql -c 'VACUUM ANALYZE'
sql -F ' ' -c "SELECT 'rows', relname, n_live_tup FROM pg_stat_user_tables WHERE n_live_tup > 0 ORDER BY 2"
sql -F ' ' -c "SELECT 'setting', name, current_setting(name) FROM pg_settings WHERE name IN ('shared_buffers','work_mem','effective_cache_size','random_page_cost')"

{
  echo '\set n random(1,10000)'
  echo 'SELECT user_id AS uid FROM bench_ids WHERE n = :n \gset'
  sed "s/\$1/':uid'::uuid/; s/\$2::uuid\[\]/'{}'::uuid[]/; s/\$3/42/" query.sql
  echo ';'
} | docker exec -i "$NAME" sh -c 'cat > /tmp/load.sql'

for clients in 1 8 32; do
  docker exec -e PGOPTIONS='-c jit=off' "$NAME" sh -c "
    cd /tmp && rm -f log.* && pgbench -n -U postgres -c $clients -j 4 -T 10 -l --log-prefix=log -f load.sql postgres 2>&1 |
      awk '/^tps/ {printf \"clients=$clients tps=%d \", \$3}'
    cat log.* | awk '{print \$3/1000}' | sort -n |
      awk '{a[NR]=\$1} END {printf \"p50=%.1f p95=%.1f p99=%.1f ms n=%d\n\", a[int(NR*.5)], a[int(NR*.95)], a[int(NR*.99)], NR}'"
done
