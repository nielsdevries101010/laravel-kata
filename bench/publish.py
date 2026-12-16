#!/usr/bin/env python3
"""Turn a bench/run.sh result directory into one data file for the public site.

    bench/publish.py storage/app/laravel-kata/bench-<timestamp> --source local
    bench/publish.py storage/app/laravel-kata/bench-<timestamp> --source circleci --out /tmp/site-data

The site only shows runs from sources we trust, and every run carries where it came from:
commit, framework versions, limits and host. `--source circleci` only works inside CircleCI,
and `--source local` refuses to run there, so a run cannot be mislabelled by accident.
"""
import argparse
import collections
import json
import os
import pathlib
import platform
import re
import statistics
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCES = ("local", "circleci")
KINDS = ("smoke", "result")


def sh(*command):
    try:
        return subprocess.check_output(command, cwd=ROOT, text=True, stderr=subprocess.DEVNULL).strip()
    except (OSError, subprocess.CalledProcessError):
        return None


def lock_version(path, pattern):
    match = re.search(pattern, (ROOT / path).read_text(), re.S)
    return match.group(1) if match else None


def versions():
    composer = {p["name"]: p["version"] for p in json.loads((ROOT / "composer.lock").read_text())["packages"]}
    return {
        "laravel/framework": composer.get("laravel/framework"),
        "laravel/octane": composer.get("laravel/octane"),
        "laravel-rust": lock_version("runtimes/rust/Cargo.lock", r'name = "laravel-rust"\nversion = "([^"]+)"'),
        "go.laravel.com": lock_version("runtimes/go/go.mod", r"go\.laravel\.com (v[\w.\-]+)"),
        "php": lock_version("bench/php/Dockerfile", r"FROM php:([\d.]+)"),
        "rust": lock_version("runtimes/rust/Dockerfile", r"FROM rust:([\d.]+)"),
        "go": lock_version("runtimes/go/Dockerfile", r"FROM golang:([\d.]+)"),
    }


def host(source):
    # Deliberately generic: no hostname, user or path
    info = {"os": platform.system(), "arch": platform.machine(), "docker": sh("docker", "version", "--format", "{{.Server.Version}}")}
    if source == "circleci":
        info["build_url"] = os.environ.get("CIRCLE_BUILD_URL")
    return info


def ramp_cell(rows, rates):
    """The highest rate a target sustained: per pass, the last step that held and the one that did not."""
    by_pass = collections.defaultdict(list)
    for row in rows:
        by_pass[row["repeat"]].append(row)
    held = [max((row for row in steps if row["sustained"]), key=lambda row: row["rate_target"], default=None) for steps in by_pass.values()]
    broke = [row for steps in by_pass.values() for row in steps if not row["sustained"]]
    best = [row["rate_target"] if row else 0 for row in held]
    middle = lambda key, rows: round(statistics.median(row[key] for row in rows), 2) if rows else None
    return {
        **{key: rows[0][key] for key in ("target", "workload", "variant", "n")},
        "passes": len(by_pass),
        "max_rate": statistics.median(best),
        "max_rate_min": min(best),
        "max_rate_max": max(best),
        # Held the top step in the median pass: the real ceiling is higher than this ramp went
        "capped": statistics.median(best) == rates[-1],
        # Latency at the last rate that held, and the target's CPU at the first that did not
        "p50_ms": middle("p50_ms", [row for row in held if row]),
        "p95_ms": middle("p95_ms", [row for row in held if row]),
        "cpu_pct_at_limit": middle("cpu_pct", [row for row in broke if row.get("cpu_pct") is not None]),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("run_dir", type=pathlib.Path)
    parser.add_argument("--source", required=True, choices=SOURCES)
    parser.add_argument("--kind", default="smoke", choices=KINDS, help="smoke: shows the harness works; result: fit to quote")
    parser.add_argument("--note", default="")
    parser.add_argument("--duration", help="only for runs made before run.json existed")
    parser.add_argument("--out", type=pathlib.Path, default=ROOT / "site/data/runs")
    args = parser.parse_args()

    in_circleci = os.environ.get("CIRCLECI") == "true"
    if (args.source == "circleci") != in_circleci:
        sys.exit(f"--source {args.source} does not match where this is running (CIRCLECI={'true' if in_circleci else 'unset'})")

    passes = collections.defaultdict(list)
    for line in (args.run_dir / "results.jsonl").read_text().splitlines():
        if line.strip():
            row = json.loads(line)
            passes[(row["target"], row["workload"], row["variant"])].append(row)
    if not passes:
        sys.exit("no results in this run")

    manifest_file = args.run_dir / "run.json"
    manifest = json.loads(manifest_file.read_text()) if manifest_file.exists() else {}
    rates = manifest.get("rates") or [manifest.get("rate")]
    ramp = len(rates) > 1

    # One cell per target, workload and variant: the median pass, with the range across passes
    cells = []
    for rows in passes.values():
        middle = lambda key, rows=rows: round(statistics.median(row[key] for row in rows), 2)
        if ramp:
            cells.append(ramp_cell(rows, rates))
            continue
        cells.append({
            **{key: rows[0][key] for key in ("target", "workload", "variant", "n", "rate_target")},
            "passes": len(rows),
            "rate_achieved": middle("rate_achieved"),
            "failed_pct": max(row["failed_pct"] for row in rows),
            "dropped": sum(row["dropped"] for row in rows),
            "p50_ms": middle("p50_ms"),
            "p50_min": min(row["p50_ms"] for row in rows),
            "p50_max": max(row["p50_ms"] for row in rows),
            "p95_ms": middle("p95_ms"),
            "p99_ms": middle("p99_ms"),
        })

    duration = manifest.get("duration") or args.duration
    if not duration:
        sys.exit("this run has no run.json; pass --duration")

    stamp = re.search(r"(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})", args.run_dir.name)
    memory = {}
    for stats in sorted(args.run_dir.glob("*.stats.json")):
        memory[stats.name.removesuffix(".stats.json")] = json.loads(stats.read_text())["MemUsage"].split(" /")[0]

    compose = "".join(path.read_text() for path in sorted((ROOT / "bench").glob("compose.*.yml")))
    run = {
        "id": args.run_dir.name.removeprefix("bench-"),
        "source": args.source,
        "kind": args.kind,
        "mode": "ramp" if ramp else "latency",
        "date": "-".join(stamp.groups()[:3]),
        "note": args.note,
        "commit": manifest.get("commit") or sh("git", "rev-parse", "--short", "HEAD"),
        "commit_dirty": manifest.get("commit_dirty", bool(sh("git", "status", "--porcelain", "--untracked-files=no"))),
        "host": host(args.source),
        "settings": {
            **({"steps": rates} if ramp else {"rate": rates[0] or next(c["rate_target"] for c in cells if isinstance(c["rate_target"], int))}),
            "duration": duration,
            "passes": max(cell["passes"] for cell in cells),
            "cpus": sorted(set(re.findall(r"cpus: ([\d.]+)", compose))),
            "memory": sorted(set(re.findall(r"mem_limit: (\w+)", compose))),
        },
        "versions": versions(),
        "memory_after": memory,
        "cells": cells,
    }

    args.out.mkdir(parents=True, exist_ok=True)
    target = args.out / f"{run['date']}-{run['source']}-{run['id'].split('-')[-1]}.json"
    target.write_text(json.dumps(run, indent=2) + "\n")
    print(target)


if __name__ == "__main__":
    main()
