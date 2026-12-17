-- Applied by bench/seed.sh on top of the kata's migrations.

-- The kata's schema has no index on this foreign key, so every per-user query scanned the whole table.
ALTER TABLE blogs ADD INDEX blogs_user_id_index (user_id);

-- The scratch table for write workloads, bench_writes, is a kata migration
-- (database/migrations/2026_12_17_000000_create_bench_writes_table.php), so the kata's tests have it too.
