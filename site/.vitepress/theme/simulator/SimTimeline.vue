<script setup lang="ts">
import { computed } from 'vue'
import { ACTIONS } from './actions'
import { baseSource, duration, LEVEL_LABEL, paramsFor, times, whole } from './logic'
import SimTag from './SimTag.vue'
import { CAPABLE, useSimulator } from './useSimulator'

// One bar per pane on one linear axis of time, so that a wait is as long on the page as it is in the model.
// Every value drawn is also printed beside its bar and in the table underneath.
const sim = useSimulator()

const PHASE = { ok: 'keeping up', queued: 'a backlog', shedding: 'overloaded', down: 'nothing answered in time' }
const CLICK = { refused: 'turned away, 503', timeout: 'no answer', down: '502', unmeasured: 'not measured yet' }

const chart = computed(() => {
    const run = sim.run.value
    const rows = sim.views.value.map((view, index) => {
        const outcome = run?.outcomes[index] ?? null
        const waiting = Boolean(outcome && !run!.done[index])
        // Where the bar ends: this click's own wait once there has been one, otherwise the median it would take
        const end = outcome && outcome.kind !== 'unmeasured' ? (outcome.seconds ?? 0) : view.saturated ? null : (view.quiet?.p50 ?? null)

        return { view, outcome, waiting, end, live: view.level === 3 ? (sim.live.value[index] ?? null) : null }
    })
    const max = Math.max(0.12, ...rows.flatMap((row) => [row.end ?? 0, row.view.quiet?.p95 ?? 0])) * 1.08
    const at = (seconds: number) => `${Math.min(100, (seconds / max) * 100)}%`

    return {
        max,
        at,
        ticks: [0.1, 1, 10].filter((tick) => tick < max),
        // A mark too close to zero, or to the mark before it, keeps its line and loses its label
        labels: [0.1, 1, 10].filter((tick, at, all) => tick < max && tick / max >= 0.07 && (at === 0 || (tick - all[at - 1]) / max >= 0.07)),
        rows: rows.map((row) => ({
            ...row,
            // Without motion the bar waits at nothing and then jumps to its end
            width: row.end === null ? '0%' : at(row.waiting ? (sim.reduced.value ? 0 : Math.min(sim.elapsed.value, row.end)) : row.end),
            text: row.waiting ? 'waiting' : row.outcome && row.outcome.kind !== 'answered' ? CLICK[row.outcome.kind] : row.end !== null ? duration(row.end) : row.view.saturated ? 'over its limit' : 'not measured yet',
            ratio: row.view.quiet && !row.view.saturated && Number.isFinite(sim.fastest.value) ? row.view.quiet.p50 / sim.fastest.value : null,
        })),
    }
})
// Said only of what the panes would do now, and only when there is something to compare
const alike = computed(() => sim.views.value.length > 1 && sim.views.value.every((view) => view.quiet && !view.saturated && view.quiet.p50 < 0.1))
// The actions on which one of these panes took a tenth of a second or more on the bench: where a wait can be felt today
const felt = computed(() =>
    ACTIONS.filter((action) => sim.state.panes.some((pane) => (paramsFor(sim.data, pane.stack, action.workload, pane.variant)?.base?.p50 ?? 0) >= 0.1)).map((action) => `“${action.label}”`),
)
const where = computed(() => {
    const params = sim.views.value.find((view) => view.params)?.params

    return CAPABLE ? `at ${whole(sim.state.load)} requests a second` : params ? `measured at ${baseSource(params, sim.data)}` : 'not measured yet'
})
</script>

<template>
    <section class="sim-section" aria-labelledby="sim-timeline">
        <h2 id="sim-timeline">How long each pane takes</h2>
        <p class="sim-lede">
            {{ sim.chosen.value.label }}, {{ where }}. One bar per configuration on one scale. A bar ends at the wait of the last click, or
            before any click at the median the configuration would take.
            <span class="sim-narrow"> Press a row to bring that pane up. </span>
        </p>
        <figure class="sim-time">
            <div v-for="row in chart.rows" :key="row.view.index" class="sim-time-row" :title="`${row.view.letter}, ${row.view.name}: ${row.text}`">
                <!-- On a phone only one pane fits: these rows are the others, and pressing one brings its pane up -->
                <button type="button" class="sim-time-name" :aria-pressed="sim.ui.active === row.view.index" @click="sim.ui.active = row.view.index">
                    <span class="sim-letter">{{ row.view.letter }}</span><span class="sim-mark" :data-target="row.view.pane.stack" aria-hidden="true" />{{ row.view.name }}
                    <small v-if="row.live" class="sim-time-phase">{{ PHASE[row.live.phase] }}</small>
                    <span class="visually-hidden">: show this pane and drive it from the keyboard</span>
                </button>
                <span class="sim-time-plot" aria-hidden="true">
                    <i v-for="tick in chart.ticks" :key="tick" class="sim-time-tick" :style="{ left: chart.at(tick) }" />
                    <i class="sim-time-bar" :class="{ 'is-failed': row.outcome && !row.waiting && !['answered', 'unmeasured'].includes(row.outcome.kind) }" :data-target="row.view.pane.stack" :style="{ width: row.width }" />
                    <i v-if="row.view.quiet && !row.view.saturated" class="sim-time-range" :style="{ left: chart.at(row.view.quiet.p50), width: chart.at(row.view.quiet.p95 - row.view.quiet.p50) }" />
                    <i v-if="row.view.floor !== null" class="sim-time-floor" :style="{ left: chart.at(row.view.floor) }" />
                </span>
                <span class="sim-time-value">{{ row.text }}</span>
            </div>
            <div class="sim-time-row is-axis" aria-hidden="true">
                <span class="sim-time-name" />
                <span class="sim-time-plot">
                    <span class="sim-time-label" style="left: 0">0</span>
                    <span v-for="tick in chart.labels" :key="tick" class="sim-time-label" :style="{ left: chart.at(tick) }">{{ duration(tick) }}</span>
                </span>
                <span class="sim-time-value" />
            </div>
            <figcaption>
                <span><i class="sim-key is-bar" /> the wait</span>
                <span><i class="sim-key is-range" /> from the median to the time 95 in 100 are within</span>
                <span><i class="sim-key is-floor" /> floor: an empty request</span>
                <span>PHP-FPM and Octane share a colour: Octane's mark and bar are hollow.</span>
            </figcaption>
        </figure>
        <p v-if="alike" class="sim-callout">
            Every pane answers in under 100 ms here, and most people cannot tell such waits apart.
            <template v-if="CAPABLE">The differences you can feel come from naive against optimised code and from load close to a ceiling: raise the load, or switch a pane to naive.</template>
            <template v-if="felt.length"> With these panes, a wait you could feel on the bench is on {{ felt.join(', ') }}.</template>
            <template v-else-if="!CAPABLE"> With these panes no action took a tenth of a second on the bench: try the naive code.</template>
        </p>

        <div class="sim-scroll" role="region" tabindex="0" aria-labelledby="sim-table">
            <table class="sim-table">
                <caption id="sim-table">
                    {{ sim.chosen.value.label }}: the same figures as a table
                </caption>
                <thead>
                    <tr>
                        <th scope="col">Configuration</th>
                        <th v-if="CAPABLE" scope="col">Server</th>
                        <th scope="col">Data</th>
                        <th scope="col" class="num">Median</th>
                        <th scope="col" class="num">95 in 100 within</th>
                        <th scope="col" class="num">Against the fastest</th>
                        <th v-if="CAPABLE" scope="col">Under this load</th>
                        <th scope="col">Last click</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="row in chart.rows" :key="row.view.index">
                        <th scope="row">{{ row.view.letter }}: {{ row.view.name }}</th>
                        <td v-if="CAPABLE">{{ row.view.pane.instances }} × {{ row.view.server.type }}</td>
                        <td>{{ LEVEL_LABEL[row.view.level] }}</td>
                        <td class="num">
                            <template v-if="row.view.saturated">over its limit</template>
                            <template v-else-if="row.view.quiet">{{ duration(row.view.quiet.p50) }} <SimTag :p="row.view.provenance" /></template><template v-else>not measured yet</template>
                        </td>
                        <td class="num">{{ row.view.quiet && !row.view.saturated ? duration(row.view.quiet.p95) : '' }}</td>
                        <td class="num">{{ row.ratio === null ? '' : row.ratio < 1.05 ? 'fastest' : times(row.ratio) }}</td>
                        <td v-if="CAPABLE">{{ row.live ? PHASE[row.live.phase] : 'not modelled' }}</td>
                        <td>{{ !row.outcome ? 'none yet' : row.waiting ? 'waiting' : row.outcome.kind === 'answered' ? duration(row.outcome.seconds ?? 0) : CLICK[row.outcome.kind] }}</td>
                    </tr>
                </tbody>
            </table>
        </div>
    </section>
</template>
