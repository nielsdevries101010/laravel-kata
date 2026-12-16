#!/usr/bin/env bash
# Benchmark pass: gate every target, then k6 per workload and variant, repeated.
#
#   bench/run.sh [rate=50] [duration=8s] [repeats=1]
#   ONLY="Bench.ping Php.nativeSum" bench/run.sh 20 2s      just the named workloads
#
# Results land in storage/app/laravel-kata/bench-<timestamp>/. A workload that fails the
# equivalence gate on a target is skipped there: no timing is reported for a wrong answer.
# Repeats go round the whole matrix each time, so drift in machine load is spread over all
# cells instead of landing on one.
set -euo pipefail
cd "$(dirname "$0")/.."

RATE="${1:-50}"
DURATION="${2:-8s}"
REPEATS="${3:-1}"
TARGETS=("php-fpm=8101" "php-octane=8102" "rust=8103" "go=8104")
# "workload n vus" per line, from the spec (bench_n defaults to 100; bench_vus "-" means fixed arrival rate)
WORKLOADS=$(ONLY="${ONLY:-}" python3 -c "
import json, os
only = os.environ['ONLY'].split()
for name, definition in json.load(open('bench/workloads.json'))['workloads'].items():
    if not only or name in only:
        print(name, definition.get('bench_n', 100), definition.get('bench_vus', '-'))")
OUT="storage/app/laravel-kata/bench-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"

# What produced these numbers, recorded at run time and carried to the site by bench/publish.py
DIRTY=$([ -n "$(git status --porcelain --untracked-files=no)" ] && echo true || echo false)
printf '{"rate": %s, "duration": "%s", "repeats": %s, "started_at": "%s", "commit": "%s", "commit_dirty": %s}\n' \
    "$RATE" "$DURATION" "$REPEATS" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(git rev-parse --short HEAD)" "$DIRTY" > "$OUT/run.json"

# Gate once. cells.txt lists what may be timed: "target port workload n vus"
for target in "${TARGETS[@]}"; do
    name="${target%%=*}"
    port="${target##*=}"

    while read -r workload n vus; do
        if python3 bench/verify.py "http://localhost:$port" "$workload" >> "$OUT/$name.verify.txt" 2>&1; then
            echo "$name $port $workload $n $vus" >> "$OUT/cells.txt"
        else
            echo "SKIP $name $workload: failed the equivalence gate, see $OUT/$name.verify.txt"
        fi
    done <<< "$WORKLOADS"
done

[ -f "$OUT/cells.txt" ] || { echo "Nothing passed the gate. Are the targets up?"; exit 1; }

for repeat in $(seq 1 "$REPEATS"); do
    while read -r name port workload n vus; do
        for variant in a b; do
            echo "run  $repeat/$REPEATS $name $workload/$variant"
            docker run --rm --add-host=host.docker.internal:host-gateway -v "$PWD/bench/k6:/k6:ro" \
                -e TARGET="$name" -e BASE_URL="http://host.docker.internal:$port" -e REPEAT="$repeat" \
                -e WORKLOAD="$workload" -e VARIANT="$variant" -e N="$n" -e RATE="$RATE" -e DURATION="$DURATION" -e VUS="${vus/-/}" \
                grafana/k6 run --quiet /k6/workload.js 2>/dev/null < /dev/null | grep '^{' >> "$OUT/results.jsonl"
        done
    done < "$OUT/cells.txt"
done

# Memory after load, as reported by Docker for the whole container
for target in "${TARGETS[@]}"; do
    docker stats --no-stream --format '{{json .}}' "kata-bench-${target%%=*}" > "$OUT/${target%%=*}.stats.json" 2>/dev/null || true
done

python3 - "$OUT/results.jsonl" <<'PY'
import collections, json, statistics, sys
cells = collections.defaultdict(list)
for line in open(sys.argv[1]):
    row = json.loads(line)
    cells[(row["target"], row["workload"], row["variant"], row["n"])].append(row)
table = [["target", "workload", "variant", "n", "passes", "failed_pct", "p50_ms", "p50_min", "p50_max"]]
for (target, workload, variant, n), rows in cells.items():
    p50 = [row["p50_ms"] for row in rows]
    table.append([target, workload, variant, n, len(rows), max(row["failed_pct"] for row in rows), round(statistics.median(p50), 2), min(p50), max(p50)])
widths = [max(len(str(line[i])) for line in table) for i in range(len(table[0]))]
for line in table:
    print("  ".join(str(value).ljust(width) for value, width in zip(line, widths)))
PY
echo "Results: $OUT"
