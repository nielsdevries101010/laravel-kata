use laravel::model::model;
use laravel::time::Timestamp;

// Mirrors the existing `blogs` table by hand (database/schema/mysql-schema.sql); never migrated from here.
#[model]
pub struct Blog {
    pub id: u64,
    pub user_id: u64,
    pub title: String,
    pub description: String,
    pub created_at: Option<Timestamp>,
    pub updated_at: Option<Timestamp>,
}
