---
title: Findings
description: What building a fair Laravel PHP, Rust and Go benchmark turned up, from how each framework talks to MySQL to why PHP has no cheap fan-out.
---

# Findings

Building the benchmark turned up things that matter more than the first numbers. Each one changes what a fair comparison looks like.

All of this is for Laravel 13 on PHP 8.5, Laravel Rust 0.3.0 and Laravel Go v0.3.0. Both new frameworks are betas and move fast, so expect some of it to change.

## Each target talks to MySQL differently

We counted the statements MySQL received for one warm N+1 request: one query for 100 users, then one count query per user.

| Target | Prepares | Executes | Closes | What happens |
| --- | --- | --- | --- | --- |
| PHP, both targets | 0 | 0 | 0 | Prepared statements are emulated in the client, as this app configures PDO. One round trip per query. |
| Laravel Rust | 0 | 101 | 0 | Server-side statements, cached per connection. One round trip per query once warm. |
| Laravel Go | 202 | 101 | 101 | Every statement is prepared, executed and closed, and MySQL prepares each one a second time. |

The second prepare in Go has a specific cause. Laravel PHP migrations create ids as `bigint unsigned`. Laravel Go's documented convention is `ID int64`, which is sent as a signed value, and MySQL re-prepares a statement when the type it is given differs from the type it expected. In an isolated test with the same driver, sending `uint64` avoided it.

So a Laravel Go app on a database that Laravel PHP migrated pays this cost by default. It is the most likely reason the naive N+1 was slowest in Go in the first run.

## PHP has no cheap fan-out inside a request

The concurrency workload runs ten tasks that each wait one millisecond.

- In Rust and Go the optimised variant uses the framework's task helper and finishes in a few milliseconds.
- In PHP, Laravel's `fork` concurrency driver only works on the command line. Inside a web request the choice is the `process` driver, which starts one PHP process per task.

Ten tasks took about 1.6 seconds through the `process` driver, against about 35 milliseconds run one after another. At a fixed 2 requests per second the PHP-FPM target used up its 1 GiB, was killed for it, and completed no requests.

The harness therefore measures this workload with one client sending requests back to back.

## Laravel Rust and Laravel Go have no lazy loading

Reading a relationship that was not loaded panics in Laravel Rust and returns nothing in Laravel Go. The classic N+1 cannot happen by accident. To port the naive variant we had to write the query per row on purpose.

## Some naive code has no slow path in a compiled language

`Php.nativeSum` compares a hand-written loop with a built-in function. In PHP that is interpreted code against C.

- In Rust both variants compile to the same thing. The port needed `black_box` to stop the compiler replacing the whole sum with a formula.
- Go has no built-in sum for a slice, so there is no faster variant to write.

For workloads like this the gap between naive and optimised is a PHP result, not a universal one.

## Latency at a light load hides how much work a request is

At 50 requests per second, eager loading took PHP about 10 ms and Rust about 5.5 ms. That looks like a factor of two. On the throughput ramp PHP held 100 requests per second and Rust held 1,200.

Both figures are right. Response time is waiting plus work. Waiting for the database costs the target nothing, so many requests can wait at once. Work needs the CPU, and each target has one. PHP's 10 ms was mostly its own work, which is why it filled its CPU at 100 requests per second. Most of Rust's 5.5 ms was waiting.

A latency table cannot tell the two apart. That is why the site reports both kinds of run.

## An N+1 has the database's ceiling, not the runtime's

On the naive N+1, all four targets held 50 requests per second and stopped keeping up between 50 and 60. None of them was short of CPU: Rust was using about a seventh of its one core. MySQL, which has no limit in this setup, was using six to seven of the machine's eight cores.

Each request sends 101 queries, so 55 requests per second is about 5,500 queries per second. The targets spend the request waiting for a database that is already full. A faster runtime waits just as long.

## What a fair PHP baseline needed

Four things were quietly penalising PHP before they were fixed.

| Issue | Effect | Fix |
| --- | --- | --- |
| The development image loads Xdebug | Every PHP timing carried its overhead | Separate production images without it |
| `artisan serve` | One process serving all requests | PHP-FPM behind nginx, and Octane on FrankenPHP |
| API rate limiter | 429 responses after 60 requests a minute | The benchmark route is exempt |
| A guard in the kata base class | Two extra `COUNT(*)` queries per request | The benchmark endpoint skips it |

## What cannot be made equal

- **Connection pools.** Rust and Go hold up to 20 connections. PHP-FPM holds one per worker process, so 20. Octane holds one per worker, so 4.
- **Timer resolution.** A one-millisecond sleep took about three in these containers, in both Rust and Go. This is Docker Desktop on a laptop and needs measuring again on Linux.

## Framework notes from porting

| Area | Laravel Rust 0.3.0 | Laravel Go v0.3.0 |
| --- | --- | --- |
| Invalid query string | Answers 400 where Laravel PHP answers 422 | Answers 400 where Laravel PHP answers 422 |
| Decimal rounding | Rounds half to even | Rounds half away from zero |
| ORM aggregates | `avg` only returns a float | Need an explicit result type |
| Columns selected | Named columns, never `SELECT *` | Named columns, never `SELECT *` |
| Task helper | The documented closure form did not compile once it captured a variable | Worked as documented |
| Helpers missing | md5 | Collections, string reverse, slice sum |
| Allowed hosts | Enforced in production | Enforced in production |

Laravel's own benchmark apps pin 0.1 releases of both frameworks. Both ports here were moved to 0.3.0 by hand.
