---
title: Benchmark method
description: How the benchmark works. One HTTP contract, an equivalence gate, four targets under the same limits, and an open load model.
---

# Method

Every workload is an HTTP endpoint. Each target has to return the right answer before it is timed, and all four run under the same limits. This page says how, and where the setup falls short.

## One contract

Every workload is one HTTP endpoint with the same shape on every target:

```
GET /api/bench/{workload}/{variant}?n={1..1000}
200 {"output": ...}
```

- `workload` names the task, for example `Eloquent.eagerLoading`.
- `variant` is `a` for the naive variant or `b` for the optimised one.
- `n` is the input size: how many rows, items or tasks the workload handles. Two workloads ignore it, the ping and `Sample.calculatePi`. Each results table lists the `n` it used.

Outputs are language-neutral. Decimals are strings with exactly six decimals, whole numbers are integers, strings are returned as they are.

## The equivalence gate

A spec file lists every workload, the allowed values of `n` and the expected output for each. The expected outputs come from the PHP implementation, which calls the original kata classes.

Before any timing, each target is asked for every workload, variant and `n`. If an output differs from the spec, that workload is skipped on that target and the other targets are still timed. No number is reported for a wrong answer.

Write workloads use one scratch table. A request writes rows under an id of its own, reads its result back and deletes them, so concurrent requests never see each other's rows. The gate fails if a pass leaves a row behind.

## Four targets

| Target | What it is |
| --- | --- |
| `php-fpm` | PHP 8.5, nginx, 20 FPM workers, opcache on, no Xdebug |
| `php-octane` | Laravel Octane on FrankenPHP in worker mode, 4 workers |
| `rust` | Laravel Rust, release build with the starter's settings |
| `go` | Laravel Go, built with the flags Laravel's own benchmark app uses |

All four:

- are limited to one CPU and 1 GiB of memory;
- run in production mode with debug off;
- read the same MySQL 8.4 database, with row counts and exchange rates that are identical on every reseed;
- have their framework version pinned in a lock file.

Rust and Go are told to use one worker thread, to match the CPU limit. No target runs entirely on its framework's defaults. [Findings](/findings#not-equal) lists every setting that differs.

The database is a MySQL 8.4 of the benchmark's own, on its default settings and with no CPU limit. A Redis beside it is the cache store for every target.

## Load

Load comes from k6 using an open model: requests arrive at a fixed rate whether or not earlier ones have finished. A slow target cannot hide its latency by slowing the load generator down. The model is open up to 500 requests in flight. Beyond that k6 drops new arrivals, and the ramp counts those as the target not keeping up.

A latency run offers each cell 50 requests per second for 8 seconds, three times, and reports the median pass. There is no separate warm-up: the gate's requests come first.

Two workloads are the exception and use a single client sending requests back to back: the fan-out, which PHP-FPM cannot survive at a fixed rate ([findings](/findings#php-fan-out)), and the walk through a whole table, which is too heavy to offer fifty times a second.

Responses are requested uncompressed, because some servers compress by default.

## Throughput ramp

A fixed rate shows how long one request takes. The ramp shows how many requests per second a target can take.

- Each cell is offered a ladder of rates, from 10 to 12,800 requests per second, for five seconds each.
- A step is **sustained** when no request failed and at least 95% of the offered rate came back. Latency is not part of the test: a target can sustain a step while answering slowly.
- The ramp for a cell stops at the first step that is not sustained. The figure reported is the last step that was, so the real ceiling lies between that step and the next one.
- The target's CPU is sampled once, in the middle of every step. If a target stops keeping up while that sample is below 80% of its one CPU, something else gave out first: the database, a pool of connections or workers, or the load generator. Those cells are marked `†`.
- A cell marked `≥` held the top step, so its ceiling is above what the ramp offered.

The one-client workloads are left out, because a ramp is a fixed arrival rate.

## What gets recorded

Each run stores, beside the timings:

- the commit checked out when the run started, and whether the tree was clean;
- framework and toolchain versions;
- the limits and load settings;
- the source, and a generic description of the host.

## Limits to keep in mind

- **Local runs are relative.** Docker Desktop on a laptop adds noise, and the load generator and the database share the machine with the targets.
- **Latency depends on the rate.** These targets answer faster when busier, so a latency figure holds for the rate it was measured at and no other.
- **The dataset is small.** For some workloads the database round trip dominates.
- **The frameworks are betas.** A number describes one version, not the framework.
- **Not all defaults.** Pool sizes and worker threads are set by this project, not left at each framework's default.
- **The load generator's version is not pinned or recorded yet.**

## Run it yourself

```sh
npm run restart                                          # dev stack, migrated and seeded
docker compose -f bench/compose.db.yml up -d             # the benchmark's own MySQL and Redis
./bench/seed.sh                                          # the benchmark database
docker compose -f bench/compose.php.yml up -d --build
docker compose -f bench/compose.rust.yml up -d --build
docker compose -f bench/compose.go.yml up -d --build
./bench/run.sh 50 8s 3                                   # gate, then 50 req/s for 8 s per cell, three passes
./bench/run.sh ramp 5s 3                                 # throughput ramp, 5 s per step, three passes
```
