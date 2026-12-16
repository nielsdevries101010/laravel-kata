# Laravel Kata as a PHP / Rust / Go benchmark

Draft plan, 2026-12-16. Status: decisions in section 10 taken, first slice being scaffolded.

## 1. Summary

Laravel shipped two new beta frameworks in December 2026: Laravel Rust (1 Dec) and Laravel Go (2 Dec). Several benchmarks already compare them with Laravel PHP, including Laravel's own. They all measure the same thing: one well-written read endpoint under load.

Laravel Kata already holds something none of them have: every task exists twice, as a naive solution (A) and an optimised one (B), with an output-equivalence check between them. Porting that pairing to Rust and Go lets us ask questions nobody has published answers to:

- How much does bad code cost in each runtime?
- Does optimised PHP beat naive Rust or Go on the same task?
- How do the two betas change from release to release?

The proposal is to keep the existing PHP kata runner as it is, add an HTTP workload contract that all three runtimes implement, and measure it with k6 from outside the process.

The MVP is phases 1 to 3 in section 7, cut down to three workloads first: `Bench.ping`, `MySql.orVersusIn` and `Eloquent.eagerLoading`. An MCP server (section 6) is deferred and not part of the MVP.

## 2. What the repo is today

### How it works

- Challenges are class pairs in `app/Challenges/A` and `app/Challenges/B` with identical method names. Each method takes an `$iteration` integer, which doubles as the input size.
- `App\KataRunner` runs every method in three modes: as many iterations as fit in N seconds, a fixed number of iterations, and one Xdebug trace for time and memory.
- The score is a weighted gain of B over A: iterations 20%, execution time 20%, profiled time 25%, profiled memory 25%, line count 5%, PHPMD violations 5%.
- Outputs of A and B must match or the run fails.
- Results are written as JSON to `storage/app/laravel-kata/<timestamp>/`.
- Entry points: `artisan kata:run` and `GET /api/kata/{challenge}/run`.
- Data: a seeded MySQL database with users, blogs, currencies, countries, exchange rates, days, products and a scratch table for write experiments.
- 11 challenge classes, about 30 methods.

### What carries over to a cross-runtime benchmark

| Asset | Why it matters |
| --- | --- |
| A/B pairs with an equivalence check | The differentiator. It becomes a cross-runtime equivalence check. |
| `$iteration` as input size | Every workload is already parameterised by one integer. |
| Seeded MySQL schema | Rust and Go can attach to it. Both support MySQL, and Laravel's own benchmark runs all three apps against one MySQL 8.4 database. |
| JSON result files | A result format to extend, not invent. |
| `bin/k6.js` | A k6 stub already exists. k6 is what Laravel's own benchmark uses. |

### What does not carry over

- **In-process timing.** `microtime` loops and Xdebug traces measure PHP from inside PHP. Rust and Go need measuring from outside, over HTTP.
- **Xdebug is always loaded.** The dev image sets `xdebug.mode=profile,trace`. Any PHP number taken from this image carries Xdebug overhead. Benchmark targets need their own production image.
- **`artisan serve`.** The dev stack serves from PHP's single-process built-in server. It is not a benchmark target.
- **Seed size depends on the date.** Outside the test environment the exchange-rate seeder syncs "five years up to yesterday", so row counts drift daily. A benchmark needs a pinned snapshot date, which the test environment already has (`2024-01-31`).
- **PHP-only metrics.** Line count, PHPMD violations and Xdebug memory have no fair equivalent across languages. They stay in the PHP kata runner.
- **PHP-idiom challenges.** `Laravel`, `CleanCode`, `CleanCodeDatabase` and `FxConversion` are about PHP and Eloquent style, not portable work.

## 3. What Laravel Rust and Laravel Go are

Facts as of 2026-12-16. Both are betas with breaking changes between minor versions. Versions and repositories were checked against crates.io, the Go module proxy, Packagist and GitHub. API details come from the published docs at `laravel.com/rust/docs` and `laravel.com/go/docs` and have not been compiled or run here.

| | Laravel Rust | Laravel Go |
| --- | --- | --- |
| Announced | 2026-12-01 | 2026-12-02 |
| Latest | `laravel-rust` 0.3.0 (2026-12-08) | `go.laravel.com` v0.3.0 (2026-12-08) |
| Built on | Axum and Tokio | `net/http` |
| Toolchain | Rust 1.99+ | Go 1.27+ |
| Source | [laravel/rust-framework](https://github.com/laravel/rust-framework), starter [laravel/rust](https://github.com/laravel/rust) | [laravel/go-framework](https://github.com/laravel/go-framework), starter [laravel/go](https://github.com/laravel/go) |
| Databases | PostgreSQL (default), MySQL, SQLite | PostgreSQL (default), MySQL, SQLite |
| MySQL driver | `mysql_async` (replaced `sqlx` in 0.3.0) | `database/sql` with `go-sql-driver/mysql` |
| Pool default | 10, `DB_MAX_CONNECTIONS` | 10, `DB_MAX_CONNECTIONS` |
| Create an app | `laravel new app --rust` | `laravel new app --go` |
| Production run | `cargo build --release`, binary serves on `SERVER_HOST:SERVER_PORT` | `go build -o app .`, same env vars |
| JSON handler | `async fn index() -> laravel::Result<Json<T>>` | `func Index(r *web.Request) *web.Response { return web.JSON(v) }` |
| Raw SQL | `db::query!("...").select_as::<T>()` | `db.Select[T](r, "...")` |
| Eager loading | `.with(Post::user)` | `.With("user")` |
| Lazy loading | None. Reading an unloaded relation panics. | None. Unloaded relation is nil or empty. |
| Bounded fan-out | `task::map(items, 5, ...)` | `task.Map(r, items, 5, ...)` |
| Custom CLI commands | `#[command("name")]` | `laravel make:command` |
| First-party MCP | None | None |
| Agent support | `AGENTS.md`, `CLAUDE.md`, `.agents/skills/`, version-matched docs bundled in the crate | Same, bundled in the module |

Three of these shape the design:

1. **No lazy loading in either framework.** The classic N+1 cannot happen by accident. The naive variant of `Eloquent::eagerLoading` has to be written as an explicit per-row query in Rust and Go. That is a finding in itself and belongs in the report.
2. **The Rust MySQL driver changed between 0.2 and 0.3.** Results are only comparable when the exact framework version is recorded with every run.
3. **Neither framework has an MCP package.** `laravel/mcp` is PHP only. The MCP server therefore lives in the PHP app and orchestrates the other two.

### Existing benchmarks and the gap

| Source | Setup | Headline |
| --- | --- | --- |
| [Laravel, official](https://laravel.com/blog/laravel-rust-benchmark) ([repo](https://github.com/laravel/laravel-framework-benchmarking-2026)) | Laravel Cloud, 1 vCPU, MySQL 8.4 with 200 rows, k6 ramp to 2,000 RPS, 80% list and 20% detail reads. PHP is Octane on FrankenPHP with 4 workers. | Peak failure-free RPS: Rust 1,774, Go 1,294, PHP 97 |
| [Fajar Hidayat](https://dev.to/fajarhide/laravel-php-vs-laravel-go-vs-laravel-rust-i-ran-laravels-own-benchmark-on-one-core-each-3mf) | Laravel's repo rerun, one core each | Rust 1,825, Go 1,500, PHP 86 |
| [Roberto Gallea](https://robertogallea.com/posts/development/laravel-for-rust-and-go-first-look) | oha, 1 CPU, home page | Rust 4,531, Go 3,048, Octane 128, FPM 108 |
| [Rapira](https://rapira.rs/blog/laravel-rust-benchmark/) | 1 vCPU, ramp to 2,000 RPS | Symfony on Swoole matches Laravel Rust. Concludes Eloquent hydration is the PHP bottleneck. |
| [yichokd](https://dev.to/yichokd/laravel-rust-vs-laravel-go-vs-laravel-php-8-real-world-benchmarks-100k-rows-j8) | 8 workloads, 100k rows, tracked 0.1.4 to 0.3.0 | Go beat Rust on heavy ORM in 0.1.4, reversed in 0.2.0 |

I have not rerun any of these. The numbers are as published.

What is missing from all of them:

- Naive versus optimised code on the same task.
- Writes and upserts.
- All PHP runtimes side by side on more than one endpoint.
- A way for an agent to run and extend the benchmark.

TechEmpower's Framework Benchmarks were archived on 2026-03-24 with no successor, so there is no neutral home for this kind of result either.

## 4. Benchmark design

### Principle: one contract, PHP as the reference

Every workload is an HTTP endpoint with the same shape in all runtimes:

```
GET /api/bench/{workload}/{variant}?n={int}
200 {"output": <any JSON value>}
```

- `workload` is the existing `Challenge.method` name, for example `Eloquent.eagerLoading`.
- `variant` is `a` or `b`.
- `n` is today's `$iteration`.

A single spec file, `bench/workloads.json`, lists each workload, its allowed `n` values and the expected output per `n`. The expected outputs are generated from PHP variant A. Any runtime whose output differs is excluded from timing until fixed. This is today's A/B output check, extended across runtimes.

All targets read one dedicated `bench` database, seeded once from the pinned test snapshot. The dev and test databases keep changing, so they are not used.

### Workloads for the first version

| Workload | Category | A (naive) | B (optimised) | Notes for Rust and Go |
| --- | --- | --- | --- | --- |
| `Bench.ping` (new) | Framework overhead | Static JSON | Same | Baseline to subtract |
| `MySql.orVersusIn` | Raw SQL | `OR` chain | `IN` list | Direct port |
| `MySql.orVersusInAggregate` | Raw SQL | `OR` chain | `IN` list | Direct port |
| `Eloquent.getCollectionAverage` | ORM | Hydrate rows, average in memory | SQL `AVG` | Direct port |
| `Eloquent.getCollectionCount` | ORM | Hydrate rows, count in memory | SQL `COUNT` | Direct port |
| `Eloquent.getCollectionUnique` | ORM | Hydrate, pluck, unique | SQL `DISTINCT` | Go has no collection helper, so A is plain slice code |
| `Eloquent.getMaxVersusOrder` | ORM | `ORDER BY` then first | SQL `MAX` | Direct port |
| `Eloquent.eagerLoading` | ORM | N+1 | Eager load | A must be an explicit per-row query |
| `Php.nativeSum` | CPU | Manual loop | Built-in | Shows where the language has no "slow path" |
| `Sample.calculatePi` | CPU | 100k-term series | Constant | Direct port |
| `Sample.memoryAllocation` | Allocation | As in PHP | As in PHP | Direct port |
| `Concurrent.sequentialVsFork` | Concurrency | Sequential sleeps | Fan-out | `task::map` in Rust, `task.Map` in Go |

Second version: `ExperimentA.inserts` and `ExperimentA.updates` for writes and upserts. They need per-request table isolation, so they come after the read path is stable.

### Targets

| Target | What it is |
| --- | --- |
| `php-fpm` | PHP 8.5, nginx, opcache on, no Xdebug, `artisan optimize` |
| `php-octane` | Octane on FrankenPHP, worker mode. This is what Laravel's own benchmark used. |
| `rust` | Laravel Rust, version pinned in `Cargo.lock`, `cargo build --release` |
| `go` | Laravel Go, version pinned in `go.mod`, `go build` |

All four run from one compose file with the same limits and settings:

- Same CPU and memory limit per container. Start with 1 CPU and 1 GiB.
- `GOMAXPROCS` matched to the CPU limit. A published run showed Go's p99 going from about 57 ms to under 10 ms from this alone.
- Same database pool size across targets, recorded in the result. Laravel's own run used 20 for Rust and 40 for Go.
- `APP_ENV=production`, debug off, log level warning.
- `Accept-Encoding: identity` from the load generator, because FrankenPHP compresses by default.
- One shared MySQL 8.4 with the pinned seed.

### Load and metrics

k6 with open-model executors (`constant-arrival-rate` and `ramping-arrival-rate`), so latency is not hidden by coordinated omission. Results come from `handleSummary` as JSON.

Per workload, variant and target:

| Metric | How |
| --- | --- |
| Correctness | Output hash equals the golden hash. Gate, not a score. |
| Peak throughput | Highest failure-free 10-second window during a ramp. Same definition as Laravel's benchmark. |
| Latency | p50, p95, p99 at a fixed arrival rate |
| Memory and CPU | Container RSS and CPU at the fixed rate |
| Cold start | Time from container start to first 200 on `/up` |

Each run stores an environment manifest beside the numbers: framework versions, runtime versions, limits, pool size, host and Docker settings.

Run shape: 30 s warm-up, 60 s measured, three repeats, report the median and the spread.

### Limits to state in every report

- Docker Desktop on macOS runs in a VM, and the load generator shares the host. Local results are relative, not absolute.
- The dataset is small. Database round-trip time dominates some workloads.
- Both frameworks are betas. A result describes one version, not the framework.

## 5. Repository layout

```
bench/
  workloads.json          spec and expected outputs (written from the PHP reference)
  verify.py               equivalence gate: bench/verify.py http://localhost:<port>
  seed.sh                 creates and seeds the pinned `bench` database
  run.sh                  gates every target, then one k6 run per workload and variant
  k6/workload.js          fixed arrival rate scenario, JSON summary
  compose.php.yml         php-fpm (8101) and php-octane (8102)
  compose.rust.yml        rust (8103)
  compose.go.yml          go (8104)
  php/                    Dockerfiles and server config for the PHP targets
runtimes/
  rust/                   Laravel Rust app
  go/                     Laravel Go app
app/Http/Controllers/BenchController.php    PHP reference endpoint
```

The existing `app/Challenges`, `KataRunner` and `kata:run` stay untouched. The PHP endpoint calls the existing challenge classes, so there is one PHP implementation of each workload, not two. It only normalises the output to a language-neutral shape: rates as six-decimal strings sorted by code, counts as integers.

All targets join the dev stack's Docker network and read the `bench` database on the dev MySQL container. Each target is limited to 1 CPU and 1 GiB.

## 6. MCP plan (deferred, not in the MVP)

Kept for later. Nothing in this section is being built now.

### Why MCP here

Both new frameworks are sold as "built for coding agents", and both ship agent skills in every new app. Porting a workload to a new runtime, checking it matches, and measuring it is exactly the loop an agent can run. An MCP server makes the benchmark a tool for that loop, not only a report.

### Where it runs

- Built with `laravel/mcp` (v1.4.0, supports the 2026-07-28 MCP revision) inside the existing PHP app.
- Registered as a local stdio server: `Mcp::local('kata', KataServer::class)` in `routes/ai.php`. Running a benchmark needs Docker on the same machine, so local is the right transport.
- A read-only HTTP server for published results can come later. It is not in the first version.

### Tools

Five tools, each covering a whole step.

| Tool | Does | Returns |
| --- | --- | --- |
| `list_workloads` | Lists workloads, variants and per-target status: missing, implemented, verified | Compact table. Read-only. |
| `verify_workload` | Calls a workload on chosen targets and compares output hashes with the spec | Pass or fail per target, and the first mismatch on failure |
| `run_benchmark` | Starts a run for chosen workloads, variants and targets with a profile: `smoke`, `standard` or `full` | A `run_id` at once, with progress while the client stays connected |
| `get_run` | Status and results for a `run_id`, `concise` or `detailed` | Summary table, link to the full JSON resource |
| `compare` | Compares targets within a run, or two runs of the same target | Ratios and flagged regressions |

Design choices:

- **Long runs use a server-minted handle.** `run_benchmark` returns a `run_id` and the work continues in a queued job. The client polls `get_run`. This is the pattern the 2026-07-28 spec recommends for state across calls. The MCP tasks extension would fit better, but `laravel/mcp` has no documented API for returning a task yet.
- **One run at a time.** A lock rejects a second `run_benchmark` with an actionable error, because concurrent runs invalidate each other.
- **Small responses.** Tool results stay under 25,000 tokens. Full results are resources, linked from the tool result.
- **Structured output.** Every tool declares an `outputSchema` and returns `Response::structured(...)`.
- **No arbitrary execution.** Tools accept workload ids, target names and profile names from fixed lists. Nothing takes a command or a path.

### Resources

| URI | Content |
| --- | --- |
| `kata://workloads/{id}` | Spec entry plus the A and B source in each runtime |
| `kata://runs/{run_id}` | Full result JSON with the environment manifest |
| `kata://environment` | Current versions, limits and pool sizes |

### Prompts

| Prompt | Purpose |
| --- | --- |
| `port-workload` | Walks an agent through implementing one workload in one runtime, pointing it at that app's own `AGENTS.md` and skills, ending with `verify_workload` |
| `explain-run` | Turns a run into a short written comparison with the stated limits |

### Testing

- Unit tests with the package helpers, for example `KataServer::tool(ListWorkloadsTool::class)->assertOk()`.
- `artisan mcp:inspector kata` for manual checks.
- One end-to-end check: a fresh Claude Code session connected only to the server completes the scenario in outcome 5 below.

## 7. Phases

| Phase | Delivers | Depends on |
| --- | --- | --- |
| 0. Revive | Stack runs, dependencies current, tests green. Done on `feature/revive`. | |
| 1. Contract and PHP reference | `workloads.json`, `/api/bench` endpoints, golden hashes, pinned seed, `php-fpm` and `php-octane` images without Xdebug | 0 |
| 2. Harness | k6 scenarios, compose with limits, result schema with manifest, `artisan kata:bench` | 1 |
| 3. Rust and Go | Both apps attached to the shared MySQL, read workloads ported and verified, versions pinned | 1 |
| 4. MCP server | Five tools, three resources, two prompts, tests | 2 |
| 5. Report | Static results page, rerun on each framework release | 2, 3 |
| 6. Writes | `ExperimentA` workloads with table isolation | 3 |

Phases 3 and 4 are independent and can run in parallel. Phase 3 is the largest and the most exposed to beta churn.

## 8. Desired outcomes

| # | Outcome | How we know |
| --- | --- | --- |
| 1 | One command from a fresh clone brings up all four targets and produces a result file | `npm run restart` then `artisan kata:bench --profile=smoke` exits 0 and writes JSON |
| 2 | No timing is reported for a wrong answer | Every reported cell has a matching output hash. A deliberate mismatch fails the run. |
| 3 | Results repeat | Median p50 and peak RPS vary by less than 10% across three runs on the same machine |
| 4 | Enough coverage to say something | 12 workloads, 2 variants, 4 targets in the first report |
| 5 | An agent can drive it without reading the repo | Connected only to the MCP server, an agent lists workloads, runs a smoke benchmark and produces a comparison in five tool calls or fewer |
| 6 | The three headline questions have answers | The report states, per workload: the A to B gain in each runtime, whether PHP B beats Rust A and Go A, and the change since the previous framework release |
| 7 | Results are attributable | Every result carries exact framework and runtime versions, limits and pool sizes |

## 9. Risks

| Risk | Effect | Response |
| --- | --- | --- |
| Beta churn. Three minor releases in ten days, with renames already in the unreleased Go changelog. | Ports break. Results go stale. | Pin exact versions. Treat each upgrade as a new run. Make the release-to-release delta a feature of the report. |
| Open MySQL bugs in Laravel Rust (JSON column comparison, composite keys). | Wrong results on some queries. | The equivalence gate catches them. Avoid those features in the first workloads. |
| macOS and Docker Desktop noise. | Absolute numbers are not credible. | Report ratios locally. Take published numbers from a Linux host with the load generator on separate cores. |
| Unfair PHP baseline. | The result is dismissed. | Ship both FPM and Octane, with opcache on and Xdebug off. State worker counts. |
| Naive variants that cannot be expressed in Rust or Go. | Gaps in the matrix. | Record them as "not expressible" with the reason. That is a result. |
| Toolchain. Laravel Rust needs Rust 1.99. | Local builds fail on older toolchains. | Build inside containers only. |

## 10. Decisions needed

Decided on 2026-12-16:

1. **MVP, not MCP.** The MCP server is deferred.
2. **First slice is three workloads** in all four targets, end to end, before widening to the twelve.
3. **PHP targets are FPM and Octane on FrankenPHP.**

Assumed until told otherwise:

4. **MySQL only.** Both new frameworks default to PostgreSQL, but the existing challenges use MySQL syntax.
5. **Monorepo.** `runtimes/rust` and `runtimes/go` live in this repo so one commit describes one comparable state.

Still open:

6. **Where published numbers come from.** A rented Linux host, or Laravel Cloud to match Laravel's own setup. Recommendation: a Linux host first, since it is cheaper and reproducible by others.

## 11. Status after the first slice

Built on 2026-12-16. All four targets pass `bench/verify.py` (16 of 16 checks each) for the three workloads.

| Target | Port | Stack | Image |
| --- | --- | --- | --- |
| `php-fpm` | 8101 | PHP 8.5.13, nginx, 20 static FPM children, opcache on, no Xdebug | 828 MB |
| `php-octane` | 8102 | Octane 2.28 on FrankenPHP 1.14, 4 workers, opcache on, no Xdebug | 931 MB |
| `rust` | 8103 | `laravel-rust` 0.3.0, Rust 1.99.1, thin LTO, mimalloc | 84 MB |
| `go` | 8104 | `go.laravel.com` v0.3.0, Go 1.27.4 | 48 MB |

```
./bench/seed.sh                                         # once: pinned bench database
docker compose -f bench/compose.php.yml up -d --build
docker compose -f bench/compose.rust.yml up -d --build
docker compose -f bench/compose.go.yml up -d --build
./bench/run.sh 50 15s                                   # gate, then k6 at 50 req/s for 15 s each
```

The compose files share the project name `kata-bench`. Never pass `--remove-orphans` to one of them: it would remove the other targets.

### Smoke run

One run at 50 req/s, `n=100`, 15 s per cell, on a laptop under other load (Docker Desktop on macOS, load average about 5). This shows the harness works. It is not a result.

| p50 ms | php-fpm | php-octane | rust | go |
| --- | --- | --- | --- | --- |
| `Bench.ping` | 4.1 | 4.5 | 1.4 | 1.7 |
| `MySql.orVersusIn` a / b | 4.7 / 4.7 | 4.3 / 4.2 | 2.7 / 2.6 | 3.2 / 3.1 |
| `Eloquent.eagerLoading` a (N+1) | 107 | 140 | 104 | 242 |
| `Eloquent.eagerLoading` b (eager) | 10.8 | 9.7 | 5.5 | 5.3 |

Memory after the run: Go 18 MiB, Rust 42 MiB, FPM 105 MiB, Octane 141 MiB.

### Findings that affect fairness

These came out of building the slice. Each needs a decision before any number is published.

1. **Each target talks to MySQL differently.** Measured for one warm N+1 request (101 queries):

   | Target | Prepares | Executes | Closes | Meaning |
   | --- | --- | --- | --- | --- |
   | PHP (both) | 0 | 0 | 0 | Client-side emulated prepares, set in `config/database.php`. One round trip per query. |
   | Rust | 0 | 101 | 0 | Server-side statements, cached per connection. One round trip per query once warm. |
   | Go | 202 | 101 | 101 | Prepares and closes every statement. Several round trips per query. |

   This is the most likely reason the Go N+1 is the slowest cell in the smoke run. It is the framework default, so it is a fair "out of the box" number, but the report must say so. Adding `interpolateParams=true` to the Go database URL would align it with PHP.
2. **Pool sizes cannot be equal.** Rust and Go hold up to 20 connections. FPM holds one per child, so 20. Octane holds one per worker, so 4.
3. **`KataChallenge` ran two extra `COUNT(*)` queries per request** as a seed-data guard. The bench endpoint now skips that constructor. Without this, PHP paid for queries the other targets never made.
4. **The API rate limiter returned 429 after 60 requests a minute.** The bench route is exempt now.
5. **Rust build settings are a mix.** Thin LTO and one codegen unit come from Laravel's benchmark app. mimalloc comes from the 0.3 starter. Neither source uses both. Pick one and record it.
6. **Framework quirks worth reporting.** Both frameworks answer 400, not 422, for an invalid query string, and both needed a workaround. Laravel Rust's decimal rounding is half-even, so the port has its own half-up helper. Both ORMs select named columns where Eloquent sends `SELECT *`.
7. **Laravel's benchmark repo is behind the frameworks.** Its Rust app pins 0.1.0 and its Go app v0.1.1. Both ports here were updated to 0.3.0 by hand.

### Not done yet

- Peak-throughput ramp, repeats and variance. `run.sh` does one fixed-rate pass.
- Environment manifest stored with each result.
- A Linux host for publishable numbers.
- The other nine workloads.
- Whether `TOKIO_WORKER_THREADS=1` is honoured by Laravel Rust has not been confirmed from source.
