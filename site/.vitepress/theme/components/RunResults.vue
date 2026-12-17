<script setup lang="ts">
import { computed } from 'vue'
import { data as runs, type Cell } from '../runs.data'

const props = defineProps<{ id?: string; mode?: 'latency' | 'ramp' }>()

const TARGETS = ['php-fpm', 'php-octane', 'rust', 'go']
const SOURCE_LABEL = { local: 'Local R&D machine', circleci: 'CircleCI' }
const KIND_LABEL = { smoke: 'Smoke run, not a result', result: 'Result' }

// The named run, or the latest of the wanted kind
const run = computed(
    () =>
        runs.find((candidate) => candidate.id === props.id) ??
        runs.find((candidate) => (candidate.mode ?? 'latency') === (props.mode ?? 'latency')),
)
const ramp = computed(() => run.value?.mode === 'ramp')

// What a cell shows: requests per second sustained in a ramp, median latency otherwise
const value = (cell: Cell) => (ramp.value ? cell.max_rate! : cell.p50_ms)
const range = (cell: Cell) => (ramp.value ? [cell.max_rate_min, cell.max_rate_max] : [cell.p50_min, cell.p50_max])
// Below this the target still had CPU to spare when it stopped keeping up
const CPU_EXHAUSTED = 80

// One row per workload and variant, one column per target
const rows = computed(() => {
    const byRow = new Map<string, { workload: string; variant: string; n: number; mode: string; cells: Record<string, Cell> }>()

    for (const cell of run.value?.cells ?? []) {
        const key = `${cell.workload}/${cell.variant}`
        if (!byRow.has(key)) {
            byRow.set(key, {
                workload: cell.workload,
                variant: cell.variant,
                n: cell.n,
                mode: ramp.value ? '' : typeof cell.rate_target === 'string' ? cell.rate_target.replace('vus', 'client') : `${cell.rate_target} req/s, `,
                cells: {},
            })
        }
        byRow.get(key)!.cells[cell.target] = cell
    }

    return [...byRow.values()].map((row) => ({
        ...row,
        best: (ramp.value ? Math.max : Math.min)(...Object.values(row.cells).map(value)),
    }))
})

// "50 req/s, n=100" for most rows, with the exceptions spelled out
const load = computed(() => {
    const describe = (row: (typeof rows.value)[number]) => `${row.mode}n=${row.n}`
    const counts = new Map<string, number>()
    rows.value.forEach((row) => counts.set(describe(row), (counts.get(describe(row)) ?? 0) + 1))
    const usual = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
    const exceptions = new Map(rows.value.filter((row) => describe(row) !== usual).map((row) => [row.workload, describe(row)]))

    return [usual, ...[...exceptions].map(([workload, text]) => `${workload}: ${text}`)].join('. ')
})

// Half the range between the fastest and slowest pass, as a percentage of the median
const spread = (cell?: Cell) => {
    if (!cell || !cell.passes || cell.passes < 2 || !(value(cell) > 0)) return null
    const [low, high] = range(cell)
    // Ramp figures are steps on a ladder: say nothing when every pass landed on the same step
    if (ramp.value && low === high) return null

    return Math.round((((high ?? value(cell)) - (low ?? value(cell))) / 2 / value(cell)) * 100)
}

const passes = computed(() => run.value.settings.passes ?? 1)

const versions = computed(() =>
    Object.entries(run.value.versions)
        .filter(([, version]) => version)
        .map(([name, version]) => `${name} ${version}`)
        .join(', '),
)
</script>

<template>
    <p v-if="!run">No runs published yet.</p>

    <section v-else class="lw-run">
        <div class="lw-badges">
            <span class="lw-badge" :class="`is-${run.kind}`">{{ KIND_LABEL[run.kind] }}</span>
            <span class="lw-badge">{{ SOURCE_LABEL[run.source] }}</span>
            <span class="lw-badge">{{ run.date }}</span>
            <span class="lw-badge">{{ ramp ? 'Highest sustained rate, req/s' : 'Median latency, ms' }}</span>
            <span class="lw-badge">{{ passes === 1 ? 'Single pass' : `Median of ${passes} passes` }}</span>
        </div>

        <div class="lw-scroll">
            <table>
                <thead>
                    <tr>
                        <th>Workload</th>
                        <th></th>
                        <th v-for="target in TARGETS" :key="target" class="num">
                            <span class="lw-dot" :class="target" />{{ target }}
                        </th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="row in rows" :key="`${row.workload}/${row.variant}`" :class="`variant-${row.variant}`">
                        <td>
                            <code>{{ row.workload }}</code>
                        </td>
                        <td :title="row.variant === 'a' ? 'naive' : 'optimised'">{{ row.variant }}</td>
                        <td
                            v-for="target in TARGETS"
                            :key="target"
                            class="num"
                            :class="{ best: row.cells[target] && value(row.cells[target]) === row.best }"
                        >
                            <template v-if="!row.cells[target]">n/a</template>
                            <template v-else-if="ramp && !value(row.cells[target])">&lt;{{ run.settings.steps?.[0] }}</template>
                            <template v-else>
                                {{ row.cells[target].capped ? '≥' : '' }}{{ value(row.cells[target]).toLocaleString('en', { maximumFractionDigits: 1 }) }}
                            </template>
                            <span
                                v-if="(row.cells[target]?.cpu_pct_at_limit ?? 100) < CPU_EXHAUSTED"
                                :title="`Target CPU at the limit: ${Math.round(row.cells[target].cpu_pct_at_limit!)}%`"
                                >†</span
                            >
                            <small v-if="spread(row.cells[target]) !== null" class="lw-spread">±{{ spread(row.cells[target]) }}%</small>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>

        <dl class="lw-provenance">
            <dt>Source</dt>
            <dd>
                {{ SOURCE_LABEL[run.source] }} ({{ run.host.os }} {{ run.host.arch }}, Docker {{ run.host.docker }})
                <template v-if="run.host.build_url">, <a :href="run.host.build_url">build</a></template>
            </dd>
            <dt>Commit</dt>
            <dd>
                <code>{{ run.commit }}</code>
                {{ run.commit_dirty ? 'with uncommitted changes' : '' }}
            </dd>
            <dt>Load</dt>
            <dd v-if="ramp">
                Steps of {{ run.settings.steps?.join(', ') }} req/s, {{ run.settings.duration }} each, stopping at the first the target
                does not sustain. {{ load }}. {{ passes === 1 ? '1 pass' : `${passes} passes` }} per cell.
            </dd>
            <dd v-else>{{ load }}. {{ run.settings.duration }} per pass, {{ passes === 1 ? '1 pass' : `${passes} passes` }} per cell.</dd>
            <dt>Limits</dt>
            <dd>{{ run.settings.cpus.join('/') }} CPU and {{ run.settings.memory.join('/') }} memory per target</dd>
            <dt>Versions</dt>
            <dd>{{ versions }}</dd>
            <dt>Memory after</dt>
            <dd>
                <template v-for="(memory, target, index) in run.memory_after" :key="target">
                    {{ index ? ', ' : '' }}{{ target }} {{ memory }}
                </template>
            </dd>
            <template v-if="run.note">
                <dt>Note</dt>
                <dd>{{ run.note }}</dd>
            </template>
        </dl>
    </section>
</template>
