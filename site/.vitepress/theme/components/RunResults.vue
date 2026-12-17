<script setup lang="ts">
import { data as runs, type Cell } from '../runs.data'

const props = defineProps<{ mode?: 'latency' | 'ramp' }>()

const SOURCE_LABEL = { local: 'Local R&D machine', circleci: 'CircleCI' }
const KIND_LABEL = { smoke: 'Smoke run, not a result', result: 'Result' }
const VARIANT_LABEL = { a: 'naive', b: 'optimised' }
const OS_LABEL: Record<string, string> = { Darwin: 'macOS' }
const VERSION_LABEL: Record<string, string> = {
    'laravel/framework': 'Laravel',
    'laravel/octane': 'Octane',
    'laravel-rust': 'Laravel Rust',
    'go.laravel.com': 'Laravel Go',
    php: 'PHP',
    rust: 'Rust',
    go: 'Go',
}

// The data is fixed at build time, so nothing below needs to be reactive
const run = runs.find((candidate) => candidate.mode === (props.mode ?? 'latency'))
const ramp = run?.mode === 'ramp'
const targets = Object.keys(run?.targets ?? {})
const passes = run?.settings.passes ?? 1

const count = (value: number) => value.toLocaleString('en')
// Latency: one decimal below 100 ms and none from there up. Rates are whole numbers.
const figure = (value: number) =>
    ramp || value >= 99.95 ? count(Math.round(value)) : value.toLocaleString('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const overlap = (a: Cell, b: Cell) => a.low <= b.high && b.low <= a.high

// The optimised variant against the naive one on the same target
const factor = (naive: Cell | undefined, optimised: Cell) => {
    if (!naive?.value || !optimised.value) return ''
    // A ramp figure marked † or ≥ is not the target's own ceiling, so a ratio of it would mean nothing
    if (ramp && [naive, optimised].some((cell) => cell.capped || cell.spare !== undefined)) return ''
    if (overlap(naive, optimised)) return '≈ naive'

    const round = (times: number) => (times < 1.1 ? times.toFixed(2) : times < 10 ? String(+times.toFixed(1)) : count(Math.round(times)))

    if (ramp) {
        // Both figures are steps, and each real ceiling lies between its step and the next, so the ratio is a range
        const steps = run!.settings.steps ?? []
        const next = (rate: number) => steps[steps.indexOf(rate) + 1] ?? rate
        const [lower, higher] = optimised.value > naive.value ? [naive.value, optimised.value] : [optimised.value, naive.value]

        return `${round(Math.max(1, higher / next(lower)))}–${round(next(higher) / lower)}× ${optimised.value > naive.value ? 'higher' : 'lower'}`
    }

    const gain = naive.value / optimised.value

    return `${round(Math.max(gain, 1 / gain))}× ${gain > 1 ? 'faster' : 'slower'}`
}

interface Workload {
    name: string
    method: string
    n: number
    load?: number | string
    // The largest figure in the pair: the bars of one workload share this scale
    scale: number
    rows: { variant: 'a' | 'b'; cells: Record<string, Cell> }[]
}

// One row per workload and variant, one column per target, in the order the run lists them
const workloads = new Map<string, Workload>()
for (const cell of run?.cells ?? []) {
    if (!workloads.has(cell.workload)) {
        workloads.set(cell.workload, { name: cell.workload, method: cell.workload.replace(/^[^.]*\./, ''), n: cell.n, load: cell.load, scale: 0, rows: [] })
    }
    const workload = workloads.get(cell.workload)!
    let row = workload.rows.find((candidate) => candidate.variant === cell.variant)
    if (!row) workload.rows.push((row = { variant: cell.variant, cells: {} }))
    row.cells[cell.target] = cell
    workload.scale = Math.max(workload.scale, cell.value)
}

// What each cell shows. Workloads are grouped by the part of the name before the dot.
const groups = new Map<string, ReturnType<typeof view>[]>()
function view(workload: Workload) {
    return {
        ...workload,
        rows: workload.rows.map((row) => ({
            variant: row.variant,
            cells: targets.map((target) => {
                const cell = row.cells[target]
                if (!cell) return null
                const others = Object.values(row.cells).filter((other) => other !== cell)

                return {
                    ...cell,
                    text: ramp && !cell.value ? `<${run!.settings.steps?.[0]}` : `${cell.capped ? '≥' : ''}${figure(cell.value)}`,
                    // Half the gap between the lowest and highest pass, as a percentage of the median
                    spread: cell.value ? Math.round(((cell.high - cell.low) / 2 / cell.value) * 100) : 0,
                    // Best only when every pass beats every pass of every other target. In a ramp, a figure that was not the target's own limit never counts.
                    best:
                        others.length > 0 &&
                        (ramp
                            ? cell.spare === undefined && others.every((other) => cell.low > other.high)
                            : others.every((other) => cell.high < other.low)),
                    factor: row.variant === 'b' ? factor(workload.rows.find((other) => other.variant === 'a')?.cells[target], cell) : '',
                    bar: workload.scale ? (cell.value / workload.scale) * 100 : 0,
                }
            }),
        })),
    }
}
for (const workload of workloads.values()) {
    const group = workload.name.split('.')[0]
    groups.set(group, [...(groups.get(group) ?? []), view(workload)])
}

// The key explains only the marks this table uses
const cells = [...groups.values()].flat().flatMap((workload) => workload.rows.flatMap((row) => row.cells.filter((cell) => cell !== null)))
const spare = cells.some((cell) => cell.spare !== undefined)
const capped = cells.some((cell) => cell.capped)
const key = [
    ramp && ['Rates', 'are steps on a ladder, listed under Load. A target held the step shown and not the next.'],
    cells.some((cell) => cell.best) && [
        'Bold',
        ramp
            ? 'is the highest in its row, clear of every pass of the other targets, and not marked †.'
            : 'is the lowest in its row, clear of every pass of the other targets.',
    ],
    cells.some((cell) => cell.spread) && ['±', 'is half the gap between the lowest and highest pass.'],
    cells.some((cell) => cell.factor.includes('×')) && [
        '×',
        `compares the optimised variant with the naive one on the same target${ramp ? '. It is a range, because both figures are steps, and it is not given beside † or ≥' : ''}.`,
    ],
    cells.some((cell) => cell.factor.startsWith('≈')) && ['≈ naive', 'means the passes of the two variants overlap.'],
    spare && [
        '†',
        'means the target had CPU to spare at its limit, so something else was the limit. The CPU it was using is shown beneath.',
    ],
    capped && ['≥', 'means the target held the top step, so its ceiling is unknown.'],
    ['Bars', `start at zero and are scaled within each workload, not across the table.${spare ? ' Dotted where marked †.' : ''}${capped ? ' An arrow where marked ≥.' : ''}`],
].filter(Boolean) as string[][]

// "50 requests per second, except 1 client for X": the commonest setting first, then the workloads that differ
const summarise = (describe: (workload: Workload) => string) => {
    const names = new Map<string, string[]>()
    for (const workload of workloads.values()) names.set(describe(workload), [...(names.get(describe(workload)) ?? []), workload.name])
    const [[usual], ...rest] = [...names].sort((a, b) => b[1].length - a[1].length)

    return usual + (rest.length ? `, except ${rest.map(([text, list]) => `${text} for ${list.join(', ')}`).join('; ')}` : '')
}
const clients = (load: string) => `${parseInt(load)} ${parseInt(load) === 1 ? 'client' : 'clients'} sending requests back to back`
const load = workloads.size ? summarise(({ load }) => (typeof load === 'string' ? clients(load) : `${load} requests per second`)) : ''
const size = workloads.size ? summarise(({ n }) => `n = ${count(n)}`) : ''

// The files say "8s" and "20.63MiB"
const seconds = (duration: string) => duration.replace(/^(\d+)s$/, '$1 s')
const used = (memory: string) => memory.replace(/^([\d.]+)\s*/, (_, amount) => `${(+amount).toFixed(1)} `)
const versions = Object.entries(run?.versions ?? {})
    .filter(([, version]) => version)
    .map(([name, version]) => `${VERSION_LABEL[name] ?? name} ${version!.replace(/^v/, '')}`)
    .join(', ')
const memory = targets
    .filter((target) => run!.memory_after?.[target])
    .map((target) => `${run!.targets[target]} ${used(run!.memory_after[target])}`)
    .join(', ')
</script>

<template>
    <p v-if="!run">No runs published yet.</p>

    <section v-else class="lw-run">
        <div class="lw-scroll" role="region" tabindex="0" :aria-labelledby="`lw-${run.id}`">
            <table>
                <caption :id="`lw-${run.id}`">
                    <span>
                        <strong class="lw-badge" :class="`is-${run.kind}`">{{ KIND_LABEL[run.kind] }}</strong>
                        {{ ramp ? 'Highest rate held, requests per second.' : 'Median response time, ms.' }}
                        {{ passes === 1 ? 'Single pass.' : `Median of ${passes} passes.` }}
                        {{ ramp ? 'Higher is better.' : 'Lower is better.' }}
                    </span>
                    <span v-if="run.stale" class="lw-stale">
                        This run predates a change to the benchmark setup. Its figures cannot be compared with the newer run on this page.
                    </span>
                </caption>
                <thead>
                    <tr>
                        <th scope="col">Workload</th>
                        <th v-for="(label, target) in run.targets" :key="target" scope="col" class="num">
                            <span class="lw-dot" :data-target="target" />{{ label }}
                        </th>
                    </tr>
                </thead>
                <tbody v-for="[group, members] in groups" :key="group">
                    <tr class="lw-group">
                        <th :colspan="targets.length + 1" scope="rowgroup">
                            <span>{{ group }}</span>
                        </th>
                    </tr>
                    <template v-for="workload in members" :key="workload.name">
                        <tr v-for="(row, index) in workload.rows" :key="row.variant" :class="{ 'is-continued': index }">
                            <th scope="row">
                                <span class="lw-label">
                                    <span :class="{ 'visually-hidden': index }">
                                        <template v-for="(part, at) in workload.method.split(/(?=[A-Z])/)" :key="at">{{ part }}<wbr /></template>
                                    </span>
                                    <span class="lw-variant"><span class="visually-hidden">, </span>{{ VARIANT_LABEL[row.variant] }}</span>
                                </span>
                            </th>
                            <td v-for="(cell, at) in row.cells" :key="at" class="num">
                                <template v-if="!cell">n/a</template>
                                <template v-else>
                                    <span :class="{ 'lw-best': cell.best }">{{ cell.text }}<span v-if="cell.spare !== undefined" aria-hidden="true">†</span></span>
                                    <small class="lw-spread">{{ cell.spread ? `±${cell.spread}%` : '' }}</small>
                                    <small v-if="cell.spare !== undefined" class="lw-note">
                                        <span class="visually-hidden">stopped with CPU to spare, at </span>{{ cell.spare }}% CPU
                                    </small>
                                    <small v-else-if="cell.factor" class="lw-note">{{ cell.factor }}</small>
                                    <span v-if="cell.value" class="lw-bar" :class="{ 'is-spare': cell.spare !== undefined, 'is-open': cell.capped }" aria-hidden="true">
                                        <i :style="{ width: `${cell.bar}%` }" />
                                    </span>
                                </template>
                            </td>
                        </tr>
                    </template>
                </tbody>
            </table>
        </div>

        <ul class="lw-key">
            <li v-for="[mark, meaning] in key" :key="mark">
                <b>{{ mark }}</b> {{ meaning }}
            </li>
        </ul>

        <dl class="lw-provenance">
            <dt>Date</dt>
            <dd>{{ run.date }}</dd>
            <dt>Source</dt>
            <dd>
                {{ SOURCE_LABEL[run.source] }}: {{ OS_LABEL[run.host.os!] ?? run.host.os }} on {{ run.host.arch }}, Docker {{ run.host.docker
                }}<template v-if="run.host.build_url">, <a :href="run.host.build_url">build</a></template>
            </dd>
            <dt>Commit</dt>
            <dd>
                <a :href="run.commit_url">{{ run.commit }}</a>
                {{ run.commit_dirty ? 'with uncommitted changes' : '' }}
            </dd>
            <dt>Load</dt>
            <dd v-if="ramp">
                {{ seconds(run.settings.duration) }} at each step, stopping at the first step the target does not hold.
                {{ passes === 1 ? '1 pass' : `${passes} passes` }} per cell. Steps, in requests per second:
                {{ run.settings.steps?.map(count).join(' · ') }}
            </dd>
            <dd v-else>{{ load }}. {{ seconds(run.settings.duration) }} per pass, {{ passes === 1 ? '1 pass' : `${passes} passes` }} per cell.</dd>
            <dt>Input size</dt>
            <dd>{{ size }}</dd>
            <dt>Limits</dt>
            <dd>{{ run.limits }} per target</dd>
            <dt>Versions</dt>
            <dd>{{ versions }}</dd>
            <template v-if="memory">
                <dt>Memory after</dt>
                <dd>{{ memory }}</dd>
            </template>
            <template v-if="run.note">
                <dt>Note</dt>
                <dd>{{ run.note }}</dd>
            </template>
        </dl>
    </section>
</template>
