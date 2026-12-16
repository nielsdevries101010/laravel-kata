---
layout: home
title: Laravel PHP vs Rust vs Go benchmark
description: An open benchmark of Laravel PHP, Laravel Rust and Laravel Go. Every workload has a naive and an optimised solution, and no number counts until all of them return the same answer.

hero:
  name: LaraWars
  text: Same task. Three runtimes. Written badly and written well.
  tagline: An open benchmark of Laravel PHP, Laravel Rust and Laravel Go. No number counts until every runtime returns the same answer.
  actions:
    - theme: brand
      text: See the first run
      link: /results
    - theme: alt
      text: How it works
      link: /method
    - theme: alt
      text: What we found
      link: /findings

features:
  - title: Naive against optimised
    details: Every workload exists twice, as the code people write first and the code they should have written. That shows what bad code costs in each runtime, not only how fast good code can go.
  - title: Same answer, or no number
    details: Each runtime must return exactly the expected output for every workload before it is timed. A wrong answer is skipped, never measured.
  - title: Four targets, one database
    details: PHP-FPM, Laravel Octane on FrankenPHP, Laravel Rust and Laravel Go, each held to one CPU and 1 GiB, all reading the same pinned MySQL data.
  - title: Numbers with a paper trail
    details: Every run on this site names its source, commit, framework versions and limits. Only runs from sources we control are published.
  - title: Reproducible
    details: The workloads, the harness and the data are in one repository. Three commands bring up the targets and run the whole set.
  - title: Early days
    details: Laravel Rust and Laravel Go are 0.3 betas. So far there are smoke runs only. Read the numbers as a first look, not a verdict.
---
