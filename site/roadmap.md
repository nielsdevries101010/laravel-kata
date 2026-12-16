---
title: Roadmap
description: What is built, what comes next and what is still open for the Laravel PHP, Rust and Go benchmark.
---

# Roadmap

## Built

- Twelve workloads, each in two variants, in all four targets.
- An equivalence gate. All four targets pass it for every workload.
- A k6 harness that gates, then measures, then records what produced the numbers.
- Repeated passes per cell, reported as the median with the spread between passes.
- Input sizes raised where the work was hidden under the cost of a request.
- Production PHP images: PHP-FPM behind nginx, and Octane on FrankenPHP.
- This site, built only from runs with a known source.
- Every target runs as its framework ships it. Laravel Go keeps its default database behaviour, and Laravel Rust is built with the starter's settings.

## Next

1. **A publishable result.** A quiet host and a throughput ramp: how many requests per second each target sustains without failures.
2. **Cost above the ping floor.** Report each workload net of what an empty request costs on that target.
3. **Writes and upserts.**

## Later

- Rerun on each Laravel Rust and Laravel Go release and show the change.
- PostgreSQL, which both new frameworks use by default.
- More PHP runtimes, such as Swoole and RoadRunner.

## Not planned

- A single overall score. The point is where each runtime is fast and where it is not.
