---
title: About this benchmark
description: An independent, open-source benchmark of Laravel PHP, Laravel Rust and Laravel Go. Where it came from, how its data is controlled and how to send a correction.
---

# About

This benchmark is an independent, open-source project. It is not affiliated with or endorsed by Laravel.

It grew out of [Laravel Kata](https://github.com/HendrikPrinsZA/laravel-kata), a collection of paired code challenges for practising fundamentals and exposing common mistakes. When Laravel released frameworks for Rust and Go, the same pairs became a way to compare them on more than well-written code.

## How the data is controlled

- Every figure in a results table comes from a run file in the repository.
- Figures in the text that do not come from a published run file say so: they are hand measurements, or read from a run's per-step log.
- A run file is written by a script, from a run of the harness, and names its source, commit, versions and limits.
- Only two sources are accepted: the project's local R&D machine and its CircleCI pipeline. Every run so far is local.
- A run marked as a result must come from a clean commit.
- The site build fails if a run names any other source, or is missing its commit, versions or limits.

## Corrections

If a workload is unfair to a runtime, or a port is not idiomatic, that is a bug. Open an issue or a pull request on [GitHub](https://github.com/HendrikPrinsZA/laravel-kata).

## Licence

Code and data are released under the MIT License.
