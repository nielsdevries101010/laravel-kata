---
title: Method
description: How the benchmark works. One HTTP contract, an equivalence gate, four targets under the same limits, and an open load model.
---

# Method

## One contract

Every workload is one HTTP endpoint with the same shape in every runtime:

```
GET /api/bench/{workload}/{variant}?n={1..1000}
200 {"output": ...}
```

- `workload` names the task, for example `Eloquent.eagerLoading`.
- `variant` is `a` for the naive solution or `b` for the optimised one.
- `n` is the input size.

Outputs are language-neutral. Decimals are strings with exactly six decimals, whole numbers are integers, strings are returned as they are.

## The equivalence gate

A spec file lists every workload, the allowed values of `n` and the expected output for each. The expected outputs come from the PHP implementation, which calls the original kata classes.

Before any timing, each target is asked for every workload, variant and `n`. If an output differs from the spec, that workload is skipped on that target. No number is reported for a wrong answer.

## Four targets

| Target | What it is |
| --- | --- |
| `php-fpm` | PHP 8.5, nginx, 20 FPM workers, opcache on, no Xdebug |
| `php-octane` | Laravel Octane on FrankenPHP in worker mode, 4 workers |
| `rust` | Laravel Rust, release build with the starter's settings |
| `go` | Laravel Go, with its default database behaviour |

All four:

- are limited to one CPU and 1 GiB of memory;
- run in production mode with debug off;
- read the same MySQL 8.4 database, seeded once from a pinned snapshot so the data is identical on every reseed;
- have their framework version pinned in a lock file.

Rust and Go are told to use one worker thread, to match the CPU limit.

## Load

Load comes from k6 using an open model: requests arrive at a fixed rate whether or not earlier ones have finished. A slow target cannot hide its latency by slowing the load generator down.

One workload is the exception and uses a single client sending requests back to back. [Findings](/findings#php-has-no-cheap-fan-out-inside-a-request) explains why.

Responses are requested uncompressed, because some servers compress by default.

## Throughput ramp

A fixed rate shows how long one request takes. The ramp shows how many requests per second a target can take.

- Each cell is offered a ladder of rates, from 10 to 12,800 requests per second, for five seconds each.
- A step is **sustained** when no request failed and at least 95% of the offered rate came back.
- The ramp for a cell stops at the first step that is not sustained. The figure reported is the last step that was, so the real ceiling lies between that step and the next one.
- The target's CPU is sampled during every step. If a target stops keeping up while it still has CPU to spare, something else gave out first: the database, a connection pool or the load generator. Those cells are marked `†`.
- A cell marked `≥` held the top step, so its ceiling is above what the ramp offered.

The one-client workload is left out, because a ramp is a fixed arrival rate.

## What gets recorded

Each run stores, beside the timings:

- the commit it was built from, and whether the tree was clean;
- framework and toolchain versions;
- the limits and load settings;
- the source, and a generic description of the host.

## Limits to keep in mind

- **Local runs are relative.** Docker Desktop on a laptop adds noise, and the load generator shares the machine.
- **The dataset is small.** For some workloads the database round trip dominates.
- **The frameworks are betas.** A number describes one version, not the framework.
- **Out of the box.** Each framework runs with its default database behaviour unless a page says otherwise.

## Run it yourself

```sh
npm run restart                                          # dev stack, migrated and seeded
./bench/seed.sh                                          # the pinned benchmark database
docker compose -f bench/compose.php.yml up -d --build
docker compose -f bench/compose.rust.yml up -d --build
docker compose -f bench/compose.go.yml up -d --build
./bench/run.sh 50 8s 3                                   # gate, then 50 req/s for 8 s per cell, three passes
./bench/run.sh ramp 5s 3                                 # throughput ramp, 5 s per step, three passes
```
