use laravel::model::model;

// The scratch table the write workloads use (database/migrations/2026_12_17_000000_create_bench_writes_table.php).
// It has no timestamp columns.
#[model]
pub struct BenchWrite {
    pub id: u64,
    pub run: String,
    pub position: i32,
    pub value: String,
}
