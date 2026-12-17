use laravel::model::{HasMany, model};
use laravel::time::Timestamp;

use super::Country;

// Mirrors the existing `currencies` table by hand (database/schema/mysql-schema.sql); never migrated from here.
#[model]
pub struct Currency {
    pub id: u64,
    pub code: String,
    pub name: String,
    pub created_at: Option<Timestamp>,
    pub updated_at: Option<Timestamp>,

    #[has_many]
    pub countries: HasMany<Country>,
}
