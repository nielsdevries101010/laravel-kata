---
title: Workloads
description: The twelve workloads, each with a naive and an optimised variant, ported from PHP to Laravel Rust and Laravel Go.
---

# Workloads

Twelve workloads, each in two variants. They come from Laravel Kata, a collection of paired code challenges: the code people write first, and the code they should have written.

| Workload | Kind | a, naive | b, optimised |
| --- | --- | --- | --- |
| `Bench.ping` | Baseline | Static JSON | Same |
| `MySql.orVersusIn` | Raw SQL | Chain of `OR` | `IN` list |
| `MySql.orVersusInAggregate` | Raw SQL | Chain of `OR`, one average | `IN` list, one average |
| `Eloquent.eagerLoading` | ORM | One query per row (N+1) | Eager load |
| `Eloquent.getCollectionAverage` | ORM | Load every row, average in memory | `AVG` in SQL |
| `Eloquent.getCollectionCount` | ORM | Load every row, count in memory | `COUNT` in SQL |
| `Eloquent.getCollectionUnique` | ORM | Load every row, de-duplicate in memory | `DISTINCT` in SQL |
| `Eloquent.getMaxVersusOrder` | ORM | Sort, take the first row | `MAX` in SQL |
| `Php.nativeSum` | CPU | Hand-written loop | Built-in sum |
| `Sample.calculatePi` | CPU | Series of 100,000 terms | The constant |
| `Sample.memoryAllocation` | Memory | Three passes, three lists | One pass |
| `Concurrent.sequentialVsProcess` | Concurrency | Tasks one after another | Tasks fanned out |

`Bench.ping` does no work. It measures what a request costs in each target, which is the floor under every other number.

## Not ported

Some kata challenges are about PHP style, not portable work, and stay PHP-only: model mutators against services, clean-code refactors, and script-level caching. Code metrics such as line count and static-analysis findings also stay in the PHP kata runner, because they have no fair equivalent across languages.

## Next

Writes and upserts. They need a table per request so that concurrent requests cannot affect each other's output.
