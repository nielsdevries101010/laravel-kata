---
title: About
description: Who is behind this benchmark, how its data is controlled and how to contribute.
---

# About

This benchmark is an independent, open-source project. It is not affiliated with or endorsed by Laravel.

It grew out of [Laravel Kata](https://github.com/HendrikPrinsZA/laravel-kata), a collection of paired code challenges for practising fundamentals and exposing common mistakes. When Laravel released frameworks for Rust and Go, the same pairs became a way to compare runtimes on more than well-written code.

## How the data is controlled

- Every number on this site comes from a run file in the repository.
- A run file is written by a script, from a run of the harness, and names its source, commit, versions and limits.
- Only two sources are accepted: the project's local R&D machine and its CircleCI pipeline.
- A run marked as a result must come from a clean commit.
- The site build fails if any of this is missing.

## Corrections

If a workload is unfair to a runtime, or a port is not idiomatic, that is a bug. Open an issue or a pull request on [GitHub](https://github.com/HendrikPrinsZA/laravel-kata).

## Licence

Code and data are released under the MIT License.
