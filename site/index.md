---
layout: home
title: Laravel PHP vs Rust vs Go benchmark
description: An open benchmark of Laravel PHP, Laravel Rust and Laravel Go. Each workload has a naive and an optimised variant, and every target must return the same answer.

hero:
  text: Same task. PHP, Rust and Go. Written badly and written well.
  tagline: An open benchmark of Laravel on three runtimes and four targets. No target is timed on a workload until it returns the reference answer.
  actions:
    - theme: brand
      text: See the latest runs
      link: /results
    - theme: alt
      text: Try the simulator
      link: /simulator
    - theme: alt
      text: How it works
      link: /method
    - theme: alt
      text: What we found
      link: /findings

features:
  - title: Naive against optimised
    details: Every workload has two variants, the code people write first and the code they should have written. That shows what bad code costs in each runtime, not only how fast good code can go.
    link: /workloads
    linkText: The workloads
  - title: Same answer, or no number
    details: The equivalence gate comes before the stopwatch. A target that does not return exactly the reference answer for a workload is skipped on it, never measured.
    link: /method
    linkText: The method
  - title: Four targets, one database
    details: PHP-FPM, Octane on FrankenPHP, Laravel Rust and Laravel Go, each held to one CPU and 1 GiB, all reading the same MySQL database.
    link: /background
    linkText: Background
  - title: Numbers with a paper trail
    details: Every run names its source, commit, versions and limits, and can be rerun from one repository. So far there are smoke runs only. Read them as a first look, not a verdict.
    link: /about
    linkText: About the project
---
