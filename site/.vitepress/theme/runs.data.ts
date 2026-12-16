import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Every number on the site comes from a file in site/data/runs, written by bench/publish.py.
// The build fails on anything that is not from a trusted source or has lost its provenance.
const TRUSTED_SOURCES = ['local', 'circleci']
const KINDS = ['smoke', 'result']
const REQUIRED = ['id', 'source', 'kind', 'date', 'commit', 'host', 'settings', 'versions', 'cells']

export interface Cell {
    target: string
    workload: string
    variant: 'a' | 'b'
    n: number
    // Latency runs: one fixed load per cell
    rate_target?: number | string
    rate_achieved?: number
    failed_pct?: number
    dropped?: number
    p50_ms: number
    // Present from runs with repeated passes: p50_ms is the median pass, these are the fastest and slowest
    passes?: number
    p50_min?: number
    p50_max?: number
    p95_ms: number
    p99_ms?: number
    // Ramp runs: the highest rate the target sustained (median pass, slowest and fastest pass).
    // p50_ms and p95_ms are then the latency at that rate.
    max_rate?: number
    max_rate_min?: number
    max_rate_max?: number
    capped?: boolean
    cpu_pct_at_limit?: number | null
}

export interface Run {
    id: string
    source: 'local' | 'circleci'
    kind: 'smoke' | 'result'
    // Absent on runs published before ramps existed: those are latency runs
    mode?: 'latency' | 'ramp'
    date: string
    note: string
    commit: string
    commit_dirty: boolean
    host: Record<string, string | null>
    settings: { rate?: number; steps?: number[]; duration: string; passes?: number; cpus: string[]; memory: string[] }
    versions: Record<string, string | null>
    memory_after: Record<string, string>
    cells: Cell[]
}

const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/runs')

declare const data: Run[]
export { data }

export default {
    watch: ['../../data/runs/*.json'],
    load(): Run[] {
        return fs
            .readdirSync(directory)
            .filter((file) => file.endsWith('.json'))
            .map((file) => {
                const run = JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'))
                const fail = (reason: string) => {
                    throw new Error(`site/data/runs/${file}: ${reason}`)
                }

                for (const key of REQUIRED) {
                    if (run[key] === undefined || run[key] === null || run[key] === '') fail(`missing "${key}"`)
                }
                if (!TRUSTED_SOURCES.includes(run.source)) fail(`untrusted source "${run.source}"`)
                if (!KINDS.includes(run.kind)) fail(`unknown kind "${run.kind}"`)
                if (run.kind === 'result' && run.commit_dirty) fail('a result must come from a clean commit')
                if (!Array.isArray(run.cells) || run.cells.length === 0) fail('no cells')

                return run as Run
            })
            .sort((a, b) => b.id.localeCompare(a.id))
    },
}
