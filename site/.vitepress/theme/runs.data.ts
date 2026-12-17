import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { repo } from '../config'

// Every number on the site comes from a file in site/data/runs, written by bench/publish.py.
// The build fails on anything that is not from a trusted source or has lost its provenance.
const TRUSTED_SOURCES = ['local', 'circleci']
const KINDS = ['smoke', 'result']
const REQUIRED = ['id', 'source', 'kind', 'date', 'commit', 'host', 'settings', 'versions', 'cells']

// Columns, in order
const TARGETS = { 'php-fpm': 'PHP-FPM', 'php-octane': 'Octane', rust: 'Rust', go: 'Go' }
// Below this the target still had CPU to spare when it stopped keeping up
const CPU_EXHAUSTED = 80

// What the pages get: the figure a cell shows, already picked for the kind of run
export interface Cell {
    target: string
    workload: string
    variant: 'a' | 'b'
    n: number
    // Latency runs: requests per second offered, or "1 vus" for one client sending back to back
    load?: number | string
    // Median pass, then the lowest and highest pass: median latency in ms, or in a ramp the highest rate held
    value: number
    low: number
    high: number
    // Ramp runs: the target held the top step
    capped?: boolean
    // Ramp runs: CPU % at the limit, only when the target had CPU to spare there
    spare?: number
}

export interface Run {
    id: string
    source: 'local' | 'circleci'
    kind: 'smoke' | 'result'
    mode: 'latency' | 'ramp'
    date: string
    note: string
    commit: string
    commit_url: string
    commit_dirty: boolean
    // Made on an older setup than the newest run
    stale: boolean
    // "1 CPU and 1 GiB of memory", from the Docker limits in settings
    limits: string
    host: Record<string, string | null>
    settings: { rate?: number; steps?: number[]; duration: string; passes?: number; cpus: string[]; memory: string[] }
    versions: Record<string, string | null>
    memory_after: Record<string, string>
    targets: Record<string, string>
    cells: Cell[]
}

const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/runs')

declare const data: Run[]
export { data }

// Every file is checked, whether or not a page shows it. Newest first.
export function validatedRuns(): Record<string, any>[] {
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
            if (!String(run.commit).trim()) fail('empty commit')
            if (!Object.values(run.versions).some(Boolean)) fail('no versions')
            for (const limit of ['cpus', 'memory']) {
                if (!Array.isArray(run.settings[limit]) || !run.settings[limit].some(Boolean)) fail(`missing limit "${limit}"`)
            }
            if (!Array.isArray(run.cells) || run.cells.length === 0) fail('no cells')

            return run
        })
        .sort((a, b) => b.id.localeCompare(a.id))
}

// Runs published before ramps existed carry no mode: those are latency runs
export const latestRun = (runs: Record<string, any>[], mode: 'latency' | 'ramp') => runs.find((candidate) => (candidate.mode ?? 'latency') === mode)

// A run made on an older setup than the newest run (other database, index or target settings) is not comparable with it.
// Runs published before the fingerprint existed count as older.
export const isStale = (runs: Record<string, any>[], run: Record<string, any>) => run.setup !== runs[0].setup

// What every page says about a run, in the form it is shown
export function describeRun(run: Record<string, any>) {
    const cpus = run.settings.cpus.join('/')
    // Docker writes 1 GiB as "1g"
    const memory = run.settings.memory.map((limit: string) => limit.replace(/^([\d.]+)([kmg])$/i, (_, amount, unit) => `${amount} ${unit.toUpperCase()}iB`)).join('/')

    return {
        date: new Date(run.date).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' }),
        commit_url: `${repo}/commit/${run.commit}`,
        limits: `${cpus} ${cpus === '1' ? 'CPU' : 'CPUs'} and ${memory} of memory`,
    }
}

export default {
    watch: ['../../data/runs/*.json'],
    load(): Run[] {
        const runs = validatedRuns()

        // Only the latest run of each mode is shown, so only that goes to the browser, with only the fields the pages read.
        return (['ramp', 'latency'] as const).flatMap((mode) => {
            const run = latestRun(runs, mode)
            if (!run) return []
            const [value, low, high] = mode === 'ramp' ? ['max_rate', 'max_rate_min', 'max_rate_max'] : ['p50_ms', 'p50_min', 'p50_max']

            return {
                ...run,
                mode,
                ...describeRun(run),
                stale: isStale(runs, run),
                targets: TARGETS,
                cells: run.cells.map((cell: Record<string, any>) => ({
                    target: cell.target,
                    workload: cell.workload,
                    variant: cell.variant,
                    n: cell.n,
                    load: cell.rate_target,
                    value: cell[value],
                    // ponytail: a single pass has no range, so its figure stands in for both ends and the tables would
                    // treat it as exact. Every published run has repeated passes; if a single-pass run is shown again,
                    // make RunResults skip bold and factors for it.
                    low: cell[low] ?? cell[value],
                    high: cell[high] ?? cell[value],
                    capped: cell.capped || undefined,
                    spare: (cell.cpu_pct_at_limit ?? 100) < CPU_EXHAUSTED ? Math.round(cell.cpu_pct_at_limit) : undefined,
                })),
            } as Run
        })
    },
}
