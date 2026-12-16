#!/usr/bin/env bash
# Smoke benchmark: gate every target, then one fixed-rate k6 run per workload and variant.
#
#   bench/run.sh [rate=50] [duration=20s]
#
# Results land in storage/app/laravel-kata/bench-<timestamp>/. A target that fails the
# equivalence gate is skipped: no timing is reported for a wrong answer.
set -euo pipefail
cd "$(dirname "$0")/.."

RATE="${1:-50}"
DURATION="${2:-20s}"
N=100
TARGETS=("php-fpm=8101" "php-octane=8102" "rust=8103" "go=8104")
WORKLOADS=("Bench.ping" "MySql.orVersusIn" "Eloquent.eagerLoading")
OUT="storage/app/laravel-kata/bench-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"

for target in "${TARGETS[@]}"; do
    name="${target%%=*}"
    port="${target##*=}"

    if ! python3 bench/verify.py "http://localhost:$port" > "$OUT/$name.verify.txt" 2>&1; then
        echo "SKIP $name: failed the equivalence gate, see $OUT/$name.verify.txt"
        continue
    fi

    for workload in "${WORKLOADS[@]}"; do
        for variant in a b; do
            echo "run  $name $workload/$variant"
            docker run --rm --add-host=host.docker.internal:host-gateway -v "$PWD/bench/k6:/k6:ro" \
                -e TARGET="$name" -e BASE_URL="http://host.docker.internal:$port" \
                -e WORKLOAD="$workload" -e VARIANT="$variant" -e N="$N" -e RATE="$RATE" -e DURATION="$DURATION" \
                grafana/k6 run --quiet /k6/workload.js 2>/dev/null | grep '^{' >> "$OUT/results.jsonl"
        done
    done

    # Memory after load, as reported by Docker for the whole container
    docker stats --no-stream --format '{{json .}}' "kata-bench-$name" > "$OUT/$name.stats.json" 2>/dev/null || true
done

[ -f "$OUT/results.jsonl" ] && python3 - "$OUT/results.jsonl" <<'PY'
import json, sys
rows = [json.loads(line) for line in open(sys.argv[1])]
columns = ["target", "workload", "variant", "rate_achieved", "failed_pct", "dropped", "p50_ms", "p95_ms", "p99_ms"]
widths = [max(len(c), *(len(str(r[c])) for r in rows)) for c in columns]
for line in [columns] + [[r[c] for c in columns] for r in rows]:
    print("  ".join(str(v).ljust(w) for v, w in zip(line, widths)))
PY
echo "Results: $OUT"
