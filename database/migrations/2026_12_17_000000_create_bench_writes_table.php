<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Scratch table for the write challenges. A run writes rows under a `run` id of its own,
 * reads its result back and deletes them, so concurrent runs never see each other's rows.
 *
 * The rows are clustered by (run, position), not by id, so that concurrent runs do not
 * deadlock: with id as the primary key, a per-run update or delete can fall back to a full
 * scan that locks every run's rows, and concurrent upserts deadlock on the end of the id
 * index. The schema builder cannot declare an auto-increment column that is not the
 * primary key, hence the statement.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement(<<<'SQL'
        CREATE TABLE bench_writes (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            run CHAR(36) NOT NULL,
            position INT NOT NULL,
            value VARCHAR(255) NOT NULL,
            PRIMARY KEY (run, position),
            UNIQUE KEY bench_writes_id_unique (id)
        ) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        SQL);
    }

    public function down(): void
    {
        Schema::dropIfExists('bench_writes');
    }
};
