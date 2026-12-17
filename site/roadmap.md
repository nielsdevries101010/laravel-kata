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
- A throughput ramp: the highest rate each target sustains, with the target's CPU recorded at the point it stops keeping up. Four workloads so far.
- Production PHP images: PHP-FPM behind nginx, and Octane on FrankenPHP.
- This site, built only from runs with a known source.
- Every target runs as its framework ships it. Laravel Go keeps its default database behaviour, and Laravel Rust is built with the starter's settings.

## Next

1. **A publishable result.** A quiet host, with the database and the load generator off the machine the targets run on. On a laptop both compete with the targets, and the load generator runs out before Rust and Go do on a ping.
2. **The ramp for the other seven workloads**, with the database's CPU recorded beside the target's.
3. **Cost above the ping floor.** Report each workload net of what an empty request costs on that target.
4. **Writes and upserts.**

## Later

- Rerun on each Laravel Rust and Laravel Go release and show the change.
- PostgreSQL, which both new frameworks use by default.
- More PHP runtimes, such as Swoole and RoadRunner.

## Not planned

- A single overall score. The point is where each runtime is fast and where it is not.
