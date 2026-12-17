use laravel::model::model;
use laravel::time::Timestamp;

// Mirrors the existing `countries` table by hand (database/schema/mysql-schema.sql); never migrated from here.
#[model]
pub struct Country {
    pub id: u64,
    pub currency_id: u64,
    pub code: String,
    pub name: String,
    pub created_at: Option<Timestamp>,
    pub updated_at: Option<Timestamp>,
}
