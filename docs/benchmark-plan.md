# Laravel Kata as a PHP / Rust / Go benchmark

Draft plan, 2026-12-16. Status: decisions in section 10 taken; twenty-seven workloads on four targets, the latency run, the throughput ramp and the site's simulator are built. Sections 4 to 7 are the original proposal and differ from what was built where the later sections say so.

## 1. Summary

Laravel shipped two new beta frameworks in December 2026: Laravel Rust (1 Dec) and Laravel Go (2 Dec). Several benchmarks already compare them with Laravel PHP, including Laravel's own. Most measure one small read-heavy application under load.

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
| `Concurrent.sequentialVsProcess` | Concurrency | Sequential sleeps | Fan-out | `task::map` in Rust, `task.Map` in Go |

Second version: `ExperimentA.inserts` and `ExperimentA.updates` for writes and upserts. They need per-request table isolation, so they come after the read path is stable.

### Targets

| Target | What it is |
| --- | --- |
| `php-fpm` | PHP 8.5, nginx, opcache on, no Xdebug, `artisan optimize` |
| `php-octane` | Octane on FrankenPHP, worker mode. This is what Laravel's own benchmark used. |
| `rust` | Laravel Rust, version pinned in `Cargo.lock`, `cargo build --release` |
| `go` | Laravel Go, version pinned in `go.mod`, `go build` |

All four run with the same limits and settings (as built: one compose file per runtime, `bench/compose.*.yml`):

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

Run shape as proposed: 30 s warm-up, 60 s measured, three repeats, report the median and the spread. As built for smoke runs: no warm-up beyond the gate, 8 s per pass, three passes.

### Limits to state in every report

- Docker Desktop on macOS runs in a VM, and the load generator shares the host. Local results are relative, not absolute.
- The dataset is small. Database round-trip time dominates some workloads.
- Both frameworks are betas. A result describes one version, not the framework.

## 5. Repository layout

```
bench/
  workloads.json          spec and expected outputs (written from the PHP reference)
  verify.py               equivalence gate: bench/verify.py http://localhost:<port>
  compose.db.yml          the benchmark's own MySQL and Redis
  seed.sh                 creates and seeds the `bench` database, then applies schema.sql
  schema.sql              index on blogs.user_id (the scratch table for write workloads is a kata migration)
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
| 1 | One command from a fresh clone brings up all four targets and produces a result file | `npm run restart`, the three `bench/compose.*.yml` files, then `./bench/run.sh` exits 0 and writes JSON |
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

4. **The public site's working name is LaraWars.** The name is a placeholder: it is set in one place (`SITE_NAME`, default `LaraWars`) and no page or domain depends on it. The site lives in `site/`.
5. **CircleCI runs reach the site by hand.** The pipeline stores the run file as an artifact, and it is committed to `site/data/runs/` in a reviewed pull request.
6. **Laravel Go runs out of the box.** No `interpolateParams`. The difference in how it talks to MySQL is stated next to the results.
7. **Laravel Rust is built with the starter's defaults.** mimalloc, no release-profile overrides, as `laravel new --rust` gives a 0.3 app.

Assumed until told otherwise:

8. **MySQL only.** Both new frameworks default to PostgreSQL, but the existing challenges use MySQL syntax.
9. **Monorepo.** `runtimes/rust` and `runtimes/go` live in this repo so one commit describes one comparable state.

Deferred:

- **Custom domain.** Hosting the public site on its own domain (for example `larawars.com`) will be considered later. Until then the site deploys to GitHub Pages at the project URL, and no `CNAME` file is committed. The Pages workflow passes the real origin and base path to the build, so nothing needs changing when a domain is added.

Still open:

10. **Where publishable numbers come from.** The trusted sources are the local R&D machine and CircleCI. Neither is a quiet, dedicated Linux host, so whether CircleCI is steady enough for a quotable result still has to be measured.

## 11. Status

Updated 2026-12-17. All four targets pass `bench/verify.py` for all twenty-seven workloads (191 checks each, including the empty scratch table). Nine more were added later the same day: four writes, `Cache.remember`, `Eloquent.withCount`, `Eloquent.nestedEagerLoading`, `Eloquent.getCollectionRelatedCount` and `Laravel.validation`. All twenty-seven are timed in the latency run of 2026-12-17 (`site/data/runs/2026-12-17-local-135057.json`).

| Target | Port | Stack | Image |
| --- | --- | --- | --- |
| `php-fpm` | 8101 | PHP 8.5.13, nginx, 20 static FPM children, opcache on, no Xdebug | 828 MB |
| `php-octane` | 8102 | Octane 2.28 on FrankenPHP 1.14, 4 workers, opcache on, no Xdebug | 931 MB |
| `rust` | 8103 | `laravel-rust` 0.3.0, Rust 1.99.1, starter build defaults, mimalloc, one Tokio worker | 97 MB |
| `go` | 8104 | `go.laravel.com` v0.3.0, Go 1.27.4, `GOMAXPROCS=1` | 48 MB |

```
docker compose -f bench/compose.db.yml up -d            # once: the benchmark's own MySQL and Redis
./bench/seed.sh                                         # once: the bench database and its index
docker compose -f bench/compose.php.yml up -d --build
docker compose -f bench/compose.rust.yml up -d --build
docker compose -f bench/compose.go.yml up -d --build
./bench/run.sh 50 8s                                    # gate, then k6 at 50 req/s for 8 s per cell
```

Each compose file is its own project, so bringing one target up or down never touches another.

### Smoke run

One pass at 50 req/s, 8 s per cell, `n=100`, on a laptop (Docker Desktop on macOS, load average 3 to 4). All 96 cells completed with no failed requests. This shows the harness works across the full set. It is not a result.

| p50 ms, a / b | php-fpm | php-octane | rust | go |
| --- | --- | --- | --- | --- |
| `Bench.ping` | 4.0 / 4.1 | 4.1 / 3.7 | 1.3 / 1.4 | 1.4 / 1.5 |
| `MySql.orVersusIn` | 4.7 / 4.7 | 4.5 / 4.4 | 2.3 / 2.2 | 2.8 / 2.8 |
| `MySql.orVersusInAggregate` | 4.6 / 4.6 | 4.2 / 4.2 | 2.1 / 2.0 | 2.5 / 2.3 |
| `Eloquent.eagerLoading` | 98 / 10.3 | 97 / 9.7 | 143 / 5.5 | 336 / 5.3 |
| `Eloquent.getCollectionAverage` | 5.4 / 4.8 | 4.5 / 4.4 | 2.4 / 2.0 | 2.9 / 2.4 |
| `Eloquent.getCollectionCount` | 5.3 / 4.9 | 4.2 / 4.1 | 2.5 / 1.8 | 2.7 / 2.2 |
| `Eloquent.getCollectionUnique` | 5.4 / 5.3 | 4.5 / 4.4 | 2.4 / 2.1 | 2.8 / 2.4 |
| `Eloquent.getMaxVersusOrder` | 4.8 / 4.7 | 4.4 / 4.3 | 2.2 / 1.9 | 2.4 / 2.3 |
| `Php.nativeSum` | 4.2 / 4.4 | 4.0 / 3.9 | 1.2 / 1.3 | 1.7 / 1.7 |
| `Sample.memoryAllocation` | 4.4 / 4.3 | 3.8 / 4.0 | 1.3 / 1.4 | 1.8 / 1.9 |
| `Sample.calculatePi` | 4.9 / 4.3 | 4.5 / 4.0 | 1.7 / 1.3 | 2.0 / 1.7 |
| `Concurrent.sequentialVsProcess` (n=10, one client) | 37 / 1556 | 35 / 1835 | 33 / 4.1 | 30 / 2.9 |

Memory after the run: Rust 30 MiB, Go 30 MiB, Octane 116 MiB, FPM 144 MiB.

What the table suggests, to be tested properly:

- At `n=100` most cells sit near each target's ping time. The request overhead dominates, so a higher `n` or a throughput ramp is needed to separate the variants.
- The N+1 is the one place where the naive variant in Rust and Go was slower than in PHP.
- The concurrency workload is the largest gap in either direction. Fan-out is the fast path in Rust and Go and by far the slow path in PHP.

### Findings that affect fairness

Decisions taken are in section 10.

1. **Each target talks to MySQL differently.** Measured for one warm N+1 request (101 queries):

   | Target | Prepares | Executes | Closes | Meaning |
   | --- | --- | --- | --- | --- |
   | PHP (both) | 0 | 0 | 0 | Client-side emulated prepares, set in `config/database.php`. One round trip per query. |
   | Rust | 0 | 101 | 0 | Server-side statements, cached per connection. One round trip per query once warm. |
   | Go | 202 | 101 | 101 | Prepares and closes every statement, and MySQL re-prepares each one. |

   The Go re-prepare has a specific cause. The schema's ids are `bigint unsigned`, as Laravel PHP migrations create them. Laravel Go's documented convention is `ID int64`, which binds as signed, and MySQL re-prepares a statement when the bound type differs. Binding `uint64` avoided it in an isolated driver test. Any Laravel Go app on a schema migrated by Laravel PHP gets this by default. `interpolateParams=true` in the database URL would remove the prepares altogether and match PHP.
2. **PHP has no cheap fan-out inside a request.** Laravel's `fork` concurrency driver is for the command line only, so the web-legal choice is the `process` driver, which starts one PHP process per task. Ten 1 ms tasks took about 1.6 s, against about 35 ms run one after another. At a fixed 2 req/s the FPM target ran out of its 1 GiB, was OOM-killed and completed no requests. The harness therefore runs this workload with one back-to-back client (`bench_vus` in the spec). The plan named `Concurrent.sequentialVsFork`; it became `Concurrent.sequentialVsProcess` for this reason.
3. **A 1 ms sleep costs about 3 ms in these containers.** Both the Rust and the Go port measured it. Variant a of the concurrency workload is dominated by timer granularity on Docker Desktop, so it should be re-measured on Linux.
4. **Pool sizes cannot be equal.** Rust and Go hold up to 20 connections. FPM holds one per child, so 20. Octane holds one per worker, so 4.
5. **`KataChallenge` ran two extra `COUNT(*)` queries per request** as a seed-data guard. The bench endpoint skips that constructor. Without this, PHP paid for queries the other targets never made.
6. **The API rate limiter returned 429 after 60 requests a minute.** The bench route is exempt.
7. **Rust build settings.** The first port mixed thin LTO and one codegen unit from Laravel's benchmark app with mimalloc from the 0.3 starter. Neither source uses both. Decided: starter defaults. The smoke table above was measured before that change.
8. **Some naive variants have no slow path in a compiled language.** `Php.nativeSum` compares a userland loop with a C built-in in PHP. In Rust both variants compile to the same thing, and the port needed `black_box` to stop the optimiser folding the sum into a formula. Go has no built-in slice sum at all, so its variant b skips the slice. `Sample.memoryAllocation` differs only in allocation count in both.
9. **Row order in `Eloquent.getCollectionUnique` is not guaranteed.** No target sorts, matching the PHP source. Ids come back ascending because MySQL scans the primary key.

### Framework quirks found while porting

| Area | Laravel Rust 0.3.0 | Laravel Go v0.3.0 |
| --- | --- | --- |
| Invalid query string | 400, not 422. Needed a workaround. | 400, not 422. Needed a workaround. `WithStatus` is ignored on a failed response. |
| Decimal rounding | `Decimal::round` is half-even, undocumented. The port has its own half-up helper. | `numeric.Decimal.Round` is half away from zero. |
| ORM aggregates | `avg` only returns `f64` and casts to double in SQL. `max`, `min` and `sum` can return decimals. | Aggregates need an explicit result type and error on NULL unless it is a pointer. |
| Column selection | Named columns, never `SELECT *`. No `select` on model queries. | Named columns. `Select` leaves the ORM and returns a plain query. |
| Tasks | The documented `task::map(items, n, async \|x\| ...)` does not compile once the closure captures a local. Closures must return a `Result`. | Worked as documented. |
| Missing helpers | No md5. The prelude does not export `Serialize` or `Deserialize`, though the docs assume it. | No collection type, no string reverse, no slice sum. |
| Trusted hosts | Enforced in production. Hosts listed by hand. | Enforced in production. Replaced with a wildcard for the benchmark. |
| Reference app | Laravel's benchmark repo pins 0.1.0. Ported to 0.3.0 by hand. | Pins v0.1.1. Ported to v0.3.0 by hand. |

### Since the table above

- `run.sh` repeats passes and reports the median with the spread. Eight workloads now run at `n=1000`.
- Each run records its own manifest, and `bench/publish.py` carries it to the site.
- The current numbers are the run files in `site/data/runs/`, shown on the site's Results page. The table above is the first twelve-workload pass and is kept for the record.
- Throughput ramp: `bench/run.sh ramp 5s 3` climbs a ladder of rates per cell and stops at the first one not sustained (no failures and at least 95% of the offered rate). Target CPU is sampled at every step. First run covers `Bench.ping`, `MySql.orVersusIn`, `Eloquent.eagerLoading` and `Eloquent.getCollectionAverage`.
- Ramp findings: the naive N+1 held 50 req/s on all four targets and none held 100 (offered 100, each completed 50 to 60). MySQL was at six to seven of eight cores in a probe by hand, but three things qualify that: each count query is a full scan (no index on `blogs.user_id`), the dev MySQL logs every statement, and Octane's four workers at 80 ms a request explain its figure without the database. The load generator runs out near 10,000 to 12,000 req/s, before Rust and Go do on a ping. PHP-FPM's throughput drops below its ceiling when overloaded.

### Not done yet

- Timing for the six newest workloads, and the ramp for every fixed-rate workload beyond the first four.
- Decided and done on 2026-12-17: the benchmark has its own MySQL and Redis (`bench/compose.db.yml`), `blogs.user_id` is indexed (`bench/schema.sql`), the PHP targets use Laravel's default prepares, and write workloads use a scratch table clustered by `(run, position)`. Runs made before this are not comparable; run files carry a `setup` fingerprint and the site flags or drops runs from an older one.
- A new ramp on this setup over the fourteen workloads the simulator uses, with MySQL's CPU per step.
- Still open on the data: a fixed faker seed (text columns change on every reseed).
- MySQL's CPU recorded per ramp step. It was only probed by hand.
- The database and load generator on a separate machine from the targets.
- Reporting each workload net of the target's ping time.
- A quiet host for publishable numbers.
- Writes: `ExperimentA.inserts` and `ExperimentA.updates`.
