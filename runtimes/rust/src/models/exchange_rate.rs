use laravel::model::{BelongsTo, model};
use laravel::numeric::Decimal;
use laravel::time::Timestamp;
use laravel::time::civil::Date;

use super::Currency;

// Mirrors the existing `exchange_rates` table by hand (database/schema/mysql-schema.sql); never migrated from here.
#[model]
pub struct ExchangeRate {
    pub id: u64,
    pub base_currency_id: u64,
    pub target_currency_id: u64,
    pub target_currency_code: String,
    pub date: Date,
    pub rate: Decimal,
    pub created_at: Option<Timestamp>,
    pub updated_at: Option<Timestamp>,

    #[belongs_to]
    pub target_currency: BelongsTo<Currency>,
}
