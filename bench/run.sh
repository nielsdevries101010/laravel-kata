#!/usr/bin/env bash
# Smoke benchmark: gate every target, then one fixed-rate k6 run per workload and variant.
#
#   bench/run.sh [rate=50] [duration=20s]
#
# Results land in storage/app/laravel-kata/bench-<timestamp>/. A workload that fails the
# equivalence gate on a target is skipped there: no timing is reported for a wrong answer.
set -euo pipefail
cd "$(dirname "$0")/.."

RATE="${1:-50}"
DURATION="${2:-20s}"
TARGETS=("php-fpm=8101" "php-octane=8102" "rust=8103" "go=8104")
# "workload n vus" per line, from the spec (bench_n defaults to 100; bench_vus "-" means fixed arrival rate)
WORKLOADS=$(python3 -c "
import json
for name, definition in json.load(open('bench/workloads.json'))['workloads'].items():
    print(name, definition.get('bench_n', 100), definition.get('bench_vus', '-'))")
OUT="storage/app/laravel-kata/bench-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"
# What produced these numbers, recorded at run time and carried to the site by bench/publish.py
DIRTY=$([ -n "$(git status --porcelain --untracked-files=no)" ] && echo true || echo false)
printf '{"rate": %s, "duration": "%s", "started_at": "%s", "commit": "%s", "commit_dirty": %s}\n' \
    "$RATE" "$DURATION" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(git rev-parse --short HEAD)" "$DIRTY" > "$OUT/run.json"

for target in "${TARGETS[@]}"; do
    name="${target%%=*}"
    port="${target##*=}"

    while read -r workload n vus; do
        if ! python3 bench/verify.py "http://localhost:$port" "$workload" >> "$OUT/$name.verify.txt" 2>&1; then
            echo "SKIP $name $workload: failed the equivalence gate, see $OUT/$name.verify.txt"
            continue
        fi

        for variant in a b; do
            echo "run  $name $workload/$variant"
            docker run --rm --add-host=host.docker.internal:host-gateway -v "$PWD/bench/k6:/k6:ro" \
                -e TARGET="$name" -e BASE_URL="http://host.docker.internal:$port" \
                -e WORKLOAD="$workload" -e VARIANT="$variant" -e N="$n" -e RATE="$RATE" -e DURATION="$DURATION" -e VUS="${vus/-/}" \
                grafana/k6 run --quiet /k6/workload.js 2>/dev/null < /dev/null | grep '^{' >> "$OUT/results.jsonl"
        done
    done <<< "$WORKLOADS"

    # Memory after load, as reported by Docker for the whole container
    docker stats --no-stream --format '{{json .}}' "kata-bench-$name" > "$OUT/$name.stats.json" 2>/dev/null || true
done

[ -f "$OUT/results.jsonl" ] && python3 - "$OUT/results.jsonl" <<'PY'
import json, sys
rows = [json.loads(line) for line in open(sys.argv[1])]
columns = ["target", "workload", "variant", "n", "rate_target", "rate_achieved", "failed_pct", "dropped", "p50_ms", "p95_ms", "p99_ms"]
widths = [max(len(c), *(len(str(r[c])) for r in rows)) for c in columns]
for line in [columns] + [[r[c] for c in columns] for r in rows]:
    print("  ".join(str(v).ljust(w) for v, w in zip(line, widths)))
PY
echo "Results: $OUT"
