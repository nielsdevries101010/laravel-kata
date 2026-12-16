---
title: Results
description: Published benchmark runs for Laravel PHP, Laravel Rust and Laravel Go, each with its source, commit, versions and limits.
---

# Results

::: warning No results yet, only smoke runs
A smoke run shows the harness works across every workload and target. It comes from a laptop, so it is not fit to quote. The first publishable result needs a quiet host and a throughput ramp. See the [roadmap](/roadmap).
:::

## Latest run

<RunResults />

## How to read the table

- Each workload has two rows: **a** is the naive solution and **b** is the optimised one.
- The load used for each row is listed under the table.
- Each cell is the median response time in milliseconds for that target. The lowest value in a row is highlighted.
- When a run has several passes, the cell shows the median pass. The small `±` figure is half the gap between the fastest and slowest pass, as a percentage. Two cells closer together than their `±` are not distinguishable.
- Every cell passed the equivalence gate first. The target returned exactly the expected output for that workload.
- Most workloads run at a fixed arrival rate. `Concurrent.sequentialVsProcess` runs with one client sending requests back to back, because PHP cannot survive it at a fixed rate. [Findings](/findings#php-has-no-cheap-fan-out-inside-a-request) explains why.

## What this run suggests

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
