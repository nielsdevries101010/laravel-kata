-- Applied by bench/seed.sh on top of the kata's migrations.

-- The kata's schema has no index on this foreign key, so every per-user query scanned the whole table.
ALTER TABLE blogs ADD INDEX blogs_user_id_index (user_id);

-- Scratch table for write workloads. A request writes rows under a `run` id of its own, reads its
-- result back and deletes them, so concurrent requests never see each other's rows.
CREATE TABLE bench_writes (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    run CHAR(36) NOT NULL,
    position INT NOT NULL,
    value VARCHAR(255) NOT NULL,
    UNIQUE KEY bench_writes_run_position_unique (run, position)
);
