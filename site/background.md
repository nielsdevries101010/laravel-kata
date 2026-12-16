---
title: Background
description: What Laravel Rust and Laravel Go are, what has already been measured, and what this project adds.
---

# Background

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

Several benchmarks appeared within days. These are their published figures. We have not rerun them.

| Source | Setup | Headline |
| --- | --- | --- |
| [Laravel](https://laravel.com/blog/laravel-rust-benchmark) | Laravel Cloud, 1 vCPU, MySQL, 80% list and 20% detail reads, PHP on Octane with FrankenPHP | Peak requests per second: Rust 1,774, Go 1,294, PHP 97 |
| [Fajar Hidayat](https://dev.to/fajarhide/laravel-php-vs-laravel-go-vs-laravel-rust-i-ran-laravels-own-benchmark-on-one-core-each-3mf) | Laravel's benchmark, one core each | Rust 1,825, Go 1,500, PHP 86 |
| [Roberto Gallea](https://robertogallea.com/posts/development/laravel-for-rust-and-go-first-look) | One CPU, home page | Rust 4,531, Go 3,048, Octane 128, FPM 108 |
| [Rapira](https://rapira.rs/blog/laravel-rust-benchmark/) | One vCPU, ramp to 2,000 requests per second | Symfony on Swoole matched Laravel Rust |

They measure the same thing: one well-written read endpoint under load.

## What this project adds

- **Naive against optimised code on the same task.** How much does bad code cost in each runtime? Does optimised PHP beat naive Rust or Go?
- **More than one kind of work.** Raw SQL, ORM, CPU, memory and concurrency.
- **Both common PHP setups side by side.** PHP-FPM and Octane.
- **A correctness gate.** Every runtime has to return the same answer before it is timed.
- **Tracking over releases.** Both frameworks are changing quickly, so the same workloads will be rerun as they do.
