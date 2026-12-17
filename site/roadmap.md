---
title: Benchmark roadmap
description: What is built, what comes next and what is not planned for this benchmark of Laravel PHP, Laravel Rust and Laravel Go, including what a publishable result still needs.
---

# Roadmap

The harness works and has produced smoke runs. The next step is a result that is fit to quote.

## Built

- Eighteen workloads, each in two variants, in all four targets. Twelve have been timed.
- An equivalence gate. All four targets pass it for every workload.
- A k6 harness that gates, then measures, then records what produced the numbers.
- Repeated passes per cell, reported as the median with the spread between passes.
- Input sizes raised where the work was hidden under the cost of a request. Three workloads still show no gap between their variants.
- A throughput ramp: the highest rate each target sustains, with the target's CPU recorded at the point it stops keeping up. Four workloads so far.
- Production PHP images: PHP-FPM behind nginx, and Octane on FrankenPHP.
- This site, built only from runs with a known source.
- Targets that stay close to how each framework ships. Laravel Go keeps its default database behaviour and Laravel Rust is built with the starter's settings. [Findings](/findings#not-equal) lists what is not a default.

## Next

1. **A publishable result.** A quiet host, with the database and the load generator off the machine the targets run on, and a database without statement logging. On a laptop both compete with the targets, and the load generator runs out before Rust and Go do on a ping.
2. **Time the six newest workloads, and ramp every workload that can be ramped**, with the database's CPU recorded beside the target's.
3. **Cost above a ping.** Report each workload net of what an empty request takes on that target at the same rate.
4. **PHP on Laravel's default prepared statements**, beside the emulated ones this app uses.
5. **Larger inputs** for the three workloads whose variants do not separate yet.
6. **Publish the per-step log of each ramp**, and pin and record the load generator's version.
7. **The N+1 with an index on the column it counts by**, to see whose ceiling it is then.
8. **Writes, caching and queues.** See [workloads](/workloads#next).

## Later

- Rerun on each Laravel Rust and Laravel Go release and show the change.
- PostgreSQL, which both new frameworks use by default.
- More PHP application servers, such as Swoole and RoadRunner.

## Not planned

- A single overall score. The point is where each target is fast and where it is not.
