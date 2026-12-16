//! Cross-runtime benchmark contract, see bench/workloads.json and app/Http/Controllers/BenchController.php
//!
//! GET /api/bench/{workload}/{variant}?n={1..1000} -> {"output": ...}

use laravel::db;
use laravel::numeric::Decimal;
use laravel::prelude::*;
use laravel::validation::invalid;
use serde::{Deserialize, Serialize};

use crate::models::User;

// An unknown workload or variant fails to parse, which the framework answers with a 404.
#[derive(Deserialize)]
pub enum Workload {
    #[serde(rename = "Bench.ping")]
    Ping,
    #[serde(rename = "MySql.orVersusIn")]
    OrVersusIn,
    #[serde(rename = "Eloquent.eagerLoading")]
    EagerLoading,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Variant {
    A,
    B,
}

// A required `Query` field answers 400 when missing or invalid, and the contract wants 422.
// So the field is optional (missing, non-integer and out-of-range all become `None`) and the
// handler raises the framework's own 422 validation error.
#[laravel::query]
pub struct Input {
    #[validate(min_value(1), max_value(1000))]
    n: Option<u32>,
}

#[derive(db::FromRow, Serialize)]
pub struct Rate {
    code: String,
    rate: Decimal,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum Output {
    Ping(&'static str),
    Rates(Vec<Rate>),
    Total(u64),
}

#[derive(Serialize)]
pub struct Body {
    output: Output,
}

pub async fn show(
    Params((workload, variant)): Params<(Workload, Variant)>,
    Query(input): Query<Input>,
) -> laravel::Result<Json<Body>> {
    let Some(n) = input.n else {
        invalid!(n => "The n field must be an integer between 1 and 1000.");
    };

    let output = match (workload, variant) {
        (Workload::Ping, _) => Output::Ping("pong"),
        (Workload::OrVersusIn, Variant::A) => Output::Rates(normalise(or_chain(n).await?)),
        (Workload::OrVersusIn, Variant::B) => Output::Rates(normalise(in_list(n).await?)),
        (Workload::EagerLoading, Variant::A) => Output::Total(n_plus_one(n).await?),
        (Workload::EagerLoading, Variant::B) => Output::Total(eager(n).await?),
    };

    Ok(Json(Body { output }))
}

// The SQL is what App\Challenges\A\MySql::orVersusIn sends, SQL_NO_CACHE included.
async fn or_chain(n: u32) -> laravel::Result<Vec<Rate>> {
    db::query!(
        "SELECT SQL_NO_CACHE
        E.target_currency_code AS `code`,
        AVG(E.rate) AS `rate`
        FROM exchange_rates E
        WHERE
        E.id <= {n} AND
        (
            E.target_currency_code = 'AED' OR
            E.target_currency_code = 'EUR' OR
            E.target_currency_code = 'GBP' OR
            E.target_currency_code = 'USD' OR
            E.target_currency_code = 'ZAR'
        )
        GROUP BY E.target_currency_code"
    )
    .select_as::<Rate>()
    .await
}

// App\Challenges\B\MySql::orVersusIn
async fn in_list(n: u32) -> laravel::Result<Vec<Rate>> {
    db::query!(
        "SELECT SQL_NO_CACHE
        E.target_currency_code AS `code`,
        AVG(E.rate) AS `rate`
        FROM exchange_rates E
        WHERE
        E.id <= {n} AND
        E.target_currency_code IN ('AED', 'EUR', 'GBP', 'USD', 'ZAR')
        GROUP BY E.target_currency_code"
    )
    .select_as::<Rate>()
    .await
}

/// Sorted by code, rate fixed to 6 decimal places.
fn normalise(mut rates: Vec<Rate>) -> Vec<Rate> {
    for rate in &mut rates {
        rate.rate = round_half_up(&rate.rate, 6);
    }
    rates.sort_by(|a, b| a.code.cmp(&b.code));
    rates
}

/// `Decimal::round` is half-even, and PHP's `number_format` rounds half away from zero. So add
/// half a unit of the last place towards the value's sign and truncate, all in exact decimals.
fn round_half_up(value: &Decimal, places: u32) -> Decimal {
    let half: Decimal = format!("0.{}5", "0".repeat(places as usize)).parse().expect("a valid decimal");
    let half = if *value < Decimal::default() { -half } else { half };

    (value + &half).with_scale(i64::from(places))
}

// App\Challenges\A\Eloquent::eagerLoading. Laravel Rust has no lazy loading, so the N+1 is
// explicit: one COUNT(*) per user through the relationship's query builder.
async fn n_plus_one(n: u32) -> laravel::Result<u64> {
    let mut total = 0;

    for user in User::query().filter(User::id.le(u64::from(n))).get().await? {
        total += user.blogs().count().await?;
    }

    Ok(total)
}

// App\Challenges\B\Eloquent::eagerLoading
async fn eager(n: u32) -> laravel::Result<u64> {
    let users = User::query().filter(User::id.le(u64::from(n))).with(User::blogs).get().await?;

    Ok(users.iter().map(|user| user.blogs.len() as u64).sum())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_half_away_from_zero_to_fixed_places() {
        for (input, expected) in [
            ("0.27936000000000", "0.279360"),
            ("0.2791865", "0.279187"), // tie: half-even would give 0.279186
            ("0.2791875", "0.279188"),
            ("0.27918649999999", "0.279186"),
            ("-0.2791865", "-0.279187"),
            ("1", "1.000000"),
            ("0", "0.000000"),
            ("0.9999995", "1.000000"),
        ] {
            let value: Decimal = input.parse().unwrap();
            assert_eq!(round_half_up(&value, 6).to_string(), expected, "{input}");
        }
    }
}
