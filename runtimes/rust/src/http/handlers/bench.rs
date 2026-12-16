//! Cross-runtime benchmark contract, see bench/workloads.json and app/Http/Controllers/BenchController.php
//!
//! GET /api/bench/{workload}/{variant}?n={1..1000} -> {"output": ...}

use std::collections::HashSet;
use std::hint::black_box;

use laravel::numeric::Decimal;
use laravel::prelude::*;
use laravel::validation::invalid;
use laravel::{db, task};
use md5::{Digest, Md5};
use serde::{Deserialize, Serialize};

use crate::models::{ExchangeRate, User};

// An unknown workload or variant fails to parse, which the framework answers with a 404.
#[derive(Deserialize)]
pub enum Workload {
    #[serde(rename = "Bench.ping")]
    Ping,
    #[serde(rename = "MySql.orVersusIn")]
    OrVersusIn,
    #[serde(rename = "MySql.orVersusInAggregate")]
    OrVersusInAggregate,
    #[serde(rename = "Eloquent.eagerLoading")]
    EagerLoading,
    #[serde(rename = "Eloquent.getCollectionAverage")]
    CollectionAverage,
    #[serde(rename = "Eloquent.getCollectionCount")]
    CollectionCount,
    #[serde(rename = "Eloquent.getCollectionUnique")]
    CollectionUnique,
    #[serde(rename = "Eloquent.getMaxVersusOrder")]
    MaxVersusOrder,
    #[serde(rename = "Php.nativeSum")]
    NativeSum,
    #[serde(rename = "Sample.calculatePi")]
    CalculatePi,
    #[serde(rename = "Sample.memoryAllocation")]
    MemoryAllocation,
    #[serde(rename = "Concurrent.sequentialVsProcess")]
    SequentialVsProcess,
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
    Decimal(Decimal),
    Text(String),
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
        (Workload::OrVersusInAggregate, Variant::A) => six(or_chain_aggregate(n).await?),
        (Workload::OrVersusInAggregate, Variant::B) => six(in_list_aggregate(n).await?),
        (Workload::CollectionAverage, Variant::A) => six(average_in_memory(n).await?),
        (Workload::CollectionAverage, Variant::B) => six(average_in_sql(n).await?),
        (Workload::CollectionCount, Variant::A) => Output::Total(rates(n).get().await?.len() as u64),
        (Workload::CollectionCount, Variant::B) => Output::Total(rates(n).count().await?),
        (Workload::CollectionUnique, Variant::A) => Output::Text(unique_in_memory(n).await?),
        (Workload::CollectionUnique, Variant::B) => Output::Text(unique_in_sql(n).await?),
        (Workload::MaxVersusOrder, Variant::A) => six(max_by_order(n).await?),
        (Workload::MaxVersusOrder, Variant::B) => six(max_in_sql(n).await?),
        (Workload::NativeSum, Variant::A) => Output::Total(sum_with_loop(n)),
        (Workload::NativeSum, Variant::B) => Output::Total(sum_with_iterator(n)),
        (Workload::CalculatePi, Variant::A) => six(from_float(leibniz_pi())),
        (Workload::CalculatePi, Variant::B) => six(from_float(round2(std::f64::consts::PI))),
        (Workload::MemoryAllocation, Variant::A) => Output::Text(allocate_in_three_passes(n)),
        (Workload::MemoryAllocation, Variant::B) => Output::Text(allocate_in_one_pass(n)),
        (Workload::SequentialVsProcess, Variant::A) => Output::Total(sleep_sequentially(n).await),
        (Workload::SequentialVsProcess, Variant::B) => Output::Total(sleep_concurrently(n).await?),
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

/// A decimal output: a string with exactly six decimals.
fn six(value: Decimal) -> Output {
    Output::Decimal(round_half_up(&value, 6))
}

/// The exact decimal value of a float, as PHP's `number_format((float) $value, 6)` sees it.
fn from_float(value: f64) -> Decimal {
    Decimal::try_from(value).expect("a finite number")
}

// App\Challenges\A\MySql::orVersusInAggregate, SQL_NO_CACHE included. No matching row gives NULL, which PHP casts to 0.
async fn or_chain_aggregate(n: u32) -> laravel::Result<Decimal> {
    let rate = db::query!(
        "SELECT SQL_NO_CACHE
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
        )"
    )
    .scalar::<Option<Decimal>>()
    .await?;

    Ok(rate.flatten().unwrap_or_default())
}

// App\Challenges\B\MySql::orVersusInAggregate
async fn in_list_aggregate(n: u32) -> laravel::Result<Decimal> {
    let rate = db::query!(
        "SELECT SQL_NO_CACHE
        AVG(E.rate) AS `rate`
        FROM exchange_rates E
        WHERE
        E.id <= {n} AND
        E.target_currency_code IN ('AED', 'EUR', 'GBP', 'USD', 'ZAR')"
    )
    .scalar::<Option<Decimal>>()
    .await?;

    Ok(rate.flatten().unwrap_or_default())
}

/// `ExchangeRate::where('id', '<=', $iteration)`
fn rates(n: u32) -> db::Builder<ExchangeRate> {
    ExchangeRate::query().filter(ExchangeRate::id.le(u64::from(n)))
}

// App\Challenges\A\Eloquent::getCollectionAverage: hydrate every model, average `id` in memory.
async fn average_in_memory(n: u32) -> laravel::Result<Decimal> {
    let rates = rates(n).get().await?;
    if rates.is_empty() {
        return Ok(Decimal::default());
    }
    let sum: u64 = rates.iter().map(|rate| rate.id).sum();

    Ok(Decimal::from(sum) / Decimal::from(rates.len()))
}

// App\Challenges\B\Eloquent::getCollectionAverage. The ORM's `avg` only returns a float.
async fn average_in_sql(n: u32) -> laravel::Result<Decimal> {
    Ok(from_float(rates(n).avg(ExchangeRate::id).await?.unwrap_or_default()))
}

// App\Challenges\A\Eloquent::getCollectionUnique: hydrate, pluck the ids, de-duplicate in memory.
async fn unique_in_memory(n: u32) -> laravel::Result<String> {
    let mut ids: Vec<u64> = rates(n).get().await?.iter().map(|rate| rate.id).collect();
    let mut seen = HashSet::new();
    ids.retain(|id| seen.insert(*id));

    Ok(join(&ids))
}

// App\Challenges\B\Eloquent::getCollectionUnique: `select distinct id`, no models.
async fn unique_in_sql(n: u32) -> laravel::Result<String> {
    Ok(join(&rates(n).distinct().pluck(ExchangeRate::id).await?))
}

fn join(ids: &[u64]) -> String {
    ids.iter().map(u64::to_string).collect::<Vec<_>>().join("|")
}

// App\Challenges\A\Eloquent::getMaxVersusOrder: order by rate descending, hydrate the first model.
async fn max_by_order(n: u32) -> laravel::Result<Decimal> {
    let first = rates(n).order_by(ExchangeRate::rate.desc()).first().await?;

    Ok(first.map(|rate| rate.rate).unwrap_or_default())
}

// App\Challenges\B\Eloquent::getMaxVersusOrder
async fn max_in_sql(n: u32) -> laravel::Result<Decimal> {
    Ok(rates(n).max::<Decimal>(ExchangeRate::rate).await?.unwrap_or_default())
}

/// `range(0, min($iteration, 1000))`. `black_box` keeps the list a real allocation: without it
/// the optimiser is free to fold the range and the sum into a constant-time formula.
fn numbers(n: u32) -> Vec<u64> {
    black_box((0..=u64::from(n.min(1000))).collect())
}

// App\Challenges\A\Php::nativeSum
fn sum_with_loop(n: u32) -> u64 {
    let mut total = 0;
    for number in numbers(n) {
        total += number;
    }
    total
}

// App\Challenges\B\Php::nativeSum
fn sum_with_iterator(n: u32) -> u64 {
    numbers(n).iter().sum()
}

// App\Challenges\A\Sample::calculatePi
fn leibniz_pi() -> f64 {
    let mut denominator = 1.0;
    let mut sum = 0.0;
    for i in 0..100_000 {
        sum = if i % 2 == 0 { sum + 4.0 / denominator } else { sum - 4.0 / denominator };
        denominator += 2.0;
    }

    round2(sum)
}

/// PHP's `round($value, 2)`.
fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

// App\Challenges\A\Sample::memoryAllocation: three collections, each grown in its own pass.
fn allocate_in_three_passes(n: u32) -> String {
    let times = (n / 10 + 1) as usize;
    let large: Vec<u32> = (1..=n).collect();

    let mut temp = Vec::new();
    for item in &large {
        temp.push(item.to_string().repeat(times));
    }

    let mut result = Vec::new();
    for item in &temp {
        result.push(item.chars().rev().collect::<String>());
    }

    md5_hex(&result.join("|"))
}

// App\Challenges\B\Sample::memoryAllocation: one pass, one collection.
fn allocate_in_one_pass(n: u32) -> String {
    let times = (n / 10 + 1) as usize;
    let result: Vec<String> = (1..=n).map(|item| item.to_string().repeat(times).chars().rev().collect()).collect();

    md5_hex(&result.join("|"))
}

fn md5_hex(text: &str) -> String {
    Md5::digest(text).iter().map(|byte| format!("{byte:02x}")).collect()
}

// App\Challenges\A\Concurrent::sequentialVsProcess: n one-millisecond waits, one after another.
async fn sleep_sequentially(n: u32) -> u64 {
    let n = u64::from(n);
    let mut sum = 0;
    for i in 0..n {
        task::sleep(1.milliseconds()).await;
        sum += n * i;
    }
    sum
}

// App\Challenges\B\Concurrent::sequentialVsProcess. PHP starts n processes; here the framework's
// `task::map` runs all n waits at once on the request's own task.
async fn sleep_concurrently(n: u32) -> laravel::Result<u64> {
    let n = u64::from(n);
    // Not `async move |i|` as in the docs: an async closure that captures `n` isn't `FnMut`.
    let results = task::map(0..n, n as usize, move |i| async move {
        task::sleep(1.milliseconds()).await;
        Ok::<_, laravel::Error>(n * i)
    })
    .await?;

    Ok(results.into_iter().sum())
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

    // Expected values are the PHP reference outputs in bench/workloads.json.
    #[test]
    fn pure_workloads_match_the_php_reference() {
        assert_eq!(sum_with_loop(100), 5050);
        assert_eq!(sum_with_iterator(1000), 500_500);
        for pi in [leibniz_pi(), round2(std::f64::consts::PI)] {
            assert_eq!(round_half_up(&from_float(pi), 6).to_string(), "3.140000");
        }
        for allocate in [allocate_in_three_passes, allocate_in_one_pass] {
            assert_eq!(allocate(1), "c4ca4238a0b923820dcc509a6f75849b");
            assert_eq!(allocate(100), "7760a8b6bed279d02d565c5aaa70893b");
        }
    }
}
