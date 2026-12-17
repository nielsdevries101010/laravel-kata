---
title: Benchmark findings
description: What building a fair Laravel PHP, Rust and Go benchmark turned up, from how each framework talks to MySQL to why PHP has no cheap fan-out.
---

# Findings

Building the benchmark turned up things that change how the numbers should be read. Each one changes what a fair comparison looks like.

All of this is for Laravel 13 on PHP 8.5, Laravel Rust 0.3.0 and Laravel Go v0.3.0. Both new frameworks are betas and move fast, so expect some of it to change. Figures on this page that are not in a published run are marked as hand measurements.

## Each target talks to MySQL differently {#mysql-protocol}

We counted the statements MySQL received for one warm N+1 request: one query for 100 users, then one count query per user. This is a hand measurement, read from MySQL's own counters.

| Target | Prepares | Executes | Closes |
| --- | --- | --- | --- |
| PHP, both targets | 202 | 101 | 101 |
| Laravel Rust | 0 | 101 | 0 |
| Laravel Go | 202 | 101 | 101 |

- **Laravel PHP and Laravel Go** prepare, execute and close every statement, and MySQL prepares each one a second time.
- **Laravel Rust** prepares statements on the server and caches them per connection. Once warm, each query is one round trip.

The second prepare has a specific cause. Laravel migrations create ids as `bigint unsigned`. PHP and Go both send an integer as a signed value, and MySQL prepares a statement again when the type it is given differs from the type it expected. In an isolated test with Go's driver, sending `uint64` avoided it.

PHP can sidestep all of this by emulating prepared statements in the client, which makes each query one round trip. Many applications do. It is not Laravel's default, so the PHP targets here do not.

The naive N+1 is where it shows. Its 101 queries took Rust 5.1 ms, Go 6.3 ms and PHP about 9 ms at 50 requests per second.

## PHP has no cheap fan-out inside a request {#php-fan-out}

The concurrency workload runs ten tasks that each wait one millisecond.

- In Rust and Go the optimised variant uses the framework's task helper and finishes in a few milliseconds.
- In PHP, Laravel's `fork` concurrency driver only works on the command line. Inside a web request the choice is the `process` driver, which starts one PHP process per task.

Ten tasks took about 1.6 seconds through the `process` driver, against about 35 milliseconds run one after another. In an earlier run at a fixed 2 requests per second the PHP-FPM target used up its 1 GiB, was killed for it, and completed no requests.

The harness therefore measures this workload with one client sending requests back to back.

The 35 milliseconds is itself a property of these containers. A one-millisecond sleep took about three, on every target. This is Docker Desktop on a laptop and needs measuring again on Linux.

## Laravel Rust and Laravel Go have no lazy loading

Reading a relationship that was not loaded panics in Laravel Rust and returns nothing in Laravel Go. The accidental N+1, where a loop touches a relationship nobody loaded, cannot happen. The kata's naive variant is an explicit count query per row in PHP too, and that is what both ports do.

## Some naive code has no slow path in a compiled language

`Php.nativeSum` compares a hand-written loop with a built-in function. In PHP that is interpreted code against C.

- In Rust both variants compile to the same thing. The port needed `black_box` to stop the compiler replacing the whole sum with a formula.
- Go has no built-in sum for a slice. Its optimised variant adds the numbers up without building the slice.

For workloads like this the gap between naive and optimised is a PHP result, not a universal one.

## Latency at a fixed rate hides how much work a request is {#waiting-and-work}

::: info Figures from the previous setup
The numbers in this section come from the runs made before the benchmark got its own database. The point stands; the figures will be replaced when the new ramp is in.
:::

At 50 requests per second, eager loading took PHP about 10 ms and Rust about 5.5 ms. That looks like a factor of two. On the throughput ramp PHP held 100 requests per second and Rust held 1,200. Those are steps on a ladder, so the real gap is somewhere between 6 and 16 times.

Both figures are right. Response time is waiting plus work. Waiting for the database costs the target nothing, so many requests can wait at once. Work needs the CPU, and each target has one. PHP's 10 ms was mostly its own work: it was using about three quarters of its CPU at 100 requests per second and was full before 200. Most of Rust's 5.5 ms was waiting.

A latency table cannot tell the two apart. That is why the site reports both kinds of run.

## Laravel Rust prepares a new statement for every offset {#offset-statements}

Laravel Rust writes `LIMIT` and `OFFSET` into the SQL text as numbers, so each page of an offset walk is a different statement to MySQL. After walking 100 pages one connection held 100 prepared statements, 86 of them offset pages that ran once each. Paging by the last id seen used one statement, run 100 times. This is a hand measurement from one observation.

Laravel Go and Laravel PHP write the numbers into the text too. Neither keeps statements between queries, so nothing follows from it there.

## A write is not the same number of statements everywhere {#writes}

Counted from MySQL's log for one warm request on each target. These are hand measurements.

| Operation | Laravel PHP | Laravel Rust | Laravel Go |
| --- | --- | --- | --- |
| Create one model | 1: the insert | 2: the insert, then a select of the new row | 2: the same |
| Update one model | 1: the update | 1: the update | 2: the update, then a select of the changed column |
| Insert many rows at once | 1 | 1 | 3: the insert inside its own transaction |
| Count a relationship for each row | 1, with a subquery per row | 2: the rows, then one grouped count | 2: the same |

MySQL cannot return a row from an insert, so Laravel Rust and Laravel Go read it back to fill in the model. Eloquent does not.

## Laravel Rust stops a handler when the client hangs up {#dropped-handlers}

The write workloads clean up after themselves: a request deletes the rows it wrote. In the first Rust port, ten requests abandoned by the client left 98 rows behind. Laravel Rust stops running a handler at whatever point it has reached when the connection closes, so the cleanup never ran.

Laravel Go cancels the request's context and lets the handler decide. PHP runs the request to the end. The Rust port now does its writes in a spawned task, and 120 abandoned requests left nothing behind.

## A scratch table deadlocked until its key changed {#scratch-table}

This one is MySQL, not a framework, and it hit all four targets alike. The first scratch table had an auto-increment primary key and a separate unique key on the request's own id. Under 10 concurrent requests, upserts failed with deadlocks on every target, and a cleanup `DELETE` for 10 rows held 173 row locks.

Making the request's id the leading part of the primary key removed both. Concurrent requests then touch separate parts of the table.

## What a fair PHP baseline needed

Four things were quietly penalising PHP before they were fixed.

| Issue | Effect | Fix |
| --- | --- | --- |
| The development image loads Xdebug | Every PHP timing carried its overhead | Separate production images without it |
| `artisan serve` | One process serving all requests | PHP-FPM behind nginx, and Octane on FrankenPHP |
| API rate limiter | 429 responses after 60 requests a minute | The benchmark route is exempt |
| A guard in the kata base class | Two extra `COUNT(*)` queries per request | The benchmark endpoint skips it |

## What is not equal, and what is not a default {#not-equal}

No target runs entirely on its framework's defaults.

- **Connections.** Rust and Go hold up to 20 connections, raised from their default of 10 to match PHP-FPM, which holds one per worker process, so 20. Octane holds one per worker, so 4.
- **Workers.** PHP-FPM runs a fixed pool of 20 processes. Octane runs 4 workers and replaces each after 500 requests, its default. Rust and Go are held to one worker thread to match the one-CPU limit.
- **Compression.** Octane's server compresses responses by default. That is switched off, and every request asks for an uncompressed response.
- **Builds.** Rust is built with its starter's release settings. Go is built with the flags Laravel's own benchmark app uses.

## Framework notes from porting

| Area | Laravel Rust 0.3.0 | Laravel Go v0.3.0 |
| --- | --- | --- |
| Invalid query string | Answers 400 where Laravel PHP answers 422 | Answers 400 where Laravel PHP answers 422 |
| Decimal rounding | Rounds half to even | Rounds half away from zero |
| ORM aggregates | `avg` only returns a float | Need an explicit result type |
| Columns selected | Named columns, never `SELECT *` | Named columns, never `SELECT *` |
| Part of a model | A model query always reads every column. A narrower read is a table query | The same |
| Paging without an order | Fails when it runs, not when it compiles | Fails when it runs |
| Counting a relationship | Works as documented | Needs an extra tagged field on the model |
| Nested validation | The nested type must also be deserialisable, which the docs do not say | Worked as documented |
| Task helper | The documented closure form did not compile once it captured a variable | Worked as documented |
| Helpers missing | md5 | Collections, string reverse, slice sum |
| Allowed hosts | Enforced in production | Enforced in production |

Laravel's own benchmark apps pin 0.1 releases of both frameworks. Both ports here were moved to 0.3.0 by hand.
