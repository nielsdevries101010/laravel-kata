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
import hashlib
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


def processor():
    """Chip, core count and memory: what a reader needs to place the numbers, and the simulator to scale them."""
    if platform.system() == "Darwin":
        cpu, memory = sh("sysctl", "-n", "machdep.cpu.brand_string"), sh("sysctl", "-n", "hw.memsize")
    else:
        cpu = next((line.split(":", 1)[1].strip() for line in pathlib.Path("/proc/cpuinfo").read_text().splitlines() if line.startswith("model name")), None)
        memory = int(pathlib.Path("/proc/meminfo").read_text().split()[1]) * 1024
    return {"cpu": cpu, "cores": os.cpu_count(), "memory_gb": round(int(memory) / 2**30) if memory else None}


def speed():
    """Single-core speed of this host inside a one-CPU container, by the test Spare Cores publishes for cloud
    instances (stress-ng, div16). The site's simulator scales the measurements to other machines with it."""
    script = "apk add --no-cache stress-ng > /dev/null 2>&1 && stress-ng --version && for i in 1 2 3; do stress-ng --metrics --cpu 1 --cpu-method div16 -t 10 2>&1; done"
    out = sh("docker", "run", "--rm", "--cpus", "1", "alpine:3", "sh", "-c", script) or ""
    # The sixth figure of a metrics line is bogo ops per second of real time
    scores = [float(line.split()[8]) for line in out.splitlines() if re.search(r"\] cpu +\d", line)]
    version = re.search(r"version ([\d.]+)", out)
    return {"stress_ng_div16": max(scores), "stress_ng": version.group(1) if version else None} if scores else {}


def setup():
    """Fingerprint of what the targets and the database were: runs are only comparable when it matches."""
    # ponytail: read when publishing, not when the run starts; publish before changing these files
    files = sorted([*(ROOT / "bench").glob("compose.*.yml"), ROOT / "bench/schema.sql", *(ROOT / "bench/php").iterdir()])
    return hashlib.sha1(b"".join(path.read_bytes() for path in files)).hexdigest()[:8]


def host(source):
    # No hostname, user or path
    info = {"os": platform.system(), "arch": platform.machine(), "docker": sh("docker", "version", "--format", "{{.Server.Version}}"), **processor(), **speed()}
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
    fastest = [min(sustained, key=lambda row: row["p50_ms"]) for steps in by_pass.values() if (sustained := [row for row in steps if row["sustained"]])]
    middle = lambda key, rows: round(statistics.median(row[key] for row in rows), 2) if rows else None
    per_request = lambda key: (lambda costs: float(f"{statistics.median(costs):.4g}") if costs else None)(
        [row[key] / 100 / row["rate_achieved"] for row in held if row and row.get(key) is not None and row["rate_achieved"]]
    )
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
        # What a request costs: the target's CPU and the database's at the last rate that held
        "cpu_pct_at_held": middle("cpu_pct", [row for row in held if row and row.get("cpu_pct") is not None]),
        "db_cpu_pct_at_held": middle("db_cpu_pct", [row for row in held if row and row.get("db_cpu_pct") is not None]),
        "db_cpu_pct_at_limit": middle("db_cpu_pct", [row for row in broke if row.get("db_cpu_pct") is not None]),
        # CPU-seconds per request, per pass and then the median: passes can hold different steps, so the two medians above do not divide cleanly
        "cpu_s_per_req": per_request("cpu_pct"),
        "db_cpu_s_per_req": per_request("db_cpu_pct"),
        # What came back at the first rate that did not hold: below max_rate means the target lost ground under overload
        "rate_at_limit": middle("rate_achieved", broke),
        # The fastest held step. Latency falls as the rate rises on these targets, so this is the best base figure
        "p50_min_ms": middle("p50_ms", fastest),
        "p95_at_min_ms": middle("p95_ms", fastest),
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
        "setup": setup(),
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
