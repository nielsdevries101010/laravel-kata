#!/usr/bin/env bash
# Create and seed the pinned `bench` database that every benchmark target reads.
# Seeded in the testing environment so exchange rates come from the fixed 2024-01-31 snapshot.
set -euo pipefail
cd "$(dirname "$0")/.."
source .env

docker exec kata-mysql mysql -uroot -p"$DB_ROOT_PASSWORD" -e \
    "DROP DATABASE IF EXISTS bench; CREATE DATABASE bench; GRANT ALL PRIVILEGES ON bench.* TO '$DB_USERNAME'@'%';"
docker exec -u sail -e DB_DATABASE=bench kata-laravel \
    php artisan migrate:fresh --env=testing --database=mysql --seed --force --no-interaction
docker exec kata-mysql mysql -uroot -p"$DB_ROOT_PASSWORD" -N -e \
    "SELECT 'users', COUNT(*) FROM bench.users UNION SELECT 'blogs', COUNT(*) FROM bench.blogs UNION SELECT 'exchange_rates', COUNT(*) FROM bench.exchange_rates;"
