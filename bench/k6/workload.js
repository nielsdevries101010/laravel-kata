import http from 'k6/http';
import { check } from 'k6';

// One workload/variant on one target at a fixed arrival rate.
// Open model (constant-arrival-rate), so slow responses do not hide latency (coordinated omission).
// With VUS set it runs that many back-to-back clients instead, for workloads a target cannot
// survive at a fixed rate (PHP's process fan-out exhausts the container at 2 req/s).
const { TARGET, BASE_URL, WORKLOAD, VARIANT, N = '100', RATE = '50', DURATION = '20s', VUS = '', REPEAT = '1' } = __ENV;
const url = `${BASE_URL}/api/bench/${WORKLOAD}/${VARIANT}?n=${N}`;
const params = { headers: { Accept: 'application/json', 'Accept-Encoding': 'identity' } };

export const options = {
    scenarios: {
        steady: VUS
            ? { executor: 'constant-vus', vus: Number(VUS), duration: DURATION }
            : {
                executor: 'constant-arrival-rate',
                rate: Number(RATE),
                timeUnit: '1s',
                duration: DURATION,
                preAllocatedVUs: 50,
                maxVUs: 500,
            },
    },
    summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
};

export default function () {
    check(http.get(url, params), { ok: (response) => response.status === 200 });
}

export function handleSummary(data) {
    const metric = (name) => data.metrics[name]?.values ?? {};
    const duration = metric('http_req_duration');
    const achieved = metric('http_reqs').rate ?? 0;
    const failed = metric('http_req_failed').rate ?? 0;

    return {
        stdout: JSON.stringify({
            target: TARGET,
            workload: WORKLOAD,
            variant: VARIANT,
            n: Number(N),
            repeat: Number(REPEAT),
            rate_target: VUS ? `${VUS} vus` : Number(RATE),
            rate_achieved: Number(achieved.toFixed(1)),
            // The target kept up: nothing failed and at least 95% of the offered rate came back.
            // Not judged on dropped iterations, k6 also drops a few while it starts its clients.
            sustained: VUS ? null : failed === 0 && achieved >= 0.95 * Number(RATE),
            failed_pct: Number((failed * 100).toFixed(2)),
            dropped: metric('dropped_iterations').count ?? 0,
            p50_ms: Number((duration.med ?? 0).toFixed(2)),
            p95_ms: Number((duration['p(95)'] ?? 0).toFixed(2)),
            p99_ms: Number((duration['p(99)'] ?? 0).toFixed(2)),
        }) + '\n',
    };
}
