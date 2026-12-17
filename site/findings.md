---
title: Benchmark findings
description: What building a fair Laravel PHP, Rust and Go benchmark turned up, from how each framework talks to MySQL to why PHP has no cheap fan-out.
---

# Findings

Building the benchmark turned up things that change how the numbers should be read. Each one changes what a fair comparison looks like.

All of this is for Laravel 13 on PHP 8.5, Laravel Rust 0.3.0 and Laravel Go v0.3.0. Both new frameworks are betas and move fast, so expect some of it to change. Figures on this page that are not in a published run are marked as hand measurements.

## Each target talks to MySQL differently {#mysql-protocol}

We counted the statements MySQL received for one warm N+1 request: one query for 100 users, then one count query per user. This is a hand measurement.

| Target | Prepares | Executes | Closes |
| --- | --- | --- | --- |
| PHP, both targets | 0 | 0 | 0 |
| Laravel Rust | 0 | 101 | 0 |
| Laravel Go | 202 | 101 | 101 |

- **PHP** emulates prepared statements in the client, so each query is one round trip. This app turns emulation on. It is not Laravel's default, so this row is not Laravel PHP out of the box.
- **Laravel Rust** prepares statements on the server and caches them per connection. Once warm, each query is one round trip.
- **Laravel Go** prepares, executes and closes every statement, and MySQL prepares each one a second time.

The second prepare in Go has a specific cause. Laravel PHP migrations create ids as `bigint unsigned`. Laravel Go's documented convention is `ID int64`, which is sent as a signed value, and MySQL re-prepares a statement when the type it is given differs from the type it expected. In an isolated test with the same driver, sending `uint64` avoided it.

So a Laravel Go app on a database that Laravel PHP migrated pays this cost by default. It is the most likely reason the naive N+1 has been slowest in Go in every latency run so far.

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

At 50 requests per second, eager loading took PHP about 10 ms and Rust about 5.5 ms. That looks like a factor of two. On the throughput ramp PHP held 100 requests per second and Rust held 1,200. Those are steps on a ladder, so the real gap is somewhere between 6 and 16 times.

Both figures are right. Response time is waiting plus work. Waiting for the database costs the target nothing, so many requests can wait at once. Work needs the CPU, and each target has one. PHP's 10 ms was mostly its own work: it was using about three quarters of its CPU at 100 requests per second and was full before 200. Most of Rust's 5.5 ms was waiting.

A latency table cannot tell the two apart. That is why the site reports both kinds of run.

## The naive N+1 was not limited by the runtime {#n-plus-one-ceiling}

On the naive N+1, all four targets held 50 requests per second and none held 100. The ladder has no step between the two. Offered 100, each completed 50 to 60 a second, with median response times over a second. None was short of CPU: Rust was using about a seventh of its one core.

Each request sends 101 queries, so 55 requests per second is about 5,500 queries per second. In a separate hand probe at that load MySQL, which has no CPU limit in this setup, was using six to seven of the machine's eight cores. A faster runtime waits for the database just as long.

Two cautions:

- **Octane has a simpler explanation.** Four workers at 80 ms a request can complete 50 requests per second, which is exactly what it did. Its worker count explains its figure without the database.
- **This MySQL is slower than a production one.** It is the development stack's database, which logs every statement and has the performance schema switched on. How much that costs has not been measured.
- **Each count query reads the whole table.** The kata's schema has no index on `blogs.user_id`, so every one of the 100 count queries scans all 10,000 blogs. With an index the database would do far less work per request, and the limit might then be the target's. This has not been tested.

## Laravel Rust prepares a new statement for every offset {#offset-statements}

Laravel Rust writes `LIMIT` and `OFFSET` into the SQL text as numbers, so each page of an offset walk is a different statement to MySQL. After walking 100 pages one connection held 100 prepared statements, 86 of them offset pages that ran once each. Paging by the last id seen used one statement, run 100 times. This is a hand measurement from one observation.

Laravel Go and Laravel PHP write the numbers into the text too. Neither keeps statements between queries, so nothing follows from it there.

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
- **Prepared statements.** PHP emulates them in the client, as this app configures it. Rust and Go use each framework's default.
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
| Task helper | The documented closure form did not compile once it captured a variable | Worked as documented |
| Helpers missing | md5 | Collections, string reverse, slice sum |
| Allowed hosts | Enforced in production | Enforced in production |

Laravel's own benchmark apps pin 0.1 releases of both frameworks. Both ports here were moved to 0.3.0 by hand.
