---
title: Benchmark roadmap
description: What is built, what comes next and what is not planned for this benchmark of Laravel PHP, Laravel Rust and Laravel Go, including what a publishable result still needs.
---

# Roadmap

The harness works and has produced smoke runs. The next step is a result that is fit to quote.

## Built

- Twenty-seven workloads, each in two variants, on all four targets: reads, writes, a cache and validation.
- An equivalence gate. All four targets pass it for every workload, and it fails if a write workload leaves a row behind.
- A k6 harness that gates, then measures, then records what produced the numbers.
- Repeated passes per cell, reported as the median with the spread between passes.
- A throughput ramp: the highest rate each target sustains, with the target's CPU recorded. Four workloads so far, on the previous setup.
- A MySQL and a Redis of the benchmark's own, apart from the development stack.
- Production PHP images: PHP-FPM behind nginx, and Octane on FrankenPHP, both on Laravel's default prepared statements.
- This site, built only from runs with a known source.
- A [simulator](/simulator): a mock app whose response times follow a model fed by the published runs.
- Targets that stay close to how each framework ships. [Findings](/findings#not-equal) lists what is not a default.

## Next

1. **A new ramp on the current setup**, over fourteen workloads, with the database's CPU recorded beside the target's. The simulator's capacity model waits for it.
2. **A publishable result.** A quiet host, with the database and the load generator off the machine the targets run on. On a laptop both compete with the targets, and the load generator runs out before Rust and Go do on a ping.
3. **Cost above a ping.** Report each workload net of what an empty request takes on that target at the same rate.
4. **Larger inputs** for the four workloads whose variants do not separate yet.
5. **Publish the per-step log of each ramp**, and pin and record the load generator's version.
6. **Queues**, and a cache in front of something more expensive than a lookup by id.

## Later

- Rerun on each Laravel Rust and Laravel Go release and show the change.
- PostgreSQL, which both new frameworks use by default.
- More PHP application servers, such as Swoole and RoadRunner.

## Not planned

- A single overall score. The point is where each target is fast and where it is not.
