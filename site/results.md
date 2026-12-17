---
title: Results
description: Published benchmark runs for Laravel PHP, Laravel Rust and Laravel Go, each with its source, commit, versions and limits.
---

# Results

::: warning No results yet, only smoke runs
A smoke run shows the harness works across every workload and target. It comes from a laptop, so it is not fit to quote. The first publishable result needs a quiet host. See the [roadmap](/roadmap).
:::

There are two kinds of run. A **latency** run offers every target the same light load and reports how long a request takes. A **throughput ramp** raises the load until the target stops keeping up and reports the highest rate it held.

## Throughput ramp

<RunResults mode="ramp" />

### How to read the ramp

- Each cell is the highest rate, in requests per second, that the target sustained. The highest value in a row is highlighted.
- The rates come from a fixed ladder, listed under the table. A cell showing 800 held 800 and did not hold the next step, so its real ceiling lies somewhere between the two. Two cells one step apart may be close.
- `†` means the target still had CPU to spare at the step where it stopped keeping up. Something else was the limit: the database, a connection pool or the load generator.
- `≥` means the target held the top step, so its ceiling is above what the ramp offered.
- The cell is the median of the passes, and the `±` figure is half the gap between the lowest and highest pass. Most cells landed on the same step in all three.
- The ramp covers four of the twelve workloads so far.

### What the ramp suggests

These are leads to test, not conclusions.

- **A naive N+1 has the same ceiling in every runtime.** All four targets held 50 requests per second and none held 100. Each stopped at 50 to 60 with CPU to spare, while MySQL was using six to seven of the machine's eight cores. Rewriting an N+1 in a faster language did not raise the ceiling, because the ceiling is the database's.
- **Fixing the query is worth more than changing the runtime, and then the runtime shows.** With eager loading PHP held 100 requests per second, Go 800 and Rust 1,200.
- **Latency at a light load understated the gaps.** The latency run puts eager loading at about 10 ms for PHP and 5.5 ms for Rust, a factor of two. The ramp puts their ceilings a factor of twelve apart. See [findings](/findings#latency-at-a-light-load-hides-how-much-work-a-request-is).
- **Moving an average into SQL raised the ceiling four to twelve times.** It only halved the latency. Averaging 1,000 rows in memory against `AVG` in SQL: 100 against 400 on PHP-FPM, 100 against 1,200 on Octane, 1,600 against 9,600 in Rust and 800 against 6,400 in Go.
- **Octane held about twice what PHP-FPM held** on a ping and on a single query, and three times on the SQL average.
- **The ping ceiling for Rust and Go is not theirs.** Both passed 9,600 requests per second with CPU to spare, Rust at about a third of its CPU and Go at about two thirds. The load generator gave out first.
- **PHP-FPM gets slower, not just full, when overloaded.** It held 100 requests per second on the in-memory average. Offered 200, it completed 47.

## Latency at a fixed rate

<RunResults />

### How to read the latency table

- Each workload has two rows: **a** is the naive solution and **b** is the optimised one.
- The load used for each row is listed under the table.
- Each cell is the median response time in milliseconds for that target. The lowest value in a row is highlighted.
- When a run has several passes, the cell shows the median pass. The small `±` figure is half the gap between the fastest and slowest pass, as a percentage. Two cells closer together than their `±` are not distinguishable.
- Every cell passed the equivalence gate first. The target returned exactly the expected output for that workload.
- Most workloads run at a fixed arrival rate. `Concurrent.sequentialVsProcess` runs with one client sending requests back to back, because PHP cannot survive it at a fixed rate. [Findings](/findings#php-has-no-cheap-fan-out-inside-a-request) explains why.

### What the latency run suggests

These are leads to test, not conclusions.

- **The passes agree closely.** Across the 96 cells the middle `±` is 2% and the largest is 12%. An earlier pair of single passes differed by up to 30% per cell, which is why one pass is never published alone.
- **Loading rows to do arithmetic costs about twice the SQL aggregate, in every target.** Averaging 1,000 rows in memory against `AVG` in SQL: 9.3 against 4.9 ms on PHP-FPM, 4.3 against 2.3 ms in Rust, 3.7 against 2.6 ms in Go.
- **The N+1 query is the one place where naive Rust and Go were slower than naive PHP.** The cause is how each framework talks to MySQL, not the language. See [findings](/findings#each-target-talks-to-mysql-differently).
- **Concurrency is the widest gap in either direction.** Fanning out ten small tasks is the fast path in Rust and Go. In PHP it is slower than doing them one after another.
- **An optimised variant does not always pay.** `DISTINCT` in SQL was no faster than de-duplicating in memory on either PHP target (about 9 ms both ways), while it helped Rust and Go.
- **A ping costs PHP about 4 ms and Rust and Go a little over 1 ms.** Take that floor off and some rows change character. `Sample.memoryAllocation` costs PHP about 0.6 ms above its ping, against about 2.6 ms for Rust. PHP's string functions are compiled C, so this row may be measuring those, not the language.

## Where the numbers come from

A number appears here only if it comes from one of two sources:

| Source | Used for |
| --- | --- |
| Local R&D machine | Development and smoke runs. Docker Desktop on a laptop, so only ratios mean anything. |
| CircleCI | Runs made by the pipeline from a known commit. |

Each run is a file in the repository, written by `bench/publish.py` and reviewed like code. The site build fails if a run names any other source or has lost its commit, versions or limits.
