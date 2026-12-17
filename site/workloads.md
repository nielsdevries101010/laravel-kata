---
title: Benchmark workloads
description: The twenty-seven benchmark workloads, each with a naive and an optimised variant, ported from PHP to Laravel Rust and Laravel Go.
---

# Workloads

Twenty-seven workloads, each in two variants: **a** is the naive one, the code people write first, and **b** is the optimised one, the code they should have written. Both must return the same output.

They live in Laravel Kata, a collection of paired PHP code challenges; the ping is the one exception. A workload's name is its kata class and method. Each takes an input size `n`, from 1 to 1,000, which sets how many rows, items or tasks it handles.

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
| `Eloquent.selectColumns` | ORM | Load whole rows | Read the two columns used |
| `Eloquent.chunkVersusChunkById` | ORM | Page through rows by offset | Page by the last id seen |
| `Eloquent.findVersusFindMany` | ORM | One lookup per id | One query for all ids |
| `Eloquent.groupByVersusLoop` | ORM | One query per figure per group | One `GROUP BY` |
| `Eloquent.modelsVersusToBase` | ORM | Build models, then map them to a list | Read plain rows |
| `Eloquent.withCount` | ORM | Load every related row, count in memory | Count in SQL |
| `Eloquent.nestedEagerLoading` | ORM | Two queries per row, two levels deep | Eager load both levels |
| `Eloquent.getCollectionRelatedCount` | ORM | Load every user, filter in memory | Filter and count in SQL |
| `Write.insertRowsVersusBulk` | Write | One insert per row | One insert for all rows |
| `Write.transactionAroundLoop` | Write | One insert per row, each its own commit | The same loop in one transaction |
| `Write.upsert` | Write | Look each row up, then insert or update | One upsert |
| `Write.updateRowsVersusMass` | Write | Load the models, save each | One update |
| `Cache.remember` | Cache | Query on every lookup | Read through a Redis cache |
| `Laravel.validation` | Framework | One validator per item | One validator with nested rules |
| `Php.nativeSum` | CPU | Hand-written loop | Built-in sum |
| `Php.inArrayVersusIsset` | CPU | Scan a list for every lookup | Look up in a hash set |
| `Sample.calculatePi` | CPU | Series of 100,000 terms | The constant |
| `Sample.memoryAllocation` | Memory | Two passes, three lists | One pass, two lists |
| `Concurrent.sequentialVsProcess` | Concurrency | Tasks one after another | Tasks fanned out |

`Bench.ping` does no work and its two variants are the same. It shows what an empty request takes on each target at a given rate. That time changes with the rate, so it is a reference for other rows at the same rate, not a fixed cost.

## Not ported

Some kata challenges are about PHP style, not portable work, and stay PHP-only: model mutators against services, clean-code refactors, and script-level caching. A few portable ones have simply not been ported yet. Code metrics such as line count and static-analysis findings also stay in the PHP kata runner, because they have no fair equivalent across languages.

## The data

All workloads use one MySQL database: 1,000 users, 10,000 blogs and 1,464 exchange rates. Row counts, ids and exchange rates are the same on every reseed. Names and text are random, so no workload's output depends on them.

The write workloads use one scratch table. A request writes rows under an id of its own, reads its result back and deletes them, so the table is empty again when the request ends.

## Next

Queues, and a cache in front of something more expensive than a single lookup. Paging through a cursor needs a request that depends on the one before it, which the contract does not allow yet.
