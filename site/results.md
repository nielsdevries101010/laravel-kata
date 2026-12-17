---
title: Benchmark results
description: Smoke runs for Laravel PHP, Laravel Rust and Laravel Go. Latency at a fixed rate and a throughput ramp, each with its source, commit, versions and limits.
lastUpdated: false
outline: [2, 3]
---

# Results

::: warning Smoke runs, not results
Both runs below come from a laptop that was doing other work, with the database and the load generator on the same machine. They show that the harness works. They are not fit to quote. The [roadmap](/roadmap) lists what a publishable result needs.
:::

There are two kinds of run.

- A **latency** run offers every target the same fixed rate and reports how long a request takes.
- A **throughput ramp** raises the rate step by step and reports the highest rate each target held.

Every [workload](/workloads) has a **naive** variant and an **optimised** one. Four targets run them: PHP-FPM, Octane, Rust and Go, each limited to one CPU. [Method](/method) has the details.

## Latency at a fixed rate

<RunResults />

### Reading the latency table

- Every target was offered 50 requests per second for 8 seconds, three times. A cell is the median pass.
- **A cell is the response time at that rate, not the cost of a request.** These targets answer faster when they are busier, so a figure holds for the rate it was measured at. Ratios between targets move with the rate too.
- Two workloads run with one client sending requests back to back: `Concurrent.sequentialVsProcess`, because PHP-FPM ran out of memory on it at a fixed rate ([findings](/findings#php-fan-out)), and `Eloquent.chunkVersusChunkById`, which walks 10,000 rows per request.
- **Three naive cells each had one pass go wrong**: nested eager loading on both PHP targets and the uncached lookups on PHP-FPM, where one pass in three ran at about a second or more. The cell shows the median pass and the `±` shows the damage. The laptop was doing other work during this run.
- Every cell passed the equivalence gate first: the target returned exactly the expected output for that workload.

### What the latency run suggests

These are leads to test, not conclusions.

- **Row by row cost about three times one statement, on every target.** Inserting ten rows one at a time against one bulk insert: 21 against 7.3 ms on PHP-FPM, 17 against 5.1 on Octane, 15 against 4.8 in Rust, 16 against 5.3 in Go. The four targets are close because the time is the database committing. Wrapping the same loop in one transaction recovered most of it.
- **On PHP, eager loading was no faster than the query per row.** Counting the blogs of 100 users took PHP-FPM 9.6 ms with a query per user and 9.4 ms with an eager load, which builds 1,000 models to count them. Counting in SQL with `withCount` took 5.5 ms. In Rust and Go the eager load did pay: 5.1 against 4.5 ms and 6.3 against 4.3.
- **Two levels deep, the query per row shows.** Nested eager loading against two queries per row: 21 against 5.9 ms on PHP-FPM, 6.6 against 3.5 in Rust, 9.4 against 3.3 in Go.
- **Validation is the steadiest gap between runtimes.** Validating 100 items took both PHP targets about 10 ms and Rust and Go about 3 ms, with no database involved. One validator with nested rules was no faster than one validator per item on any target.
- **A cache in front of lookups by id paid on every target, most on PHP.** 100 lookups against 100 reads from Redis: 11 against 5.7 ms on PHP-FPM, 5.2 against 4.3 in Rust, 6.5 against 4.3 in Go.
- **Paging by offset through 10,000 rows cost far more than paging by the last id.** 174 against 75 ms on PHP-FPM, 115 against 11 in Rust, 112 against 18 in Go, with one client.
- **Optimised PHP answered sooner than naive Rust and naive Go alike on eight workloads**: the four writes, nested eager loading, paging, lookups by id and the grouped aggregate. On the writes the gap is threefold, 5.1 ms on Octane against 15 and 16.
- **Concurrency is still the widest gap in either direction.** Fanning out ten small tasks took Rust 4 ms and Go 3 ms. In PHP it took 1.6 seconds, against 37 ms one after another.
- **Four workloads show no gap between the variants.** On `MySql.orVersusIn`, `MySql.orVersusInAggregate`, `Php.nativeSum` and `Laravel.validation` the naive and optimised passes overlap on at least three targets.
- **The passes agree less closely than before.** Across the 216 cells the middle `±` is 4%, and 20 cells are above 12%.

## Throughput ramp

::: warning This ramp is from the previous setup
The table below was measured before the benchmark got its own database, an index on `blogs.user_id` and Laravel's default prepared statements for PHP. Its figures cannot be set beside the latency table above, and its N+1 row measured a table without that index. A new ramp over fourteen workloads, which also records the database's CPU, is the next run.
:::

<RunResults mode="ramp" />

### Reading the ramp table

- Each cell is the highest rate the target sustained. [Method](/method#throughput-ramp) defines sustained.
- **The rates are steps on a fixed ladder.** A cell showing 800 held 800 and did not hold 1,200, so its real ceiling lies somewhere between. Ratios between cells are ranges for the same reason: 100 against 1,200 means somewhere between 6 and 16 times.
- **Half the cells are marked `†`.** Those figures are the ceiling of something else: the database, a pool of connections or workers, or the load generator.
- The ramp covers four workloads so far. Workloads that run with one client cannot be ramped.

## Where the numbers come from

Every figure in the two tables comes from a run file in the repository, written by the harness and reviewed like code. Each table lists its source, commit, versions and limits. Only two sources are accepted: the project's local R&D machine, which produced both runs above, and its CircleCI pipeline, which has not published a run yet. [About](/about#how-the-data-is-controlled) has the rules.
