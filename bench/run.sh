#!/usr/bin/env bash
# Benchmark pass: gate every target, then k6 per workload and variant, repeated.
#
#   bench/run.sh [rate=50] [duration=8s] [repeats=1]
#   ONLY="Bench.ping Php.nativeSum" bench/run.sh 20 2s      just the named workloads
#   bench/run.sh ramp 5s 3                                  throughput ramp, default steps
#   bench/run.sh "100 200 400" 5s                           throughput ramp, these steps
#
# With more than one rate it is a ramp: each cell climbs the rates and stops at the first one
# the target does not sustain (see `sustained` in bench/k6/workload.js).
# Results land in storage/app/laravel-kata/bench-<timestamp>/. A workload that fails the
# equivalence gate on a target is skipped there: no timing is reported for a wrong answer.
# Repeats go round the whole matrix each time, so drift in machine load is spread over all
# cells instead of landing on one.
set -euo pipefail
cd "$(dirname "$0")/.."

RATE="${1:-50}"
DURATION="${2:-8s}"
REPEATS="${3:-1}"
[ "$RATE" = ramp ] && RATE="25 50 100 150 200 300 400 600 800 1200 1600 2400 3200 4800 6400 9600 12800"
RATES=($RATE)
RAMP=$([ "${#RATES[@]}" -gt 1 ] && echo true || echo false)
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
# A sleeping laptop freezes the run mid-step. Keep it awake while this script lives (macOS; a closed lid still wins)
command -v caffeinate > /dev/null && (caffeinate -is -w $$ &)

# What produced these numbers, recorded at run time and carried to the site by bench/publish.py
DIRTY=$([ -n "$(git status --porcelain --untracked-files=no)" ] && echo true || echo false)
printf '{"rates": [%s], "duration": "%s", "repeats": %s, "started_at": "%s", "commit": "%s", "commit_dirty": %s}\n' \
    "${RATE// /, }" "$DURATION" "$REPEATS" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(git rev-parse --short HEAD)" "$DIRTY" > "$OUT/run.json"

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
        # A ramp is a fixed arrival rate, which the one-client workloads exist to avoid
        [ "$RAMP" = true ] && [ "$vus" != "-" ] && continue

        for variant in a b; do
            for rate in "${RATES[@]}"; do
                while :; do
                    started=$(date +%s)
                    echo "run  $repeat/$REPEATS $name $workload/$variant @ $rate"
                    # CPU of the target and of the database mid-step, to tell which of them, if either, was saturated
                    [ "$RAMP" = true ] && { sleep 3; docker stats --no-stream --format '{{.Name}} {{.CPUPerc}}' "kata-bench-$name" kata-bench-mysql > "$OUT/cpu.txt" 2>/dev/null || true; } < /dev/null &
                    row=$(docker run --rm --add-host=host.docker.internal:host-gateway -v "$PWD/bench/k6:/k6:ro" \
                        -e TARGET="$name" -e BASE_URL="http://host.docker.internal:$port" -e REPEAT="$repeat" \
                        -e WORKLOAD="$workload" -e VARIANT="$variant" -e N="$n" -e RATE="$rate" -e DURATION="$DURATION" -e VUS="${vus/-/}" \
                        grafana/k6 run --quiet /k6/workload.js 2>/dev/null < /dev/null | grep '^{' || true)
                    wait
                    # ponytail: durations in whole seconds only. A step this late means the machine was suspended under it
                    [ $(($(date +%s) - started)) -le $((${DURATION%s} + 60)) ] && break
                    echo "suspended during $workload/$variant @ $rate, measuring it again"
                    # A closed laptop wakes for seconds every hour. Nothing measured then is worth keeping, so wait for the lid
                    while ioreg -r -k AppleClamshellState 2> /dev/null | grep -q '"AppleClamshellState" = Yes'; do sleep 5; done
                    curl -sf -o /dev/null --retry 10 --retry-delay 2 --retry-all-errors --max-time 10 "http://localhost:$port/api/bench/Bench.ping/a?n=1" || true
                done
                [ -n "$row" ] && row="${row%\}},\"at\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}"

                if [ "$RAMP" = true ] && [ -n "$row" ]; then
                    cpu=$(awk -v name="kata-bench-$name" '$1 == name { print $2 + 0 }' "$OUT/cpu.txt")
                    db=$(awk '$1 == "kata-bench-mysql" { print $2 + 0 }' "$OUT/cpu.txt")
                    row="${row%\}},\"cpu_pct\":${cpu:-null},\"db_cpu_pct\":${db:-null}}"
                fi
                [ -n "$row" ] && echo "$row" >> "$OUT/results.jsonl"

                if [ "$RAMP" = true ] && [[ "$row" != *'"sustained":true'* ]]; then
                    # Let the backlog drain, and stop if the target did not come back
                    sleep 3
                    curl -sf -o /dev/null --retry 10 --retry-delay 2 --retry-all-errors --max-time 10 "http://localhost:$port/api/bench/Bench.ping/a?n=1" \
                        || { echo "$name did not recover after $workload/$variant @ $rate"; exit 1; }
                    break
                fi
            done
        done
    done < "$OUT/cells.txt"
done

# Memory after load, as reported by Docker for the whole container
for target in "${TARGETS[@]}"; do
    docker stats --no-stream --format '{{json .}}' "kata-bench-${target%%=*}" > "$OUT/${target%%=*}.stats.json" 2>/dev/null || true
done

python3 - "$OUT/results.jsonl" "$RAMP" <<'PY'
import collections, json, statistics, sys
cells = collections.defaultdict(list)
for line in open(sys.argv[1]):
    row = json.loads(line)
    cells[(row["target"], row["workload"], row["variant"], row["n"])].append(row)
if sys.argv[2] == "true":
    # Highest rate each pass sustained: median, slowest and fastest pass
    table = [["target", "workload", "variant", "n", "passes", "max_rate", "min", "max"]]
    for key, rows in cells.items():
        best = collections.Counter()
        for row in rows:
            best[row["repeat"]] = max(best[row["repeat"]], row["rate_target"] if row["sustained"] else 0)
        table.append([*key, len(best), statistics.median(best.values()), min(best.values()), max(best.values())])
else:
    table = [["target", "workload", "variant", "n", "passes", "failed_pct", "p50_ms", "p50_min", "p50_max"]]
    for key, rows in cells.items():
        p50 = [row["p50_ms"] for row in rows]
        table.append([*key, len(rows), max(row["failed_pct"] for row in rows), round(statistics.median(p50), 2), min(p50), max(p50)])
widths = [max(len(str(line[i])) for line in table) for i in range(len(table[0]))]
for line in table:
    print("  ".join(str(value).ljust(width) for value, width in zip(line, widths)))
PY
echo "Results: $OUT"
