import { describeRun, isStale, latestRun, validatedRuns } from '../runs.data'
import { WORKLOADS } from './actions'
import type { LatencyCell, RampCell } from './model'

// The simulator reads more of a cell than the results tables do. Same files, same validation: every run file is
// checked by validatedRuns, and the build fails on an untrusted source or missing provenance.

// The range across passes lets a caption say when two figures overlap
export type SimLatencyCell = LatencyCell & { p50_min?: number; p50_max?: number }

export interface SimRun<Cell> {
    id: string
    source: 'local' | 'circleci'
    kind: 'smoke' | 'result'
    date: string
    commit: string
    commit_url: string
    commit_dirty: boolean
    limits: string
    // os, arch, docker, and since the bench host was scored: cpu, cores, memory_gb, stress_ng_div16, stress_ng
    host: Record<string, string | number | null>
    settings: { rate?: number; steps?: number[]; duration: string; passes?: number }
    versions: Record<string, string | null>
    cells: Cell[]
}

export interface SimData {
    latency: SimRun<SimLatencyCell> | null
    ramp: SimRun<RampCell> | null
}

const SHARED = ['target', 'workload', 'variant', 'n', 'passes', 'p50_ms', 'p95_ms']
const FIELDS = {
    latency: [...SHARED, 'rate_target', 'rate_achieved', 'p50_min', 'p50_max'],
    // Runs published before the per-step figures existed lack the second line, and the model derives no capacity from them
    ramp: [
        ...SHARED, 'max_rate', 'max_rate_min', 'max_rate_max', 'capped', 'cpu_pct_at_limit',
        'cpu_pct_at_held', 'db_cpu_pct_at_held', 'db_cpu_pct_at_limit', 'cpu_s_per_req', 'db_cpu_s_per_req', 'rate_at_limit', 'p50_min_ms', 'p95_at_min_ms',
    ],
}

declare const data: SimData
export { data }

export default {
    watch: ['../../../data/runs/*.json'],
    load(): SimData {
        const runs = validatedRuns()
        const ship = (mode: 'latency' | 'ramp') => {
            const run = latestRun(runs, mode)
            // A run from an older setup would be modelled beside figures it cannot be compared with
            if (!run || isStale(runs, run)) return null

            return {
                id: run.id,
                source: run.source,
                kind: run.kind,
                ...describeRun(run),
                commit: run.commit,
                commit_dirty: Boolean(run.commit_dirty),
                host: run.host,
                settings: { rate: run.settings.rate, steps: run.settings.steps, duration: run.settings.duration, passes: run.settings.passes },
                versions: run.versions,
                cells: run.cells
                    .filter((cell: Record<string, any>) => WORKLOADS.includes(cell.workload))
                    .map((cell: Record<string, any>) => Object.fromEntries(FIELDS[mode].filter((key) => cell[key] !== undefined).map((key) => [key, cell[key]]))),
            }
        }

        return { latency: ship('latency'), ramp: ship('ramp') } as SimData
    },
}
