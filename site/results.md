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
- **A cell is the response time at that rate, not the cost of a request.** These targets answer faster when they are busier. A ping took PHP-FPM 4.2 ms at 50 requests per second and 1.3 ms at 800 (ramp run). Ratios between targets move with the rate too.
- 50 requests per second is not a light load for every row. On the naive N+1 it is the highest rate any target held.
- `Concurrent.sequentialVsProcess` runs with one client sending requests back to back. PHP-FPM ran out of memory on it at a fixed 2 requests per second. [Findings](/findings#php-fan-out) explains why.
- Every cell passed the equivalence gate first: the target returned exactly the expected output for that workload.
- This run has twelve workloads. Six newer ones are listed under [workloads](/workloads) and have not been timed yet.

### What the latency run suggests

These are leads to test, not conclusions.

- **The passes agree closely.** Across the 96 cells the middle `±` is 2% and the largest is 12%.
- **Loading rows to do arithmetic cost more than the SQL aggregate on every target.** Averaging 1,000 rows in memory against `AVG` in SQL: 9.3 against 4.9 ms on PHP-FPM, 4.3 against 2.3 ms in Rust, 3.7 against 2.6 ms in Go. That is about twice on PHP and Rust and 1.4 times on Go.
- **The naive N+1 is the one row where Rust and Go were both slower than both PHP targets.** The cause is how each framework talks to MySQL, not the language. See [findings](/findings#mysql-protocol).
- **Optimised PHP beat naive Rust and Go clearly on one row only, the N+1.** Optimised Octane was level with naive Rust on the average and just ahead of naive Go on memory allocation. Everywhere else naive Rust and Go answered sooner than optimised PHP at this rate.
- **Concurrency is the widest gap in either direction.** Fanning out ten small tasks is the fast path in Rust and Go. In PHP it is about forty times slower than doing them one after another.
- **Three workloads show no gap between the variants yet.** On `MySql.orVersusIn`, `MySql.orVersusInAggregate` and `Php.nativeSum` the naive and optimised passes overlap on three or all four targets. The inputs are still too small for the difference to rise above the cost of the request.
- **`DISTINCT` in SQL barely helped PHP.** It was 2 to 3% faster than de-duplicating in memory on both PHP targets, against roughly 20 to 25% in Rust and Go, whose cells are also the noisiest in the table.
- **`Sample.memoryAllocation` is the one compute row where PHP does less work than Rust or Go.** Above its own ping at the same rate, the naive variant costs PHP-FPM about 0.6 ms and Octane 0.3 ms, against 2.6 ms in Rust and 3.3 ms in Go. PHP's string functions are compiled C, so this row may be measuring those, not the language.

## Throughput ramp

<RunResults mode="ramp" />

### Reading the ramp table

- Each cell is the highest rate the target sustained. [Method](/method#throughput-ramp) defines sustained.
- **The rates are steps on a fixed ladder.** A cell showing 800 held 800 and did not hold 1,200, so its real ceiling lies somewhere between. Ratios between cells are ranges for the same reason: 100 against 1,200 means somewhere between 6 and 16 times.
- **Half the cells are marked `†`.** Those figures are the ceiling of something else: the database, a pool of connections or workers, or the load generator.
- The ramp covers four workloads so far. Workloads that run with one client cannot be ramped.

### What the ramp suggests

These are leads to test, not conclusions. Figures marked *step log* come from the run's per-step log, which is not published with the run.

- **The naive N+1 held the same rate on every target.** All four held 50 requests per second and none held 100. Offered 100, each completed 50 to 60 a second with CPU to spare (*step log*). Rewriting the N+1 in a faster language did not raise what it held. [Findings](/findings#n-plus-one-ceiling) looks at what the limit was.
- **Fixing the query moved the ceiling, and then the targets separated.** With eager loading both PHP targets held 100 requests per second, Go 800 and Rust 1,200.
- **Latency at 50 requests per second understated that gap.** The latency run puts eager loading at about 10 ms for PHP and 5.5 ms for Rust, a factor of two. The ramp puts their ceilings between 6 and 16 times apart. See [findings](/findings#waiting-and-work).
- **Moving an average into SQL raised what every target held.** Averaging 1,000 rows in memory against `AVG` in SQL: 100 against 400 on PHP-FPM, 100 against 1,200† on Octane, 1,600 against 9,600† in Rust and 800 against 6,400 in Go. Allowing for the steps that is 2 to 8 times on PHP-FPM and 5 to 12 times on Go. At 50 requests per second the same change only halved the latency.
- **Octane held more than PHP-FPM where a request is cheap, and the same where it is not.** A ping: 1,600 against 800. A single query: 800† against 400. Eager loading and the in-memory average: 100 each.
- **The ping ceiling for Rust and Go is not theirs.** Both passed 9,600 requests per second with CPU to spare, Rust at about a third of its CPU and Go at about two thirds. The load generator gave out first.
- **PHP-FPM gets slower, not just full, when overloaded.** It held 100 requests per second on the in-memory average. Offered 200, it completed 47, against 72 for Octane (*step log*). It was also the only target to fail requests under overload, up to 12.5% of them in one step.

## Where the numbers come from

Every figure in the two tables comes from a run file in the repository, written by the harness and reviewed like code. Each table lists its source, commit, versions and limits. Only two sources are accepted: the project's local R&D machine, which produced both runs above, and its CircleCI pipeline, which has not published a run yet. [About](/about#how-the-data-is-controlled) has the rules.
