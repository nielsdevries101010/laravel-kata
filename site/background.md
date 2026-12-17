---
title: Laravel Rust and Laravel Go, and who has measured them
description: What Laravel Rust and Laravel Go are, what has already been measured, and what this project adds.
---

# Background

Why this benchmark exists: two new frameworks, the measurements others have already published, and what is left to add.

## Two new frameworks

In December 2026 Laravel released beta frameworks for two more languages.

| | Laravel Rust | Laravel Go |
| --- | --- | --- |
| Announced | 1 December 2026 | 2 December 2026 |
| Version used here | 0.3.0 | v0.3.0 |
| Built on | Axum and Tokio | Go's `net/http` |
| Databases | PostgreSQL, MySQL, SQLite | PostgreSQL, MySQL, SQLite |
| Source | [laravel/rust-framework](https://github.com/laravel/rust-framework) | [laravel/go-framework](https://github.com/laravel/go-framework) |
| Site | [laravel.com/rust](https://laravel.com/rust) | [laravel.com/go](https://laravel.com/go) |

Both keep the shape of a Laravel application: routes, models, migrations, queues. Both are written for their own language, not as bindings to PHP.

## What has already been measured

Several benchmarks appeared within days. These are their published figures, in requests per second. We have not rerun them, and all but the last used 0.1 releases of the new frameworks.

| Source | Setup | Headline |
| --- | --- | --- |
| [Laravel](https://laravel.com/blog/laravel-rust-benchmark) | Laravel Cloud, MySQL, 80% list and 20% detail reads, ramp to 2,000 | Best 10 seconds without a failure: Rust 1,774, Go 1,294, PHP 97 |
| [Fajar Hidayat](https://dev.to/fajarhide/laravel-php-vs-laravel-go-vs-laravel-rust-i-ran-laravels-own-benchmark-on-one-core-each-3mf) | Laravel's benchmark app, one core each, PHP on Octane with FrankenPHP | Rust 1,825, Go 1,500, PHP 86 |
| [Roberto Gallea](https://robertogallea.com/posts/development/laravel-for-rust-and-go-first-look) | Four workloads on a server-rendered app, one CPU, 10 connections | Home page: Rust 4,531, Go 3,048, Octane 128, PHP-FPM 108 tuned and 80 as deployed |
| [Rapira](https://rapira.rs/blog/laravel-rust-benchmark/), a PHP runtime vendor | Laravel's read mix, one CPU, ramps to 2,000 and 5,000, no Laravel Go | Symfony on Swoole tied Laravel Rust at 2,000 and passed it on the higher ramp, 3,430 against 2,638, with different query code |
| [Yuichi Okada](https://dev.to/yichokd/laravel-rust-vs-laravel-go-vs-laravel-php-8-real-world-benchmarks-100k-rows-j8) | 17 tests from ping to queues and CSV export, four PHP servers, releases 0.1 to 0.3 | Winners change with the workload and the release. On a deep `OFFSET` page all three fell to 21 to 24 |

The first four measure one small read-heavy application. Okada's is much broader: it covers three releases of each framework and includes several naive against optimised cases.

## What this project adds

- **A naive and an optimised variant of every workload.** Each row shows what the fix is worth on each target, and whether the gap between targets survives bad code.
- **An equivalence gate.** A target has to return the reference answer for a workload before it is timed on it.
- **Two kinds of load.** Latency at a fixed rate and a ramp to the highest rate a target holds, because [they tell different stories](/findings#waiting-and-work).
- **A paper trail.** Every figure in a results table comes from a run file that names its source, commit, versions and limits.

Like Gallea's and Okada's work, it runs PHP-FPM and Octane side by side. Rerunning the same workloads on each new release is planned, not done.
