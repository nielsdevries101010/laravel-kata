#!/usr/bin/env bash
# Seed the `bench` database that every benchmark target reads, in the benchmark's own MySQL
# (bench/compose.db.yml). Seeded in the testing environment so exchange rates come from the
# fixed 2024-01-31 snapshot. Safe to rerun: it rebuilds the database from scratch.
set -euo pipefail
cd "$(dirname "$0")/.."

mysql() { docker exec -i kata-bench-mysql mysql -uroot -ppassword "$@" 2> /dev/null; }

mysql -e "DROP DATABASE IF EXISTS bench; CREATE DATABASE bench; GRANT ALL PRIVILEGES ON bench.* TO 'sail'@'%';"
docker exec -u sail -e DB_HOST=kata-bench-mysql -e DB_DATABASE=bench -e DB_USERNAME=sail -e DB_PASSWORD=password kata-laravel \
    php artisan migrate:fresh --env=testing --database=mysql --seed --force --no-interaction
mysql bench < bench/schema.sql
# Cached values belong to the data they were read from
docker exec kata-bench-redis redis-cli FLUSHALL > /dev/null
mysql -N -e "SELECT 'users', COUNT(*) FROM bench.users UNION SELECT 'blogs', COUNT(*) FROM bench.blogs UNION SELECT 'exchange_rates', COUNT(*) FROM bench.exchange_rates;"
