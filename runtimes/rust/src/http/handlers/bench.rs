//! Cross-runtime benchmark contract, see bench/workloads.json and app/Http/Controllers/BenchController.php
//!
//! GET /api/bench/{workload}/{variant}?n={1..1000} -> {"output": ...}

use std::collections::HashSet;
use std::hint::black_box;

use laravel::db::col;
use laravel::model::{create, row, update};
use laravel::numeric::Decimal;
use laravel::prelude::*;
use laravel::stream::TryStreamExt;
use laravel::time::civil::Date;
use laravel::validation::{Validate, ValidationError, invalid};
use laravel::{cache, db, task};
use md5::{Digest, Md5};
use serde::{Deserialize, Serialize};

use crate::models::{BenchWrite, Blog, Currency, ExchangeRate, User};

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
    #[serde(rename = "Eloquent.selectColumns")]
    SelectColumns,
    #[serde(rename = "Eloquent.chunkVersusChunkById")]
    ChunkVersusChunkById,
    #[serde(rename = "Eloquent.findVersusFindMany")]
    FindVersusFindMany,
    #[serde(rename = "Eloquent.groupByVersusLoop")]
    GroupByVersusLoop,
    #[serde(rename = "Eloquent.modelsVersusToBase")]
    ModelsVersusToBase,
    #[serde(rename = "Eloquent.withCount")]
    WithCount,
    #[serde(rename = "Eloquent.nestedEagerLoading")]
    NestedEagerLoading,
    #[serde(rename = "Eloquent.getCollectionRelatedCount")]
    CollectionRelatedCount,
    #[serde(rename = "Laravel.validation")]
    Validation,
    #[serde(rename = "Write.insertRowsVersusBulk")]
    InsertRowsVersusBulk,
    #[serde(rename = "Write.upsert")]
    Upsert,
    #[serde(rename = "Write.updateRowsVersusMass")]
    UpdateRowsVersusMass,
    #[serde(rename = "Write.transactionAroundLoop")]
    TransactionAroundLoop,
    #[serde(rename = "Cache.remember")]
    Remember,
    #[serde(rename = "Php.nativeSum")]
    NativeSum,
    #[serde(rename = "Php.inArrayVersusIsset")]
    InArrayVersusIsset,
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

#[derive(db::FromRow, Serialize)]
pub struct RateSummary {
    code: String,
    count: i64,
    min: Decimal,
    max: Decimal,
}

#[derive(db::FromRow, Serialize)]
pub struct RateRow {
    id: u64,
    code: String,
    date: Date,
    rate: Decimal,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum Output {
    Ping(&'static str),
    Rates(Vec<Rate>),
    Summaries(Vec<RateSummary>),
    Rows(Vec<RateRow>),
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
        (Workload::SelectColumns, Variant::A) => Output::Total(authors_from_models(n).await?),
        (Workload::SelectColumns, Variant::B) => Output::Total(authors_from_two_columns(n).await?),
        (Workload::ChunkVersusChunkById, Variant::A) => Output::Total(walk_by_offset(n).await?),
        (Workload::ChunkVersusChunkById, Variant::B) => Output::Total(walk_by_id(n).await?),
        (Workload::FindVersusFindMany, Variant::A) => Output::Total(find_one_by_one(n).await?),
        (Workload::FindVersusFindMany, Variant::B) => Output::Total(find_many(n).await?),
        (Workload::GroupByVersusLoop, Variant::A) => Output::Summaries(summaries_by_loop(n).await?),
        (Workload::GroupByVersusLoop, Variant::B) => Output::Summaries(summaries_by_group(n).await?),
        (Workload::ModelsVersusToBase, Variant::A) => Output::Rows(rows_from_models(n).await?),
        (Workload::ModelsVersusToBase, Variant::B) => Output::Rows(rows_from_table(n).await?),
        // Variant a is the eager load of Eloquent.eagerLoading: every blog is hydrated to be counted.
        (Workload::WithCount, Variant::A) => Output::Total(eager(n).await?),
        (Workload::WithCount, Variant::B) => Output::Total(blog_counts(n).await?),
        (Workload::NestedEagerLoading, Variant::A) => Output::Total(countries_per_rate(n).await?),
        (Workload::NestedEagerLoading, Variant::B) => Output::Total(countries_eager(n).await?),
        (Workload::CollectionRelatedCount, Variant::A) => Output::Total(related_count_in_memory(n).await?),
        (Workload::CollectionRelatedCount, Variant::B) => Output::Total(related_count_in_sql(n).await?),
        (Workload::Validation, Variant::A) => Output::Total(invalid_one_by_one(n).await?),
        (Workload::Validation, Variant::B) => Output::Total(invalid_in_one_pass(n).await?),
        (Workload::InsertRowsVersusBulk, Variant::A) => {
            with_run(move |run| async move { create_rows(&run, bench_rows(n, "row")).await }).await?
        }
        (Workload::InsertRowsVersusBulk, Variant::B) => {
            with_run(move |run| async move { insert_rows(&run, bench_rows(n, "row")).await }).await?
        }
        (Workload::Upsert, Variant::A) => with_run(move |run| async move { upsert_one_by_one(&run, n).await }).await?,
        (Workload::Upsert, Variant::B) => with_run(move |run| async move { upsert_at_once(&run, n).await }).await?,
        (Workload::UpdateRowsVersusMass, Variant::A) => {
            with_run(move |run| async move { update_one_by_one(&run, n).await }).await?
        }
        (Workload::UpdateRowsVersusMass, Variant::B) => {
            with_run(move |run| async move { update_at_once(&run, n).await }).await?
        }
        // Variant a commits every insert on its own; variant b runs the same loop in one transaction.
        (Workload::TransactionAroundLoop, Variant::A) => {
            with_run(move |run| async move { create_rows(&run, bench_rows(n, "txn")).await }).await?
        }
        (Workload::TransactionAroundLoop, Variant::B) => {
            with_run(move |run| async move {
                db::transaction(async |_| create_rows(&run, bench_rows(n, "txn")).await).await
            })
            .await?
        }
        (Workload::Remember, Variant::A) => Output::Total(lookup_every_time(n).await?),
        (Workload::Remember, Variant::B) => Output::Total(lookup_through_cache(n).await?),
        (Workload::NativeSum, Variant::A) => Output::Total(sum_with_loop(n)),
        (Workload::InArrayVersusIsset, Variant::A) => Output::Total(count_with_scan(n)),
        (Workload::InArrayVersusIsset, Variant::B) => Output::Total(count_with_set(n)),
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

// App\Challenges\A\Eloquent::selectColumns: hydrate whole models, description included, to sum one column.
async fn authors_from_models(n: u32) -> laravel::Result<u64> {
    let blogs = Blog::query().filter(Blog::id.le(u64::from(n) * 10)).get().await?;

    Ok(blogs.iter().map(|blog| blog.user_id).sum())
}

// App\Challenges\B\Eloquent::selectColumns. Model queries always select every column, so the
// two columns are read with `db::table` into a tuple.
async fn authors_from_two_columns(n: u32) -> laravel::Result<u64> {
    let blogs = db::table("blogs")
        .select(["id", "user_id"])
        .filter(col("id").le(u64::from(n) * 10))
        .get::<(u64, u64)>()
        .await?;

    Ok(blogs.iter().map(|(_, user_id)| user_id).sum())
}

// App\Challenges\A\Eloquent::chunkVersusChunkById: pages of 100 by limit and offset.
async fn walk_by_offset(n: u32) -> laravel::Result<u64> {
    let mut pages = Blog::query().filter(Blog::id.le(u64::from(n) * 10)).order_by(Blog::id).chunk(100);

    let mut total = 0;
    while let Some(blogs) = pages.try_next().await? {
        total += blogs.iter().map(|blog| blog.id).sum::<u64>();
    }

    Ok(total)
}

// App\Challenges\B\Eloquent::chunkVersusChunkById: each page starts after the last id of the one before.
async fn walk_by_id(n: u32) -> laravel::Result<u64> {
    let mut pages = Blog::query().filter(Blog::id.le(u64::from(n) * 10)).chunk_by_id(100);

    let mut total = 0;
    while let Some(blogs) = pages.try_next().await? {
        total += blogs.iter().map(|blog| blog.id).sum::<u64>();
    }

    Ok(total)
}

/// `getSpreadIds`: n distinct ids between 1 and 1000, out of order.
fn spread_ids(n: u32) -> Vec<u64> {
    (0..u64::from(n)).map(|i| i * 37 % 1000 + 1).collect()
}

// App\Challenges\A\Eloquent::findVersusFindMany: one query per id.
async fn find_one_by_one(n: u32) -> laravel::Result<u64> {
    let mut total = 0;
    for id in spread_ids(n) {
        total += ExchangeRate::find_or_fail(id).await?.target_currency_id;
    }

    Ok(total)
}

// App\Challenges\B\Eloquent::findVersusFindMany: one query for all of them.
async fn find_many(n: u32) -> laravel::Result<u64> {
    let found = ExchangeRate::find_many(spread_ids(n)).await?;

    Ok(found.iter().map(|rate| rate.target_currency_id).sum())
}

// App\Challenges\A\Eloquent::groupByVersusLoop: the currencies, then a query per figure per currency.
async fn summaries_by_loop(n: u32) -> laravel::Result<Vec<RateSummary>> {
    let codes = rates(n)
        .distinct()
        .order_by(ExchangeRate::target_currency_code)
        .pluck(ExchangeRate::target_currency_code)
        .await?;

    let mut summaries = Vec::with_capacity(codes.len());
    for code in codes {
        let per_code = rates(n).filter(ExchangeRate::target_currency_code.eq(code.as_str()));

        summaries.push(RateSummary {
            count: per_code.count().await? as i64,
            min: round_half_up(&per_code.min::<Decimal>(ExchangeRate::rate).await?.unwrap_or_default(), 6),
            max: round_half_up(&per_code.max::<Decimal>(ExchangeRate::rate).await?.unwrap_or_default(), 6),
            code,
        });
    }

    Ok(summaries)
}

// App\Challenges\B\Eloquent::groupByVersusLoop: one grouped query.
async fn summaries_by_group(n: u32) -> laravel::Result<Vec<RateSummary>> {
    let mut summaries = db::table("exchange_rates")
        .select((
            "target_currency_code as code",
            col("*").count().alias("count"),
            col("rate").min().alias("min"),
            col("rate").max().alias("max"),
        ))
        .filter(col("id").le(n))
        .group_by(["target_currency_code"])
        .order_by("target_currency_code")
        .get::<RateSummary>()
        .await?;

    for summary in &mut summaries {
        summary.min = round_half_up(&summary.min, 6);
        summary.max = round_half_up(&summary.max, 6);
    }

    Ok(summaries)
}

// App\Challenges\A\Eloquent::modelsVersusToBase: hydrate models, then pick four fields from each.
async fn rows_from_models(n: u32) -> laravel::Result<Vec<RateRow>> {
    let found = rates(n).order_by(ExchangeRate::id).get().await?;

    Ok(found
        .into_iter()
        .map(|rate| RateRow {
            id: rate.id,
            code: rate.target_currency_code,
            date: rate.date,
            rate: round_half_up(&rate.rate, 6),
        })
        .collect())
}

// App\Challenges\B\Eloquent::modelsVersusToBase: the four columns, read straight into the response rows.
async fn rows_from_table(n: u32) -> laravel::Result<Vec<RateRow>> {
    let mut rows = db::table("exchange_rates")
        .select(["id", "target_currency_code as code", "date", "rate"])
        .filter(col("id").le(n))
        .order_by("id")
        .get::<RateRow>()
        .await?;

    for row in &mut rows {
        row.rate = round_half_up(&row.rate, 6);
    }

    Ok(rows)
}

// App\Challenges\B\Eloquent::withCount: the database counts each user's blogs.
async fn blog_counts(n: u32) -> laravel::Result<u64> {
    let users = User::query().filter(User::id.le(u64::from(n))).with_count(User::blogs).get().await?;

    Ok(users.iter().map(|user| user.blogs.count() as u64).sum())
}

// App\Challenges\A\Eloquent::nestedEagerLoading. Laravel Rust has no lazy loading, so each rate's
// currency and that currency's countries are read with a query apiece, as Eloquent's lazy loads do.
async fn countries_per_rate(n: u32) -> laravel::Result<u64> {
    let mut total = 0;
    for rate in rates(n).get().await? {
        let currency = Currency::find_or_fail(rate.target_currency_id).await?;
        total += currency.countries().get().await?.iter().map(|country| country.id).sum::<u64>();
    }

    Ok(total)
}

// App\Challenges\B\Eloquent::nestedEagerLoading: both levels loaded with one extra query each.
async fn countries_eager(n: u32) -> laravel::Result<u64> {
    let found = rates(n).with(ExchangeRate::target_currency.with(Currency::countries)).get().await?;

    Ok(found.iter().flat_map(|rate| rate.target_currency.countries.iter()).map(|country| country.id).sum())
}

// App\Challenges\A\Eloquent::getCollectionRelatedCount: load every user, filter in memory, then load
// the last one's blogs to count them.
async fn related_count_in_memory(n: u32) -> laravel::Result<u64> {
    let users = User::all().await?;
    let Some(user) = users.iter().filter(|user| user.id <= u64::from(n)).last() else {
        return Ok(0);
    };

    Ok(user.blogs().get().await?.len() as u64)
}

// App\Challenges\B\Eloquent::getCollectionRelatedCount: the database finds the user and counts.
async fn related_count_in_sql(n: u32) -> laravel::Result<u64> {
    let user = User::query().filter(User::id.le(u64::from(n))).order_by(User::id.desc()).first().await?;

    match user {
        Some(user) => user.blogs().count().await,
        None => Ok(0),
    }
}

// App\Challenges\A\Laravel::ITEM_RULES. `Deserialize` because a `Validate` struct that nests this one
// (`Order`) requires it of its field types.
#[derive(Deserialize, Validate)]
struct Item {
    #[validate(required, email)]
    email: String,
    #[validate(required, max_length(50))]
    name: String,
    #[validate(required, min_value(1), max_value(5))]
    quantity: u32,
}

#[derive(Validate)]
struct Order {
    #[validate(required)]
    items: Vec<Item>,
}

/// `getItems`: every fifth email, every third name and two quantities in seven are invalid.
fn items(n: u32) -> Vec<Item> {
    (1..=n)
        .map(|i| Item {
            email: if i % 5 == 0 { format!("user-{i}") } else { format!("user-{i}@example.com") },
            name: if i % 3 == 0 { String::new() } else { format!("Item {i}") },
            quantity: i % 7,
        })
        .collect()
}

// App\Challenges\A\Laravel::validation: validate each item on its own.
async fn invalid_one_by_one(n: u32) -> laravel::Result<u64> {
    let mut invalid = 0;
    for item in items(n) {
        match item.validate().await {
            Ok(()) => {}
            Err(ValidationError::Invalid(_)) => invalid += 1,
            Err(ValidationError::Failed(error)) => return Err(error),
        }
    }

    Ok(invalid)
}

// App\Challenges\B\Laravel::validation: validate the list in one pass. Errors are keyed
// items.{index}.{field}, so count the distinct indexes.
async fn invalid_in_one_pass(n: u32) -> laravel::Result<u64> {
    match (Order { items: items(n) }).validate().await {
        Ok(()) => Ok(0),
        Err(ValidationError::Invalid(errors)) => {
            let indexes: HashSet<String> = errors
                .errors()
                .into_iter()
                .filter_map(|(field, _)| field.split('.').nth(1).map(str::to_string))
                .collect();

            Ok(indexes.len() as u64)
        }
        Err(ValidationError::Failed(error)) => Err(error),
    }
}

/// App\Challenges\A\Write::withRun: write under a run id of our own in the shared scratch table,
/// read the values back in position order and delete the rows again.
///
/// The work runs as a spawned task. A handler is dropped where it stands when its client hangs up,
/// which would skip the delete; a spawned task runs to its end whether or not anyone is waiting.
async fn with_run<F>(write: impl FnOnce(String) -> F + Send + 'static) -> laravel::Result<Output>
where
    F: Future<Output = laravel::Result<()>> + Send + 'static,
{
    task::spawn(async move {
        let run = laravel::str::uuid().to_string();
        let mine = BenchWrite::query().filter(BenchWrite::run.eq(run.as_str()));

        let values = match write(run.clone()).await {
            Ok(()) => mine.clone().order_by(BenchWrite::position).pluck(BenchWrite::value).await,
            Err(error) => Err(error),
        };
        mine.delete().await?;

        Ok(Output::Text(md5_hex(&values?.join("|"))))
    })
    .await?
}

/// `getRows`: positions 1 to count with the values {prefix}-1, {prefix}-2, ...
fn bench_rows(count: u32, prefix: &str) -> Vec<(i32, String)> {
    (1..=count as i32).map(|position| (position, format!("{prefix}-{position}"))).collect()
}

/// One insert per row.
async fn create_rows(run: &str, rows: Vec<(i32, String)>) -> laravel::Result<()> {
    for (position, value) in rows {
        create!(BenchWrite { run, position, value }).await?;
    }

    Ok(())
}

/// One insert for all rows.
async fn insert_rows(run: &str, rows: Vec<(i32, String)>) -> laravel::Result<()> {
    BenchWrite::insert(rows.into_iter().map(|(position, value)| row!(BenchWrite { run, position, value }))).await?;

    Ok(())
}

// App\Challenges\A\Write::upsert: half the rows exist; look each one up, then insert or update it.
async fn upsert_one_by_one(run: &str, n: u32) -> laravel::Result<()> {
    insert_rows(run, bench_rows(n.div_ceil(2), "old")).await?;

    for (position, value) in bench_rows(n, "new") {
        BenchWrite::update_or_create(
            BenchWrite::run.eq(run) & BenchWrite::position.eq(position),
            create!(BenchWrite { value, .. }),
        )
        .await?;
    }

    Ok(())
}

// App\Challenges\B\Write::upsert: one statement for all rows.
async fn upsert_at_once(run: &str, n: u32) -> laravel::Result<()> {
    insert_rows(run, bench_rows(n.div_ceil(2), "old")).await?;

    let rows = bench_rows(n, "new").into_iter().map(|(position, value)| row!(BenchWrite { run, position, value }));
    BenchWrite::upsert(rows, (BenchWrite::run, BenchWrite::position), [BenchWrite::value]).await?;

    Ok(())
}

// App\Challenges\A\Write::updateRowsVersusMass: load the models and update each one.
async fn update_one_by_one(run: &str, n: u32) -> laravel::Result<()> {
    insert_rows(run, bench_rows(n, "old")).await?;

    for mut row in BenchWrite::query().filter(BenchWrite::run.eq(run)).get().await? {
        update!(row { value: "done" }).await?;
    }

    Ok(())
}

// App\Challenges\B\Write::updateRowsVersusMass: one update statement.
async fn update_at_once(run: &str, n: u32) -> laravel::Result<()> {
    insert_rows(run, bench_rows(n, "old")).await?;

    update!(BenchWrite::query().filter(BenchWrite::run.eq(run)) { value: "done" }).await?;

    Ok(())
}

/// What a lookup returns and what variant b of Cache.remember caches: plain values, not the model.
#[derive(Serialize, Deserialize)]
struct CachedRate {
    code: String,
    date: Date,
    currency: u64,
}

async fn lookup_rate(id: u64) -> laravel::Result<CachedRate> {
    let rate = ExchangeRate::find_or_fail(id).await?;

    Ok(CachedRate { code: rate.target_currency_code, date: rate.date, currency: rate.target_currency_id })
}

// App\Challenges\A\Cache::remember: a query every time.
async fn lookup_every_time(n: u32) -> laravel::Result<u64> {
    let mut total = 0;
    for id in spread_ids(n) {
        total += lookup_rate(id).await?.currency;
    }

    Ok(total)
}

// App\Challenges\B\Cache::remember: read through the cache store (Redis, see bench/compose.rust.yml).
async fn lookup_through_cache(n: u32) -> laravel::Result<u64> {
    let mut total = 0;
    for id in spread_ids(n) {
        total += cache::remember(&format!("rate:{id}"), 1.day(), async || lookup_rate(id).await).await?.currency;
    }

    Ok(total)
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

/// `getCodes`: sku-0, sku-{step}, sku-{2 * step}, ...
fn codes(n: u32, step: u32) -> Vec<String> {
    (0..n).map(|i| format!("sku-{}", i * step)).collect()
}

// App\Challenges\A\Php::inArrayVersusIsset: scan the allowed list for every code.
fn count_with_scan(n: u32) -> u64 {
    let allowed = codes(n, 3);

    codes(n, 2).iter().filter(|code| allowed.contains(code)).count() as u64
}

// App\Challenges\B\Php::inArrayVersusIsset: look each code up in a set.
fn count_with_set(n: u32) -> u64 {
    let allowed: HashSet<String> = codes(n, 3).into_iter().collect();

    codes(n, 2).iter().filter(|code| allowed.contains(*code)).count() as u64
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
        for count in [count_with_scan, count_with_set] {
            assert_eq!(count(1), 1);
            assert_eq!(count(10), 4);
        }
        for pi in [leibniz_pi(), round2(std::f64::consts::PI)] {
            assert_eq!(round_half_up(&from_float(pi), 6).to_string(), "3.140000");
        }
        for allocate in [allocate_in_three_passes, allocate_in_one_pass] {
            assert_eq!(allocate(1), "c4ca4238a0b923820dcc509a6f75849b");
            assert_eq!(allocate(100), "7760a8b6bed279d02d565c5aaa70893b");
        }
    }
}
